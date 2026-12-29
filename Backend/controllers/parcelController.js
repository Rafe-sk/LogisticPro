import Parcel, { parcelTypes } from '../models/parcelModel.js'
import { booleanValue, fields, oneOf, pagination, text } from '../services/validation.js'
import { calculateQuote, customerOrder, dimension, saveStage, shipmentWeight } from '../services/booking.js'
import { hybridEnabled } from '../services/operations.js'
import { parcelMeasurements, readPricing } from '../services/pricing.js'
import { ownedOrder } from '../services/orders.js'

export async function createParcel(req, res) {
    const { orderID, revision, ...input } = fields(req.body, ['orderID', 'revision', 'parcelType', 'weight', 'length', 'breadth', 'height', 'fragile', 'description'])
    const parcelType = oneOf(input.parcelType, parcelTypes, 'parcel type')
    const document = parcelType === 'document'
    const parcel = {
        parcelType, ...(hybridEnabled ? parcelMeasurements(input, await readPricing()) : { weight: shipmentWeight(input.weight, document) }),
        fragile: input.fragile === undefined ? false : booleanValue(input.fragile, 'fragile flag'),
        description: input.description === undefined ? '' : text(input.description, 'description', { max: 500, optional: true })
    }
    if (!hybridEnabled && !document) {
        for (const key of ['length', 'breadth', 'height']) parcel[key] = dimension(input[key])
    }
    if (!hybridEnabled) calculateQuote(parcel)
    const order = await saveStage(req.principal, orderID, 'parcel', parcel, revision)
    res.status(201).json({ order: customerOrder(order) })
}

export async function getParcels(req, res) {
    const { orderID, ...page } = fields(req.query, ['orderID', 'limit', 'offset'])
    const { limit, offset } = pagination(page)
    const order = await ownedOrder(req.principal, orderID)
    if (order.workflowVersion) return res.json(order.parcel && offset === 0 ? [{ ...order.parcel.toObject(), orderID }] : [])
    res.json(await Parcel.find({ orderID: order.orderID }).sort({ _id: 1 }).skip(offset).limit(limit))
}
