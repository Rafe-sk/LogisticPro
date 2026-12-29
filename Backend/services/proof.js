import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { config } from '../config.js'
import Order from '../models/orderModel.js'
import { HttpError } from './http.js'
import { operation, record, role } from './operations.js'
import { coordinated, recordedStage } from './lifecycle.js'
import { withinLimit } from './rateLimit.js'

export const proofPurpose = (order) => !order.fulfillment ? null :
    (coordinated(order) ? { delivery_arrived: 'delivery', sender_arrived: 'return' } :
        { out_for_delivery: 'delivery', returning_to_sender: 'return' })[recordedStage(order)] || null
export const activeAssignment = (order) => order.logistics.assignments.findLast((entry) => !entry.endedAt)
export const failureReasons = ['recipient_unavailable', 'refused', 'unreachable', 'incorrect_address', 'cash_unavailable', 'other']

export function fulfillmentView(order, staff = false) {
    const value = order.fulfillment
    if (!value) return undefined
    return {
        attempt: value.attempt, purpose: proofPurpose(order),
        failures: value.failures.map(({ attempt, reason, notes, rider, leg, custody, at }) =>
            ({ attempt, reason, leg, custody, at, ...(staff ? { notes, rider } : {}) })),
        deliveryProofAt: value.deliveryProof?.at, returnProofAt: value.returnProof?.at,
        ...(staff ? { returnException: value.returnException, transfer: value.transfer } : {})
    }
}

function context(order, purpose) {
    return [order.orderID, purpose, order.fulfillment.attempt, order.status, activeAssignment(order)?.id]
}
function digest(binding, salt, code) {
    return createHmac('sha256', config.secret).update('logisticpro:handover:v1:')
        .update(JSON.stringify([binding, salt, code])).digest('hex')
}

export async function issueProof(principal, orderID) {
    role(principal, 'user')
    return operation(principal, async (session) => {
        const order = await Order.findOne({ orderID, userid: principal.userid }).select('+handoverCode').session(session)
        if (!order) throw new HttpError(404, 'Shipment not found')
        const purpose = proofPurpose(order)
        if (!purpose || !order.agentId || !activeAssignment(order)?.id) {
            throw new HttpError(409, 'A code is available once the assigned rider starts the handover')
        }
        const now = Date.now()
        const old = order.handoverCode
        const binding = context(order, purpose)
        if (old?.issuedAt && JSON.stringify(old.binding) === JSON.stringify(binding) && now - old.issuedAt < 30_000) {
            throw new HttpError(429, 'Wait 30 seconds before issuing another code')
        }
        if (!await withinLimit('handover-issue-shipment', orderID, 5, 15)) {
            throw new HttpError(429, 'Too many codes requested for this shipment. Try again later.')
        }
        let code
        do {
            code = String(randomInt(0, 1_000_000)).padStart(6, '0')
        } while (old && digest(old.binding, old.salt, code) === old.digest)
        const salt = randomUUID()
        const expiresAt = now + 10 * 60_000
        order.handoverCode = { binding, salt, expiresAt, issuedAt: now, tries: 0, digest: digest(binding, salt, code) }
        await order.save({ session })
        await record(session, principal, 'handover.code_issued', orderID, { purpose, attempt: order.fulfillment.attempt })
        return { code, purpose, expiresAt: new Date(expiresAt) }
    })
}

export async function verifyProof(order, code, session) {
    if (typeof code !== 'string' || !/^[0-9]{6}$/.test(code)) return new HttpError(400, 'Enter a six-digit handover code')
    const purpose = proofPurpose(order)
    const entry = order.handoverCode
    const binding = context(order, purpose)
    if (!entry || entry.expiresAt <= Date.now() || JSON.stringify(entry.binding) !== JSON.stringify(binding)) {
        return new HttpError(409, 'Ask the customer for a current handover code')
    }
    // The shipment-scoped budget survives reissuance and rider/attempt changes.
    if (entry.tries >= 5 || !await withinLimit('handover-checks', order.orderID, 8, 15)) {
        return new HttpError(429, 'Too many code attempts. Request a fresh code and try again later.')
    }
    if (!timingSafeEqual(Buffer.from(entry.digest, 'hex'), Buffer.from(digest(binding, entry.salt, code), 'hex'))) {
        order.handoverCode = { ...entry, tries: entry.tries + 1 }
        await order.save({ session })
        return new HttpError(400, 'The handover code is incorrect')
    }
    order.handoverCode = undefined
    return null
}
