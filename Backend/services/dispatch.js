import { randomUUID } from 'node:crypto'
import Order from '../models/orderModel.js'
import User from '../models/userModel.js'
import { Area, Hub, Lane, Settings } from '../models/operationsModel.js'
import { HttpError } from './http.js'
import { airMeters, validPoint } from './maps.js'
import { activeOrder, hybridEnabled, operation, record, role, system } from './operations.js'
import { activeAssignment, failureReasons, fulfillmentView, proofPurpose, verifyProof } from './proof.js'
import { planReturn, returnLeg } from './returns.js'
import { oneOf, text } from './validation.js'
import { plannedView } from './planning.js'
import { coordinated, milestoneSteps, nextCoordinated, recordedStage } from './lifecycle.js'
import { notifyShipment } from './notifications.js'

const vehicles = {
    bike: { kg: 8, cm: 60 }, car: { kg: 20, cm: 100 },
    van: { kg: 30, cm: 200 }, truck: { kg: 30, cm: 200 }
}
const activeFilter = (agents) => ({ agentId: { $in: agents }, status: activeOrder })
const currentLeg = (order) => order.logistics.legs[order.logistics.activeLeg]
const reference = (order) => order.trackingReference || order.orderID
const conflict = (message = 'Shipment action is unavailable at this stage') => new HttpError(409, message)

export async function workload(agentIds, session) {
    const result = await Order.aggregate([{ $match: activeFilter(agentIds) }, { $group: { _id: '$agentId', count: { $sum: 1 } } }]).session(session || null)
    return new Map(result.map(({ _id, count }) => [_id, count]))
}

function missingCoverage(agent, leg) {
    const areas = agent.agent?.areas || []
    return leg.areaIds.filter((area) => !areas.includes(area))
}

function riderRestriction(agent, order) {
    if (agent.access !== 'active') return 'The selected rider’s account is inactive or suspended.'
    const profile = agent.agent
    if (profile?.online !== true) return 'The selected rider is offline.'
    const leg = currentLeg(order)
    if (missingCoverage(agent, leg).length) return 'The selected rider is not assigned to every required service area.'
    const vehicle = vehicles[profile.vehicle]
    if (!vehicle) return 'The selected rider has no eligible vehicle configured.'
    if (['intercity', 'return_intercity'].includes(leg.kind) && !['van', 'truck'].includes(profile.vehicle)) {
        return 'This intercity leg requires a van or truck.'
    }
    const largestDimension = Math.max(order.parcel.length || 0, order.parcel.breadth || 0, order.parcel.height || 0)
    if (order.parcel.weight > vehicle.kg || largestDimension > vehicle.cm) {
        return 'The parcel exceeds the selected rider’s vehicle weight or size limit.'
    }
    return null
}

const capacityOf = (agent, settings) => agent.agent.capacity ?? settings.riderCapacity
const workloadOf = (agent, load) => load.get(String(agent._id)) || 0

async function chooseRider(order, agentId, session, settings, at) {
    const leg = currentLeg(order)
    const riders = { role: 'delivery agent', roleAssignedByServer: true }
    if (agentId) {
        const agent = await User.findOne({ ...riders, _id: agentId }).select('name access agent').session(session)
        if (!agent) throw new HttpError(404, 'Provisioned delivery rider not found')
        const reason = riderRestriction(agent, order)
        if (reason) {
            const missing = agent.access === 'active' && agent.agent?.online && missingCoverage(agent, leg)
            if (missing?.length) {
                const areas = await Area.find({ _id: { $in: missing } }).select('name').sort('name').session(session).lean()
                if (areas.length) throw conflict('The selected rider is missing required service areas: ' + areas.map(({ name }) => name).join(', ') + '.')
            }
            throw conflict(reason)
        }
        const load = await workload([agentId], session)
        const capacity = capacityOf(agent, settings)
        if (workloadOf(agent, load) >= capacity) {
            throw conflict(`The selected rider is at capacity (${workloadOf(agent, load)}/${capacity} active assignments).`)
        }
        return agent
    }
    const { eligible, load } = await eligibleRiders(order, session, settings)
    return bestRider(eligible, load, leg, at)
}

async function eligibleRiders(order, session, settings) {
    const candidates = (await User.find({ role: 'delivery agent', roleAssignedByServer: true,
        'agent.online': true, access: 'active', 'agent.areas': { $all: currentLeg(order).areaIds } })
        .select('name access agent').session(session)).filter((agent) => !riderRestriction(agent, order))
    const load = await workload(candidates.map((agent) => String(agent._id)), session)
    return { eligible: candidates.filter((agent) => workloadOf(agent, load) < capacityOf(agent, settings)), load }
}

export function assignmentHub(order) {
    if (order.logistics?.type !== 'hub') return null
    const leg = currentLeg(order)
    if (!['pending', 'assigned'].includes(leg?.state)) return null
    if (leg.kind === 'pickup' && order.status === 'confirmed' && order.logistics.custody === 'sender') return leg.toHub
    const stages = { intercity: 'at_origin', last_mile: 'at_destination',
        return_intercity: 'return_in_progress', return_last_mile: 'return_in_progress' }
    return stages[leg.kind] === order.status && order.logistics.custody === 'hub' ? leg.fromHub : null
}

async function authorizeHubAssignment(order, manager, hub, expectedLeg, session) {
    const invalidHub = () => new HttpError(404, 'Shipment is not assignable at this hub')
    if (!hub || !manager.managedHubs.includes(hub) || assignmentHub(order) !== hub ||
        !await Hub.exists({ _id: hub, active: true }).session(session)) throw invalidHub()
    const leg = currentLeg(order)
    if (expectedLeg !== leg.kind) throw conflict('The active transport leg changed. Refresh the hub inventory.')
    if (['intercity', 'return_intercity'].includes(leg.kind) &&
        (!await Lane.exists({ _id: leg.lane || order.logistics.lane, origin: hub, destination: leg.toHub, active: true }).session(session) ||
        !await Hub.exists({ _id: leg.toHub, active: true }).session(session))) throw conflict('Onward transport lane is unavailable')
}

export async function hubRiderOptions(principal, orderID, hub, leg) {
    role(principal, 'hub manager')
    return operation(principal, async (session, settings, manager) => {
        const order = await Order.findOne({ orderID, 'logistics.type': 'hub' }).session(session)
        if (!order) throw new HttpError(404, 'Shipment is not assignable at this hub')
        await authorizeHubAssignment(order, manager, hub, leg, session)
        const { eligible, load } = await eligibleRiders(order, session, settings)
        return eligible.map((agent) => ({ id: String(agent._id), name: agent.name || 'Delivery rider',
            vehicle: agent.agent.vehicle, workload: workloadOf(agent, load), capacity: capacityOf(agent, settings) }))
    })
}

function pickupDistance(agent, leg, at) {
    const location = agent.agent.location
    const age = at - location?.at
    const start = leg.route?.lines?.[0]?.[0]
    return age >= 0 && age < 15 * 60_000 && validPoint(location.point) && validPoint(start)
        ? airMeters(location.point, start) : null
}

function bestRider(eligible, load, leg, at) {
    const ranked = eligible.map((agent) => ({
        agent, distance: pickupDistance(agent, leg, at),
        count: load.get(String(agent._id)) || 0, idle: agent.agent.idleSince?.valueOf() || 0
    }))
    // Only compare proximity when every candidate has a recent point.
    const compareDistance = ranked.every((entry) => entry.distance !== null)
    ranked.sort((a, b) => (compareDistance ? a.distance - b.distance : 0) || a.count - b.count ||
        a.idle - b.idle || String(a.agent._id).localeCompare(String(b.agent._id)))
    return ranked[0]?.agent
}

function addEvent(order, principal, status, at, hub) {
    order.events.push({ status, at, actorId: principal.userid, actorRole: principal.role === 'delivery agent' ? 'agent' :
        principal.role === 'user' ? 'customer' : principal.role, hub, leg: currentLeg(order).kind })
}

async function release(order, session, at, outcome) {
    if (!order.agentId) return
    const agentId = order.agentId
    const assignment = order.logistics.assignments.findLast((entry) => !entry.endedAt)
    if (assignment) {
        assignment.endedAt = at
        assignment.outcome = outcome
    }
    order.agentId = undefined
    if (!await Order.exists({ ...activeFilter([agentId]), _id: { $ne: order._id } }).session(session)) {
        await User.updateOne({ _id: agentId }, { $set: { 'agent.idleSince': at } }, { session })
    }
}

export async function assignLeg(principal, orderID, agentId, hub, expectedLeg) {
    role(principal, 'admin', 'system', 'hub manager')
    const automatic = principal.role === 'system'
    return operation(principal, async (session, settings, actor) => {
        const order = await Order.findOne({ orderID, 'logistics.type': automatic ? 'direct' : { $exists: true } }).session(session)
        if (!order) {
            if (automatic) return null
            throw new HttpError(404, 'Hybrid shipment not found')
        }
        if (principal.role === 'hub manager') {
            await authorizeHubAssignment(order, actor, hub, expectedLeg, session)
        }
        const leg = currentLeg(order)
        if (!['pending', 'assigned'].includes(leg.state) || (automatic && leg.state !== 'pending')) {
            if (automatic) return null
            throw conflict()
        }
        if (order.agentId && order.agentId === agentId) return order
        if (!agentId && !automatic) {
            if (!order.agentId) return order
            const at = new Date()
            const prior = activeAssignment(order)
            await release(order, session, at, 'released')
            leg.agent = undefined
            leg.milestone = undefined
            leg.state = 'pending'
            order.logistics.assignmentState = 'pending'
            addEvent(order, principal, 'awaiting_assignment', at, hub)
            await order.save({ session })
            await record(session, principal, 'assignment.released', orderID, { leg: leg.kind, hub, reference: reference(order), agent: prior?.agent, assignment: prior?.id })
            return order
        }
        const at = new Date()
        const rider = await chooseRider(order, agentId, session, settings, at)
        if (!rider) return null
        const reassigned = Boolean(order.agentId)
        await release(order, session, at, 'reassigned')
        const id = String(rider._id)
        order.agentId = id
        order.assignedAt = at
        leg.agent = id
        leg.milestone = undefined
        leg.state = 'assigned'
        order.logistics.assignmentState = 'assigned'
        const mode = automatic ? 'automatic' : 'manual'
        order.logistics.assignments.push({ id: randomUUID(), leg: leg.kind, agent: id, mode, actor: principal.userid, at })
        addEvent(order, principal, 'assigned', at, hub)
        await order.save({ session })
        await notifyShipment(session, order, 'assigned', at, { riderName: rider.name })
        await record(session, principal, reassigned ? 'assignment.reassigned' : 'assignment.created', orderID, { mode, leg: leg.kind, agent: id, hub, reference: reference(order), assignment: activeAssignment(order).id })
        return order
    })
}

const riderStages = {
    direct: { reattempt_authorized: 'out_for_delivery', confirmed: 'picked', picked: 'intransit', intransit: 'out_for_delivery', out_for_delivery: 'delivered' },
    pickup: { confirmed: 'picked' },
    intercity: { dispatched: 'intercity' },
    last_mile: { reattempt_authorized: 'out_for_delivery', at_destination: 'out_for_delivery', out_for_delivery: 'delivered' }
}
riderStages.return_intercity = { return_in_progress: 'return_in_transit' }
riderStages.return_direct = { return_in_progress: 'returning_to_sender', returning_to_sender: 'returned' }
riderStages.return_last_mile = riderStages.return_direct
const nextRider = (order) => {
    if (coordinated(order)) return nextCoordinated(order)
    const leg = currentLeg(order)
    if (['last_mile', 'return_last_mile', 'return_intercity'].includes(leg.kind) && leg.state !== 'in_progress') return null
    return riderStages[leg.kind]?.[order.status] || null
}
const transitionKey = (order) => [activeAssignment(order)?.id, order.fulfillment?.attempt].join(':')
const cashPoint = (order, status) => status === ((order.payment.collectionPoint || 'delivery') === 'pickup' ? 'picked' : 'delivered')

async function arrive(order, session, at, next) {
    await release(order, session, at, 'completed')
    currentLeg(order).state = 'complete'
    order.logistics.activeLeg += 1
    currentLeg(order).state = 'pending'
    order.logistics.assignmentState = 'pending'
    order.logistics.custody = 'hub'
    order.status = next
}

export async function riderTransition(principal, orderID, status, codCollected, otp, key) {
    role(principal, 'delivery agent')
    const updated = await operation(principal, async (session) => {
        const order = await Order.findOne({ orderID, 'logistics.type': { $exists: true }, agentId: principal.userid }).select('+handoverCode').session(session)
        if (!order) {
            // A completed delivery releases the reservation and remains an idempotent retry.
            const done = status === 'delivered' && codCollected === true && await Order.findOne({
                orderID, status, 'fulfillment.attempt': { $exists: false }, 'payment.collectedBy': principal.userid
            }).session(session)
            if (done) return done
            throw new HttpError(404, 'Assigned shipment not found')
        }
        const coordination = coordinated(order)
        if (coordination && key !== transitionKey(order)) throw conflict('The assigned leg or attempt changed. Refresh the shipment.')
        if (recordedStage(order) === status &&
            (milestoneSteps.has(status) || Object.values(riderStages[currentLeg(order).kind] || {}).includes(status))) return order
        if (order.fulfillment?.transfer) throw conflict('Complete or cancel the requested custody transfer before continuing')
        const leg = currentLeg(order)
        if (!status || nextRider(order) !== status || !['assigned', 'in_progress'].includes(leg.state)) throw conflict()
        if (coordination && milestoneSteps.has(status)) {
            if (codCollected !== undefined || otp !== undefined) throw new HttpError(400, 'Cash and verification are recorded at the physical handover')
            const hub = status === 'hub_dispatch_ready' ? leg.fromHub : ['hub_arrived', 'hub_receipt_requested'].includes(status) ? leg.toHub : undefined
            if (hub && !await Hub.exists({ _id: hub, active: true }).session(session)) throw conflict('Hub is inactive')
            const at = new Date()
            leg.milestone = status
            addEvent(order, principal, status, at, hub)
            await order.save({ session })
            await notifyShipment(session, order, status, at, { hub })
            await record(session, principal, 'shipment.milestone', orderID, { status, leg: leg.kind, hub })
            return order
        }
        const collect = cashPoint(order, status)
        if (collect ? codCollected !== true : codCollected !== undefined) throw new HttpError(400, 'Confirm cash collection at the designated stop')
        const at = new Date()
        const complete = ['delivered', 'returned'].includes(status)
        if (complete && order.fulfillment) {
            const error = await verifyProof(order, otp, session)
            if (error) return { handoverError: error }
            const assignment = activeAssignment(order)
            const proof = { at, actor: principal.userid, assignment: assignment.id, attempt: order.fulfillment.attempt, method: 'otp' }
            if (status === 'delivered') order.fulfillment.deliveryProof = proof
            else order.fulfillment.returnProof = proof
        } else if (otp !== undefined) throw new HttpError(400, 'A code can only be submitted for a verified handover')
        if (collect) {
            if (order.payment.status !== 'pending') throw conflict('Cash collection is already recorded or void')
            order.payment.status = 'collected'
            order.payment.collectedAt = at
            order.payment.collectedBy = principal.userid
            order.payment.collectedAmountMinor = order.payment.amountMinor
            order.payment.collectionAssignment = activeAssignment(order)?.id
        }
        if (status === 'delivered' && order.payment.status !== 'collected') throw conflict('Cash collection must be recorded first')
        order.status = status
        leg.milestone = undefined
        order.logistics.custody = status === 'returned' ? 'sender' : status === 'delivered' ? 'recipient' : 'agent'
        currentLeg(order).state = complete ? 'complete' : 'in_progress'
        if (complete) {
            order.logistics.assignmentState = 'finished'
            await release(order, session, at, 'completed')
        }
        addEvent(order, principal, status, at)
        await order.save({ session })
        await notifyShipment(session, order, status, at)
        if (collect) await notifyShipment(session, order, 'cash_collected', at, { rider: principal.userid })
        await record(session, principal, 'shipment.transition', orderID, { status, leg: currentLeg(order).kind })
        return order
    })
    if (updated.handoverError) throw updated.handoverError
    if (['delivered', 'returned'].includes(updated.status)) wakeDispatch()
    return updated
}

export function hubAction(order, hub) {
    const { originHub, destinationHub, custody } = order.logistics
    const leg = currentLeg(order)
    if (coordinated(order)) {
        if (custody === 'agent' && leg.state === 'in_progress' && leg.toHub === hub && leg.milestone === 'hub_receipt_requested') return 'receive'
        if (custody === 'hub' && leg.state === 'assigned' && leg.fromHub === hub && leg.milestone === 'hub_dispatch_ready') return 'dispatch'
        return null
    }
    if (returnLeg(leg)) {
        const receiptStage = leg.kind === 'return_intercity' ? 'return_in_transit' : 'return_in_progress'
        if (order.status === receiptStage && custody === 'agent' && leg.state === 'in_progress' && leg.toHub === hub) return 'receive'
        if (order.status !== 'return_in_progress') return null
        if (custody === 'hub' && leg.state === 'assigned' && leg.fromHub === hub) return 'dispatch'
        return null
    }
    if (custody === 'agent' && leg.state === 'in_progress' &&
        ((hub === originHub && order.status === 'picked') || (hub === destinationHub && order.status === 'intercity'))) return 'receive'
    if (custody === 'hub' && leg.state === 'assigned' &&
        ((hub === originHub && order.status === 'at_origin') || (hub === destinationHub && order.status === 'at_destination'))) return 'dispatch'
    return null
}

export function hubHandoverView(order, hub) {
    const action = hubAction(order, hub)
    if (!action) return null
    const parcel = order.parcel
    return { action, key: coordinated(order) ? [activeAssignment(order)?.id, action].join(':') : undefined,
        parcel: parcel && { type: parcel.parcelType, weight: parcel.weight, fragile: parcel.fragile } }
}

const hubShipmentFilter = (hub, ref) => ({ trackingReference: ref, $or: [
    { 'logistics.originHub': hub }, { 'logistics.destinationHub': hub }
] })

export async function previewHubHandover(principal, hub, ref) {
    role(principal, 'hub manager')
    return operation(principal, async (session, settings, manager) => {
        if (!manager.managedHubs.includes(hub) || !await Hub.exists({ _id: hub, active: true }).session(session)) {
            throw new HttpError(404, 'Hub not found')
        }
        const order = await Order.findOne(hubShipmentFilter(hub, ref)).session(session)
        const handover = order && hubHandoverView(order, hub)
        if (!handover) throw new HttpError(404, 'No pending handover for this reference at your hub')
        return handover
    })
}

export async function handover(principal, hub, ref, action, key) {
    role(principal, 'hub manager')
    const updated = await operation(principal, async (session, settings, manager) => {
        if (!manager.managedHubs.includes(hub)) throw new HttpError(404, 'Hub not found')
        const order = await Order.findOne(hubShipmentFilter(hub, ref)).session(session)
        if (!order) throw new HttpError(404, 'Shipment reference not found at this hub')
        const pending = hubHandoverView(order, hub)
        if (pending?.action !== action || (coordinated(order) && pending?.key !== key)) {
            throw conflict('This handover is unavailable or has already been recorded. Review the pending request again.')
        }
        const leg = currentLeg(order)
        const riderId = order.agentId
        if (!await Hub.exists({ _id: hub, active: true }).session(session)) throw conflict('Hub is inactive')
        const at = new Date()
        if (action === 'receive') {
            await arrive(order, session, at, returnLeg(leg) ? 'return_in_progress' : hub === order.logistics.originHub ? 'at_origin' : 'at_destination')
            // Receipt belongs to the arriving leg even though the next leg now owns dispatch.
            order.events.push({ status: returnLeg(leg) ? 'return_received' : order.status, at, actorId: principal.userid, actorRole: principal.role, hub, leg: leg.kind })
        } else {
            if (['intercity', 'return_intercity'].includes(leg.kind) && (!await Lane.exists({ _id: leg.lane || order.logistics.lane, active: true,
                origin: hub, destination: leg.toHub }).session(session) || !await Hub.exists({ _id: leg.toHub, active: true }).session(session))) {
                throw conflict('Onward transport lane is unavailable')
            }
            const rider = await User.findById(order.agentId).session(session)
            if (!rider || riderRestriction(rider, order)) throw conflict('Onward rider is unavailable')
            leg.state = 'in_progress'
            order.logistics.custody = 'agent'
            if (leg.kind === 'intercity') order.status = 'dispatched'
            addEvent(order, principal, returnLeg(leg) ? 'return_dispatched' : leg.kind === 'last_mile' ? 'last_mile_handover' : order.status, at, hub)
        }
        const type = order.events.at(-1).status
        leg.milestone = coordinated(order) && action === 'dispatch' && leg.kind !== 'intercity' ? type : undefined
        await order.save({ session })
        await notifyShipment(session, order, type, at, { hub, leg: leg.kind, rider: riderId })
        await record(session, principal, 'hub.' + action, order.orderID, { hub, leg: leg.kind, status: order.status })
        return order
    })
    if (action === 'receive') wakeDispatch()
    return updated
}

export async function cancelHybrid(principal, orderID) {
    const result = await operation(principal, async (session) => {
        const order = await Order.findOne({ orderID, userid: principal.userid }).session(session)
        if (!order) throw new HttpError(404, 'Shipment not found')
        if (order.status === 'cancelled') return order
        if (order.status !== 'confirmed' || order.logistics.custody !== 'sender') throw conflict('Only shipments awaiting pickup can be cancelled')
        const at = new Date()
        await release(order, session, at, 'cancelled')
        order.status = 'cancelled'
        order.payment.status = 'void'
        order.logistics.assignmentState = 'cancelled'
        for (const leg of order.logistics.legs) {
            leg.state = 'cancelled'
            leg.milestone = undefined
        }
        addEvent(order, principal, 'cancelled', at)
        await order.save({ session })
        await record(session, principal, 'shipment.cancelled', orderID)
        return order
    })
    wakeDispatch()
    return result
}

export function riderView(order, riderId, hubs) {
    const active = order.agentId === riderId
    const assignment = order.logistics.assignments.findLast((entry) => entry.agent === riderId)
    const leg = active ? currentLeg(order) : order.logistics.legs.find((item) => item.kind === assignment?.leg)
    const address = (value) => value && ({
        address: value.address, formatted: value.mapSelection ? value.address : undefined, city: value.city, state: value.state, pincode: value.pincode, contact: value.contact
    })
    const from = active ? (leg.fromHub ? hubs.get(leg.fromHub) : address(returnLeg(leg) ? order.delivery : order.pickup)) : null
    const to = active ? (leg.toHub ? hubs.get(leg.toHub) : address(returnLeg(leg) ? order.pickup : order.delivery)) : null
    const nextStatus = active ? nextRider(order) : null
    const showCash = active
    return { orderID: order.orderID, trackingReference: reference(order), status: order.status, stage: recordedStage(order), active,
        transitionKey: active && coordinated(order) ? transitionKey(order) : undefined,
        canReportFailure: active && ['direct', 'last_mile'].includes(leg?.kind) && order.fulfillment &&
            recordedStage(order) === (coordinated(order) ? 'delivery_arrived' : 'out_for_delivery'),
        assignmentMode: assignment?.mode, assignmentLeg: assignment?.leg, assignmentOutcome: assignment?.outcome,
        logistics: plannedView(order.logistics, leg && active ? [leg] : []),
        from, to, nextStatus, fulfillment: active ? fulfillmentView(order) : undefined,
        requiresCode: active && ['delivered', 'returned'].includes(nextStatus) && !!proofPurpose(order),
        transfer: order.fulfillment?.transfer &&
            [order.fulfillment.transfer.from, order.fulfillment.transfer.to].includes(riderId) ? {
                id: order.fulfillment.transfer.id,
                action: riderId === order.fulfillment.transfer.from ? order.fulfillment.transfer.releasedAt ? null : 'release'
                    : order.fulfillment.transfer.releasedAt ? 'receive' : null
            } : undefined,
        requiresCash: showCash && !!nextStatus && cashPoint(order, nextStatus),
        payer: showCash ? order.payment.payer || 'receiver' : null, amountMinor: showCash ? order.payment.amountMinor : null, paymentStatus: showCash ? order.payment.status : null }
}

export async function hubAddresses(orders) {
    const ids = [...new Set(orders.flatMap((order) => order.logistics ? [order.logistics.originHub, order.logistics.destinationHub].filter(Boolean) : []))]
    const hubs = await Hub.find({ _id: { $in: ids } }).select('name address city state pincode').lean()
    return new Map(hubs.map((hub) => [String(hub._id), hub]))
}

export async function riderAvailability(principal, online) {
    role(principal, 'delivery agent')
    const filter = { _id: principal.userid }
    if (online !== undefined) {
        await operation(principal, async (session) => {
            await User.updateOne(filter, { $set: { 'agent.online': online } }, { session })
            await record(session, principal, 'rider.availability', principal.userid, { online })
        })
        if (online) wakeDispatch()
    }
    const [rider, settings, load] = await Promise.all([
        User.findOne(filter).select('agent access').lean(), Settings.findById('network').lean(), workload([principal.userid])
    ])
    const count = load.get(principal.userid) || 0
    const capacity = rider.agent?.capacity ?? settings.riderCapacity
    return { access: rider.access || 'active', online: rider.agent?.online === true, count, capacity,
        available: rider.agent?.online === true && count < capacity }
}

let running
let timer
let cursor
let lastNudge = 0
let stopped = true
let requested = false
const pendingDirect = { 'logistics.type': 'direct', 'logistics.assignmentState': 'pending', status: 'confirmed' }

async function reconcile() {
    const active = await User.exists({ role: 'delivery agent', roleAssignedByServer: true, access: 'active', 'agent.online': true })
    if (!active) return
    const records = await Order.find({ ...pendingDirect, ...(cursor ? { _id: { $gt: cursor } } : {}) })
        .sort({ _id: 1 }).limit(32).select('orderID').lean()
    for (const order of records) {
        if (stopped) break
        await assignLeg(system, order.orderID)
        cursor = order._id
    }
    if (records.length < 32) cursor = undefined
}

function processQueue() {
    if (stopped) return
    if (running) { requested = true; return }
    lastNudge = Date.now()
    running = reconcile().catch(() => console.error('Dispatch reconciliation failed')).finally(() => {
        running = undefined
        if (requested) {
            requested = false
            wakeDispatch()
        }
    })
}

export function wakeDispatch() {
    if (stopped || !hybridEnabled) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
        timer = undefined
        processQueue()
    }, Math.max(250, 1500 - (Date.now() - lastNudge)))
    timer.unref()
}

let interval
export function startDispatch() {
    if (!hybridEnabled) return
    stopped = false
    wakeDispatch()
    interval = setInterval(processQueue, 30_000)
    interval.unref()
}

export async function stopDispatch() {
    stopped = true
    clearInterval(interval)
    clearTimeout(timer)
    await running
}

export async function activeCoverage(spec, session) {
    for (const value of spec) {
        if (!await Area.exists({ _id: value, active: true }).session(session)) throw conflict('Select active service areas')
    }
}

export async function failDelivery(principal, orderID, attempt, rawReason, rawNotes, atStop) {
    role(principal, 'delivery agent')
    const reason = oneOf(rawReason, failureReasons, 'failure reason')
    const notes = text(rawNotes ?? '', 'failure explanation', { optional: reason !== 'other', max: 500 })
    if (atStop !== true) throw new HttpError(400, 'Confirm that the attempt took place at the recorded delivery address')
    return operation(principal, async (session) => {
        const order = await Order.findOne({ orderID, agentId: principal.userid }).select('+handoverCode').session(session)
        if (!order) throw new HttpError(404, 'Assigned shipment not found')
        const leg = order.logistics && currentLeg(order)
        const state = order.fulfillment
        if (!state || state.attempt !== attempt || state.failures.some((entry) => entry.attempt === attempt) ||
            recordedStage(order) !== (coordinated(order) ? 'delivery_arrived' : 'out_for_delivery') ||
            !['direct', 'last_mile'].includes(leg?.kind) ||
            order.logistics.custody !== 'agent' || !validPoint(leg.toPoint)) throw conflict('No matching delivery attempt can be recorded')
        const at = new Date()
        state.failures.push({ attempt, reason, notes, at, rider: principal.userid, leg: leg.kind,
            assignment: activeAssignment(order).id, custody: 'agent', point: leg.toPoint })
        // State and attempt invalidate the verifier. Keep the last digest to avoid
        // issuing the same decimal value for a subsequent handover.
        order.status = attempt === 2 ? 'return_requested' : 'delivery_failed'
        leg.milestone = undefined
        addEvent(order, principal, 'delivery_failed', at)
        if (attempt === 2) addEvent(order, principal, 'return_requested', at)
        await order.save({ session })
        await notifyShipment(session, order, 'delivery_failed', at)
        await record(session, principal, 'delivery.failed', orderID, { attempt, reason })
        return order
    })
}

export async function reviewDelivery(principal, orderID, action) {
    role(principal, 'admin')
    const reviewed = await operation(principal, async (session) => {
        const order = await Order.findOne({ orderID, 'fulfillment.attempt': { $exists: true } }).select('+handoverCode').session(session)
        if (!order) throw new HttpError(404, 'Shipment not found')
        const state = order.fulfillment
        const at = new Date()
        if (action === 'reattempt') {
            if (order.status !== 'delivery_failed' || state.attempt !== 1 || !order.agentId) throw conflict('A second attempt is unavailable')
            state.attempt = 2
            // Same rider retains custody. Their next action starts attempt two.
            order.status = 'reattempt_authorized'
            addEvent(order, principal, 'reattempt_authorized', at)
        } else if (order.status === 'delivery_failed') {
            order.status = 'return_requested'
            addEvent(order, principal, 'return_requested', at)
        } else if (order.status !== 'return_requested') throw conflict('A return is unavailable for this shipment')
        await order.save({ session })
        if (action === 'reattempt') await notifyShipment(session, order, 'reattempt_authorized', at)
        await record(session, principal, action === 'reattempt' ? 'delivery.reattempt_authorized' : 'return.requested', orderID)
        return order
    })
    if (action === 'reattempt') return reviewed
    let planned
    let exception
    try {
        planned = await planReturn(reviewed)
    } catch (error) {
        if (!(error instanceof HttpError)) throw error
        exception = error.status === 503 ? 'Routing is temporarily unavailable. Retry return planning later.' : error.message
    }
    return operation(principal, async (session, settings) => {
        const order = await Order.findOne({ orderID }).session(session)
        if (!order || order.status !== 'return_requested' || order.agentId !== reviewed.agentId ||
            order.logistics.custody !== 'agent') throw conflict('Return custody changed. Reload the shipment.')
        if (planned && (planned.networkVersion !== settings.networkVersion || planned.failureCount !== order.fulfillment.failures.length)) {
            throw conflict('The network or custody changed. Retry return planning.')
        }
        order.fulfillment.returnException = exception
        const at = new Date()
        if (planned) {
            currentLeg(order).state = 'complete'
            const held = activeAssignment(order)
            held.endedAt = at
            held.outcome = 'return_started'
            order.logistics.legs.push(...planned.legs)
            order.logistics.activeLeg += 1
            order.logistics.assignments.push({ id: randomUUID(), leg: currentLeg(order).kind,
                agent: order.agentId, mode: 'manual', actor: principal.userid, at })
            order.status = 'return_in_progress'
            addEvent(order, principal, 'return_in_progress', at)
        }
        await order.save({ session })
        await notifyShipment(session, order, planned ? 'return_in_progress' : 'return_blocked', at)
        await record(session, principal, planned ? 'return.planned' : 'return.blocked', orderID)
        return order
    })
}

export async function requestReturnTransfer(principal, orderID, target) {
    role(principal, 'admin')
    return operation(principal, async (session, settings) => {
        const order = await Order.findOne({ orderID, status: 'return_in_progress' }).session(session)
        if (!order?.agentId || order.logistics.custody !== 'agent' || currentLeg(order).kind !== 'return_direct') {
            throw conflict('A custody transfer is available before the direct return handover starts')
        }
        if (target === null) {
            if (!order.fulfillment.transfer) throw conflict('There is no pending transfer to cancel')
            order.fulfillment.transfer = undefined
        } else {
            if (order.fulfillment.transfer) throw conflict('Resolve the existing transfer before requesting another')
            if (target === order.agentId) throw conflict('Select a different eligible rider')
            await chooseRider(order, target, session, settings, new Date())
            order.fulfillment.transfer = { id: randomUUID(), from: order.agentId, to: target, approvedBy: principal.userid, requestedAt: new Date() }
        }
        await order.save({ session })
        if (target) await notifyShipment(session, order, 'return_transfer_requested', order.fulfillment.transfer.requestedAt, { rider: target, nonce: order.fulfillment.transfer.id })
        await record(session, principal, target ? 'return.transfer_requested' : 'return.transfer_cancelled', orderID)
        return order
    })
}

export async function confirmReturnTransfer(principal, orderID, id, action) {
    role(principal, 'delivery agent')
    const order = await operation(principal, async (session, settings) => {
        const shipment = await Order.findOne({ orderID, status: 'return_in_progress', 'fulfillment.transfer.id': id,
            ['fulfillment.transfer.' + (action === 'release' ? 'from' : 'to')]: principal.userid }).session(session)
        if (!shipment) throw new HttpError(404, 'Custody transfer not found')
        const transfer = shipment.fulfillment.transfer
        if (shipment.logistics.custody !== 'agent' || shipment.agentId !== transfer.from ||
            currentLeg(shipment).kind !== 'return_direct') throw conflict('Return custody changed')
        const at = new Date()
        if (action === 'release') {
            if (transfer.releasedAt) return shipment
            transfer.releasedAt = at
        } else {
            if (!transfer.releasedAt) throw conflict('The holding rider must first confirm the handover')
            await chooseRider(shipment, principal.userid, session, settings, at)
            await release(shipment, session, at, 'handed_over')
            shipment.agentId = principal.userid
            shipment.assignedAt = at
            currentLeg(shipment).agent = principal.userid
            shipment.logistics.assignments.push({ id: randomUUID(), leg: 'return_direct', agent: principal.userid,
                mode: 'manual', actor: transfer.approvedBy, at })
            shipment.fulfillment.transfer = undefined
            addEvent(shipment, principal, 'return_handover', at)
        }
        await shipment.save({ session })
        await record(session, principal, action === 'release' ? 'return.transfer_released' : 'return.transfer_received', orderID)
        return shipment
    })
    if (action === 'receive') wakeDispatch()
    return order
}
