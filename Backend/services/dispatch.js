import Order from '../models/orderModel.js'
import User from '../models/userModel.js'
import { Area, Hub, Lane, Settings } from '../models/operationsModel.js'
import { HttpError } from './http.js'
import { airMeters, validPoint } from './maps.js'
import { activeOrder, hybridEnabled, operation, record, role, system } from './operations.js'
import { plannedView } from './planning.js'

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
    if (leg.kind === 'intercity' && !['van', 'truck'].includes(profile.vehicle)) {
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
        const agent = await User.findOne({ ...riders, _id: agentId }).select('access agent').session(session)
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
    const candidates = (await User.find({ ...riders, 'agent.online': true, access: 'active',
        'agent.areas': { $all: leg.areaIds } }).select('access agent').session(session))
        .filter((agent) => !riderRestriction(agent, order))
    const load = await workload(candidates.map((agent) => String(agent._id)), session)
    return bestRider(candidates.filter((agent) => workloadOf(agent, load) < capacityOf(agent, settings)), load, leg, at)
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

export async function assignLeg(principal, orderID, agentId) {
    role(principal, 'admin', 'system')
    const automatic = principal.role === 'system'
    return operation(principal, async (session, settings) => {
        const order = await Order.findOne({ orderID, 'logistics.type': automatic ? 'direct' : { $exists: true } }).session(session)
        if (!order) {
            if (automatic) return null
            throw new HttpError(404, 'Hybrid shipment not found')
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
            await release(order, session, at, 'released')
            leg.agent = undefined
            leg.state = 'pending'
            order.logistics.assignmentState = 'pending'
            addEvent(order, principal, 'awaiting_assignment', at)
            await order.save({ session })
            await record(session, principal, 'assignment.released', orderID, { leg: leg.kind })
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
        leg.state = 'assigned'
        order.logistics.assignmentState = 'assigned'
        const mode = automatic ? 'automatic' : 'manual'
        order.logistics.assignments.push({ leg: leg.kind, agent: id, mode, actor: principal.userid, at })
        addEvent(order, principal, 'assigned', at)
        await order.save({ session })
        await record(session, principal, reassigned ? 'assignment.reassigned' : 'assignment.created', orderID, { mode, leg: leg.kind, agent: id })
        return order
    })
}

const riderStages = {
    direct: { confirmed: 'picked', picked: 'intransit', intransit: 'out_for_delivery', out_for_delivery: 'delivered' },
    pickup: { confirmed: 'picked' },
    intercity: { dispatched: 'intercity' },
    last_mile: { at_destination: 'out_for_delivery', out_for_delivery: 'delivered' }
}
const nextRider = (order) => riderStages[currentLeg(order).kind][order.status] || null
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

export async function riderTransition(principal, orderID, status, codCollected) {
    role(principal, 'delivery agent')
    const updated = await operation(principal, async (session) => {
        const order = await Order.findOne({ orderID, 'logistics.type': { $exists: true }, agentId: principal.userid }).session(session)
        if (!order) {
            // A completed delivery releases the reservation and remains an idempotent retry.
            const done = status === 'delivered' && codCollected === true && await Order.findOne({
                orderID, status, 'payment.collectedBy': principal.userid
            }).session(session)
            if (done) return done
            throw new HttpError(404, 'Assigned shipment not found')
        }
        if (order.status === status) return order
        const leg = currentLeg(order)
        if (nextRider(order) !== status || !['assigned', 'in_progress'].includes(leg.state) ||
            (leg.kind === 'last_mile' && leg.state !== 'in_progress')) throw conflict()
        const collect = cashPoint(order, status)
        if (collect ? codCollected !== true : codCollected !== undefined) throw new HttpError(400, 'Confirm cash collection at the designated stop')
        const at = new Date()
        if (collect) {
            if (order.payment.status !== 'pending') throw conflict('Cash collection is already recorded or void')
            order.payment.status = 'collected'
            order.payment.collectedAt = at
            order.payment.collectedBy = principal.userid
        }
        if (status === 'delivered' && order.payment.status !== 'collected') throw conflict('Cash collection must be recorded first')
        order.status = status
        order.logistics.custody = status === 'delivered' ? 'recipient' : 'agent'
        currentLeg(order).state = status === 'delivered' ? 'complete' : 'in_progress'
        if (status === 'delivered') {
            order.logistics.assignmentState = 'finished'
            await release(order, session, at, 'completed')
        }
        addEvent(order, principal, status, at)
        await order.save({ session })
        await record(session, principal, 'shipment.transition', orderID, { status, leg: currentLeg(order).kind })
        return order
    })
    if (updated.status === 'delivered') wakeDispatch()
    return updated
}

export function hubAction(order, hub) {
    const { originHub, destinationHub, custody } = order.logistics
    const leg = currentLeg(order)
    if (custody === 'agent' && leg.state === 'in_progress' &&
        ((hub === originHub && order.status === 'picked') || (hub === destinationHub && order.status === 'intercity'))) return 'receive'
    if (custody === 'hub' && leg.state === 'assigned' &&
        ((hub === originHub && order.status === 'at_origin') || (hub === destinationHub && order.status === 'at_destination'))) return 'dispatch'
    return null
}

export async function handover(principal, hub, ref, action) {
    role(principal, 'hub manager')
    const updated = await operation(principal, async (session, settings, manager) => {
        if (!manager.managedHubs.includes(hub)) throw new HttpError(404, 'Hub not found')
        const order = await Order.findOne({ trackingReference: ref, $or: [
            { 'logistics.originHub': hub }, { 'logistics.destinationHub': hub }
        ] }).session(session)
        if (!order) throw new HttpError(404, 'Shipment reference not found at this hub')
        if (hubAction(order, hub) !== action) throw conflict('This handover is unavailable or has already been recorded')
        const leg = currentLeg(order)
        if (!await Hub.exists({ _id: hub, active: true }).session(session)) throw conflict('Hub is inactive')
        const at = new Date()
        if (action === 'receive') {
            await arrive(order, session, at, hub === order.logistics.originHub ? 'at_origin' : 'at_destination')
            // Receipt belongs to the arriving leg even though the next leg now owns dispatch.
            order.events.push({ status: order.status, at, actorId: principal.userid, actorRole: principal.role, hub, leg: leg.kind })
        } else {
            if (leg.kind === 'intercity' && (!await Lane.exists({ _id: order.logistics.lane, active: true,
                origin: hub, destination: leg.toHub }).session(session) || !await Hub.exists({ _id: leg.toHub, active: true }).session(session))) {
                throw conflict('Onward transport lane is unavailable')
            }
            const rider = await User.findById(order.agentId).session(session)
            if (!rider || riderRestriction(rider, order)) throw conflict('Onward rider is unavailable')
            leg.state = 'in_progress'
            order.logistics.custody = 'agent'
            if (leg.kind === 'intercity') order.status = 'dispatched'
            addEvent(order, principal, leg.kind === 'last_mile' ? 'last_mile_handover' : order.status, at, hub)
        }
        await order.save({ session })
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
        for (const leg of order.logistics.legs) leg.state = 'cancelled'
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
        address: value.address, city: value.city, state: value.state, pincode: value.pincode, contact: value.contact
    })
    const from = active ? (leg.fromHub ? hubs.get(leg.fromHub) : address(order.pickup)) : null
    const to = active ? (leg.toHub ? hubs.get(leg.toHub) : address(order.delivery)) : null
    const nextStatus = active && (leg.kind !== 'last_mile' || leg.state === 'in_progress') ? nextRider(order) : null
    const showCash = active && ['direct', 'last_mile'].includes(leg.kind)
    return { orderID: order.orderID, trackingReference: reference(order), status: order.status, active,
        assignmentMode: assignment?.mode, assignmentLeg: assignment?.leg, assignmentOutcome: assignment?.outcome,
        logistics: plannedView(order.logistics, leg && active ? [leg] : []),
        from, to, nextStatus, requiresCash: showCash && !!nextStatus && cashPoint(order, nextStatus),
        amountMinor: showCash ? order.payment.amountMinor : null, paymentStatus: showCash ? order.payment.status : null }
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
