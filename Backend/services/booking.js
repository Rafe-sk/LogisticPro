import { createHash, randomBytes } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { customerStage } from './lifecycle.js'
import { notifyShipment } from './notifications.js'
import Order from '../models/orderModel.js'
import { HttpError } from './http.js'
import { ownedOrder } from './orders.js'
import { oneOf, parcelMeasurement } from './validation.js'

import { cancelHybrid, wakeDispatch } from './dispatch.js'
import { operation, record, role, hybridEnabled } from './operations.js'
import { hubNameForEvent, planShipment, plannedView } from './planning.js'
import { dimensions, parcelMeasurements, payerValue, pricePlan, pricingView, readPricing } from './pricing.js'
import { documentTypes } from './documents.js'
import { fulfillmentView } from './proof.js'

export const workflowVersion = 1
export const agentNext = Object.freeze({ confirmed: 'picked', picked: 'intransit', intransit: 'delivered' })
const sortByRecent = { createdAt: -1, _id: -1 }
export const mutable = (order) => order.workflowVersion === workflowVersion && order.status === 'draft'
export const cancellable = (order) => order.workflowVersion === workflowVersion && ['draft', 'confirmed'].includes(order.status)
export const nextStep = (order) => !order.pickup ? 'pickup' : !order.delivery ? 'delivery' : (!order.parcel || (hybridEnabled && dimensions.some((key) => !order.parcel[key]))) ? 'parcel' : 'payment'

export function customerOrder(order) {
    const { orderID, status, revision, trackingReference, pickup, delivery, parcel, payment, events, createdAt } = order
    return { orderID, status, stage: customerStage(order), revision, trackingReference, pickup, delivery, parcel, payment, events: (events || []).map(({ status, at, leg, hub, actorId, actorRole }) =>
            ({ status, at, leg, actorId, actorRole, hubName: hubNameForEvent(order.logistics, hub) })), createdAt,
        logistics: order.logistics ? plannedView(order.logistics) : undefined,
        price: order.price, documents: documentTypes(order), fulfillment: fulfillmentView(order),
        mapsAvailable: hybridEnabled, legacy: order.workflowVersion !== workflowVersion, canCancel: cancellable(order),
        nextStep: mutable(order) ? nextStep(order) : null }
}

export function checkRevision(value) {
    if (!Number.isSafeInteger(value) || value < 0) throw new HttpError(400, 'Invalid draft revision')
    return value
}

const snapshot = (order, field) => order[field]?.toObject()
const conflict = () => new HttpError(409, 'This draft changed. Reload it before continuing.')
const change = (filter, update) => Order.findOneAndUpdate(filter, update, { returnDocument: 'after', runValidators: true })

export async function openBooking(principal, requestId) {
    role(principal, 'user')
    const owner = { userid: principal.userid }
    if (requestId !== undefined && (typeof requestId !== 'string' ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(requestId))) {
        throw new HttpError(400, 'Invalid request ID')
    }
    const key = requestId?.toLowerCase()
    const keyed = () => key ? Order.findOne({ ...owner, requestIds: key }) : null
    async function recover() {
        const known = await keyed()
        if (known) return known
        const active = await Order.findOne({ ...owner, openDraft: true })
        if (!active || !key) return active
        // Bind even if this draft is confirmed concurrently after it was found.
        try {
            const bound = await change({ _id: active._id, ...owner, 'requestIds.127': { $exists: false } },
                { $addToSet: { requestIds: key } })
            if (bound) return bound
        } catch (error) {
            if (error.code !== 11000) throw error
        }
        const matched = await keyed()
        if (!matched) throw new HttpError(409, 'Continue the existing draft from My Orders')
        return matched
    }
    const existing = await recover()
    if (existing) return { order: existing, created: false }
    try {
        const order = await Order.create({
            ...owner, requestIds: key ? [key] : undefined, workflowVersion, status: 'draft', revision: 0, openDraft: true
        })
        return { order, created: true }
    } catch (error) {
        if (error.code !== 11000) throw error
        const order = await recover()
        if (!order) throw conflict()
        return { order, created: false }
    }
}

export async function saveStage(principal, orderID, field, data, revision) {
    role(principal, 'user')
    const order = await ownedOrder(principal, orderID)
    if (!mutable(order)) throw new HttpError(409, 'Only active drafts can be edited')
    if (revision !== undefined) checkRevision(revision)
    if (isDeepStrictEqual(snapshot(order, field), data)) return order
    if (revision !== undefined && revision !== order.revision) throw conflict()
    const updated = await change({ _id: order._id, userid: principal.userid, status: 'draft', revision: order.revision }, {
        $set: { [field]: data }, $inc: { revision: 1 }
    })
    if (updated) return updated
    const latest = await ownedOrder(principal, orderID)
    if (mutable(latest) && isDeepStrictEqual(snapshot(latest, field), data)) return latest
    throw conflict()
}

function measurement(value, name, scale, minimum, maximum) {
    const number = parcelMeasurement(value, name)
    const units = Math.round(number * scale)
    if (number < minimum || number > maximum || Math.abs(number - units / scale) > 1e-9) {
        throw new HttpError(400, `${name} must be between ${minimum} and ${maximum} with supported precision`)
    }
    return number
}

export const shipmentWeight = (value, document) => measurement(value, 'Weight (kg)', 1000, 0.01, document ? 2 : 30)
export const dimension = (value) => measurement(value, 'Dimension (cm)', 10, 1, 200)

export function calculateQuote(parcel) {
    const document = parcel.parcelType === 'document'
    const grams = Math.round(shipmentWeight(parcel.weight, document) * 1000)
    const volumetricKg = document ? 0 : Math.ceil(
        ['length', 'breadth', 'height'].reduce((volume, key) => volume * Math.round(dimension(parcel[key]) * 10), 1) / 5_000_000
    )
    const billableKg = Math.max(1, Math.ceil(grams / 1000), volumetricKg)
    if (billableKg > 30) throw new HttpError(400, 'Billable weight cannot exceed 30 kg')
    const baseMinor = document ? 6000 : 9000
    const weightMinor = (billableKg - 1) * 1500
    const codMinor = 2500
    return { currency: 'INR', pricingVersion: 'inr-v1', baseMinor, weightMinor, codMinor,
        billableKg, amountMinor: baseMinor + weightMinor + codMinor }
}

export function quoteBooking(order) {
    if (!mutable(order)) throw new HttpError(409, 'Only active drafts can be quoted')
    if (nextStep(order) !== 'payment') throw new HttpError(409, 'Complete pickup, delivery and parcel details first')
    return { ...calculateQuote(order.parcel), revision: order.revision }
}

function event(status, principal, actorRole, at = new Date()) {
    return { status, at, actorId: principal.userid, actorRole }
}

async function reviewedQuote(order, payer) {
    if (!mutable(order)) throw new HttpError(409, 'Only active drafts can be quoted')
    if (!hybridEnabled) return { quote: quoteBooking(order) }
    if (!order.pickup || !order.delivery || !order.parcel) throw new HttpError(409, 'Complete pickup, delivery and parcel details first')
    const rules = await readPricing()
    parcelMeasurements(order.parcel, rules)
    const plan = await planShipment(order)
    const quote = pricePlan(order.parcel, plan.logistics, rules, payerValue(payer))
    const planReference = createHash('sha256').update(JSON.stringify([
        order.orderID, order.revision, plan.networkVersion, quote, plan.logistics
    ])).digest('hex')
    return { plan, quote: { ...quote, revision: order.revision, logistics: plannedView(plan.logistics), planReference } }
}

export async function quoteHybrid(order, payer) {
    return (await reviewedQuote(order, payer)).quote
}

export async function confirmBooking(principal, orderID, revision, method, expectedPlan, payer) {
    role(principal, 'user')
    oneOf(method, ['COD'], 'payment method')
    checkRevision(revision)
    const order = await ownedOrder(principal, orderID)
    const alreadyBooked = (record) => record.workflowVersion === workflowVersion && record.payment &&
        !['draft', 'cancelled'].includes(record.status)
    if (alreadyBooked(order)) return { order, confirmed: false }
    if (revision !== order.revision) throw conflict()
    const { plan, quote } = await reviewedQuote(order, payer)
    if (plan && expectedPlan !== quote.planReference) {
        throw new HttpError(409, 'Price or delivery plan changed. Review the updated quote before confirming.')
    }
    const { revision: ignoredRevision, planReference, logistics, ...price } = quote
    const at = new Date()
    const filter = { _id: order._id, userid: principal.userid, status: 'draft', revision,
        pickup: { $exists: true }, delivery: { $exists: true }, parcel: { $exists: true } }
    const update = {
        $set: {
            status: 'confirmed', trackingReference: 'TRK' + randomBytes(16).toString('hex'),
            payment: { method, status: 'pending', amountMinor: quote.amountMinor, currency: quote.currency,
                pricingVersion: quote.pricingVersion, recordedAt: at, ...(plan ? { payer: quote.payer, collectionPoint: quote.payer === 'sender' ? 'pickup' : 'delivery' } : {}) },
            ...(plan ? { logistics: { ...plan.logistics, coordinationVersion: 1 }, price, fulfillment: { attempt: 1 } } : {})
        },
        $unset: { openDraft: '' }, $inc: { revision: 1 },
        $push: { events: { $each: [event('confirmed', principal, 'customer', at),
            ...(plan ? [event('awaiting_assignment', principal, 'customer', at)] : [])] } }
    }
    const updated = plan ? await operation(principal, async (session, settings) => {
        if (pricingView(settings).version !== quote.version) throw new HttpError(409, 'Price changed. Review the updated quote before confirming.')
        if (settings.networkVersion !== plan.networkVersion) throw new HttpError(409, 'The service network changed. Review the shipment again.')
        const confirmed = await Order.findOneAndUpdate(filter, update, { session, returnDocument: 'after', runValidators: true })
        if (confirmed) {
            await record(session, principal, 'shipment.confirmed', orderID, { type: plan.logistics.type })
            await notifyShipment(session, confirmed, 'confirmed', at)
        }
        return confirmed
    }) : await change(filter, update)
    if (updated) {
        if (plan?.logistics.type === 'direct') wakeDispatch()
        return { order: updated, confirmed: true }
    }
    const latest = await ownedOrder(principal, orderID)
    if (alreadyBooked(latest)) return { order: latest, confirmed: false }
    throw conflict()
}

export async function cancelBooking(principal, orderID) {
    role(principal, 'user')
    const order = await ownedOrder(principal, orderID)
    if (order.workflowVersion === workflowVersion && order.status === 'cancelled') return order
    if (order.logistics) return cancelHybrid(principal, orderID)
    if (!cancellable(order)) throw new HttpError(409, 'Only drafts or confirmed shipments awaiting pickup can be cancelled')
    const set = { status: 'cancelled' }
    if (order.status === 'confirmed') set['payment.status'] = 'void'
    const filter = { _id: order._id, userid: principal.userid, status: order.status, 'logistics.type': { $exists: false } }
    const update = {
        $set: set, $unset: { openDraft: '' }, $inc: { revision: 1 },
        $push: { events: event('cancelled', principal, 'customer') }
    }
    const updated = hybridEnabled ? await operation(principal, async (session) => {
        const cancelled = await Order.findOneAndUpdate(filter, update, { session, returnDocument: 'after', runValidators: true })
        if (cancelled) await record(session, principal, 'shipment.cancelled', orderID)
        return cancelled
    }) : await change(filter, update)
    if (updated) {
        wakeDispatch()
        return updated
    }
    const latest = await ownedOrder(principal, orderID)
    if (latest.status === 'cancelled') return latest
    throw new HttpError(409, 'Shipment status changed. Reload before cancelling.')
}

export function requireAgent(principal) {
    if (principal.role !== 'delivery agent') throw new HttpError(403, 'Delivery agent access required')
}

export function agentOrder(order) {
    const address = order.status === 'confirmed' ? order.pickup
        : ['picked', 'intransit'].includes(order.status) ? order.delivery : null
    return {
        orderID: order.orderID, trackingReference: order.trackingReference, status: order.status,
        nextStatus: Object.hasOwn(agentNext, order.status) ? agentNext[order.status] : null,
        stop: address ? { address: address.address, city: address.city, state: address.state, pincode: address.pincode, contact: address.contact } : null,
        amountMinor: order.payment?.amountMinor, paymentStatus: order.payment?.status
    }
}

export async function assignedOrders(principal, { limit, offset }) {
    requireAgent(principal)
    return Order.find({ workflowVersion, $or: [{ agentId: principal.userid }, { 'logistics.assignments.agent': principal.userid }, { 'fulfillment.transfer.to': principal.userid }] }).sort(sortByRecent).skip(offset).limit(limit)
}

export async function advanceShipment(principal, orderID, status, codCollected) {
    requireAgent(principal)
    oneOf(status, Object.values(agentNext), 'shipment status')
    if (status === 'delivered' ? codCollected !== true : codCollected !== undefined) {
        throw new HttpError(400, 'Confirm cash collection only when marking a shipment delivered')
    }
    const filter = { orderID, agentId: principal.userid, workflowVersion, 'logistics.type': { $exists: false } }
    const order = await Order.findOne(filter)
    if (!order) throw new HttpError(404, 'Assigned shipment not found')
    if (order.status === status) return order
    if (agentNext[order.status] !== status) throw new HttpError(409, 'Shipment transition is not allowed')
    const at = new Date()
    const set = { status }
    if (status === 'delivered') {
        filter['payment.status'] = 'pending'
        filter['payment.method'] = 'COD'
        set['payment.status'] = 'collected'
        set['payment.collectedAt'] = at
    }
    const updated = await change({ ...filter, status: order.status }, {
        $set: set, $inc: { revision: 1 }, $push: { events: event(status, principal, 'agent', at) }
    })
    if (updated) {
        if (status === 'delivered') wakeDispatch()
        return updated
    }
    const latest = await Order.findOne({ orderID, agentId: principal.userid, workflowVersion })
    if (latest?.status === status) return latest
    throw new HttpError(409, 'Shipment status changed. Refresh the dashboard.')
}

export async function assignShipment(orderID, agent) {
    if (hybridEnabled) throw new HttpError(409, 'Use the hybrid admin workspace for new assignments')
    if (agent.role !== 'delivery agent' || !agent.roleAssignedByServer) {
        throw new HttpError(400, 'Select a provisioned delivery agent')
    }
    const updated = await change({ orderID, workflowVersion, status: 'confirmed', 'logistics.type': { $exists: false }, agentId: { $exists: false } }, {
        $set: { agentId: String(agent._id), assignedAt: new Date() }
    })
    if (updated) return updated
    const existing = await Order.findOne({ orderID, workflowVersion, agentId: String(agent._id), status: 'confirmed', 'logistics.type': { $exists: false } })
    if (existing) return existing
    throw new HttpError(409, 'Shipment must be confirmed and unassigned')
}
