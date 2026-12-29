import { createHash } from 'node:crypto'
import Pickup from '../models/pickupAddressModel.js'
import Delivery from '../models/deliveryAddressModel.js'
import Order from '../models/orderModel.js'
import SavedAddress from '../models/savedAddressModel.js'
import { HttpError } from '../services/http.js'
import { booleanValue, contactNumber, fields, objectId, oneOf, pagination, postalCode, text } from '../services/validation.js'
import { selectionFields, verifySelection } from '../services/maps.js'
import { ownedOrder } from '../services/orders.js'
import { checkRevision, customerOrder, mutable, saveStage } from '../services/booking.js'

const common = ['address', 'landmark', 'contact', 'city', 'pincode', 'state', 'addressType', 'mapSelection']
const allowed = {
    pickup: [...common, 'senderName'],
    delivery: [...common, 'recipientName', 'deliveryInstructions']
}
const types = { pickup: ['home', 'office', 'warehouse'], delivery: ['home', 'office'] }

function validateAddress(input, kind) {
    fields(input, allowed[kind])
    const data = {}
    for (const key of allowed[kind]) {
        const value = input[key]
        if (key === 'mapSelection') {
            if (value !== undefined) data[key] = text(value, 'address selection', { max: 2500 })
        } else if (key === 'pincode') data[key] = postalCode(value)
        else if (key === 'contact') data[key] = contactNumber(value)
        else if (key === 'addressType') data[key] = oneOf(value ?? 'home', types[kind], 'address type')
        else {
            const optional = !['address', 'city', 'state'].includes(key)
            data[key] = text(optional ? value ?? '' : value, key, {
                max: ['address', 'deliveryInstructions'].includes(key) ? 500 : 120, optional
            })
        }
    }
    try { verifySelection(data) } catch (error) {
        if (!(error instanceof HttpError)) throw error
        const label = kind === 'pickup' ? 'Pickup' : 'Delivery'
        throw new HttpError(error.status, label + ' address selection could not be verified. ' + error.message)
    }
    return data
}

const fingerprint = (address) => createHash('sha256').update(JSON.stringify(address)).digest('hex')
const bookEntry = ({ _id, kind, address }) => ({ addressId: String(_id), kind, address })

async function remember(userid, kind, address) {
    const filter = { userid, kind, fingerprint: fingerprint(address) }
    try {
        const now = new Date()
        await SavedAddress.updateOne(filter, { $setOnInsert: { address, createdAt: now, updatedAt: now } },
            { upsert: true, runValidators: true, timestamps: false })
    } catch (error) {
        if (error.code !== 11000 || !await SavedAddress.exists(filter)) throw error
    }
}

export async function listSavedAddresses(req, res) {
    const { kind, ...page } = fields(req.query, ['kind', 'limit', 'offset'])
    oneOf(kind, ['pickup', 'delivery'], 'address kind')
    const { limit, offset } = pagination(page)
    const entries = await SavedAddress.find({ userid: req.principal.userid, kind }).sort({ updatedAt: -1, _id: -1 })
        .skip(offset).limit(limit)
    res.json(entries.map(bookEntry))
}

export async function editSavedAddress(req, res) {
    const { addressId, address } = fields(req.body, ['addressId', 'address'])
    const filter = { _id: objectId(addressId, 'saved address ID'), userid: req.principal.userid }
    const entry = await SavedAddress.findOne(filter)
    if (!entry) throw new HttpError(404, 'Saved address not found')
    const snapshot = validateAddress(address, entry.kind)
    const updated = await SavedAddress.findOneAndUpdate(filter, { $set: { address: snapshot, fingerprint: fingerprint(snapshot) } },
        { returnDocument: 'after', runValidators: true })
    if (!updated) throw new HttpError(404, 'Saved address not found')
    res.json(bookEntry(updated))
}

function addressHandlers(kind, Legacy) {
    async function findByAddressId(principal, addressId) {
        const order = await Order.findOne({ _id: objectId(addressId, 'address ID'), userid: principal.userid })
        if (!order?.[kind]) throw new HttpError(404, 'Address not found')
        return order
    }
    return {
        create: async (req, res) => {
            const { orderID, revision, saveAddress, ...address } = fields(req.body, ['orderID', 'revision', 'saveAddress', ...allowed[kind]])
            if (saveAddress !== undefined) booleanValue(saveAddress, 'save address flag')
            const data = validateAddress(address, kind)
            const order = await saveStage(req.principal, orderID, kind, data, revision)
            // The optional, independently idempotent book write cannot change this shipment snapshot.
            if (saveAddress) await remember(req.principal.userid, kind, data)
            res.status(201).json({ order: customerOrder(order) })
        },
        get: async (req, res) => {
            const order = await ownedOrder(req.principal, fields(req.query, ['orderID']).orderID)
            const address = order.workflowVersion ? order[kind] : await Legacy.findOne({ orderID: order.orderID })
            if (!address) throw new HttpError(404, 'Address not found')
            res.json(order.workflowVersion ? { ...address.toObject(), _id: order._id, orderID: order.orderID } : address)
        },
        update: async (req, res) => {
            const { addressId, revision, ...data } = fields(req.body, ['addressId', 'revision', ...allowed[kind]])
            if (!Object.keys(data).length) throw new HttpError(400, 'Provide address fields to update')
            const order = await findByAddressId(req.principal, addressId)
            const merged = { ...order[kind].toObject(), ...data }
            if (data.mapSelection === undefined && selectionFields.some((key) => Object.hasOwn(data, key))) delete merged.mapSelection
            const address = validateAddress(merged, kind)
            const updated = await saveStage(req.principal, order.orderID, kind, address, revision ?? order.revision)
            res.json({ address: { ...updated[kind].toObject(), _id: updated._id } })
        },
        remove: async (req, res) => {
            const { addressId, revision } = fields(req.body, ['addressId', 'revision'])
            if (revision !== undefined) checkRevision(revision)
            const order = await findByAddressId(req.principal, addressId)
            if (!mutable(order)) throw new HttpError(409, 'Only active drafts can be edited')
            const updated = await Order.findOneAndUpdate(
                { _id: order._id, userid: req.principal.userid, status: 'draft', revision: revision ?? order.revision },
                { $unset: { [kind]: '' }, $inc: { revision: 1 } }, { runValidators: true }
            )
            if (!updated) throw new HttpError(409, 'This draft changed. Reload before removing an address.')
            res.json({ message: 'Address removed from draft' })
        }
    }
}

export const pickup = addressHandlers('pickup', Pickup)
export const delivery = addressHandlers('delivery', Delivery)
