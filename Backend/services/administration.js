import { recordedStage } from './lifecycle.js'
import { hubNameForEvent } from './planning.js'
import { randomBytes } from 'node:crypto'
import { config } from '../config.js'
import User from '../models/userModel.js'
import Session from '../models/sessionModel.js'
import Order, { shipmentStates } from '../models/orderModel.js'
import { documentTypes } from './documents.js'
import { fulfillmentView } from './proof.js'
import { returnLeg } from './returns.js'
import { Area, Audit, Hub, Lane, Settings } from '../models/operationsModel.js'
import { activeCoverage, assignmentHub, hubAction, hubHandoverView, wakeDispatch, workload } from './dispatch.js'
import { HttpError } from './http.js'
import { normalizeState, validPoint } from './maps.js'
import { activeOrder, operation, record, settingsView } from './operations.js'
import { hash, sendRecoveryMail } from './recoveryMail.js'
import { booleanValue, emailAddress, fields, objectId, oneOf, pagination, postalCode, text } from './validation.js'

const statuses = ['active', 'inactive', 'suspended']
const staffRoles = ['delivery agent', 'hub manager']
const recent = { createdAt: -1, _id: -1 }
const conflict = (message) => new HttpError(409, message)
const missing = () => new HttpError(404, 'Record not found')
const number = (value, min, max, label) => {
    if (!Number.isInteger(value) || value < min || value > max) throw new HttpError(400, `Invalid ${label}`)
    return value
}
const array = (value, transform, max) => {
    if (!Array.isArray(value) || value.length > max) throw new HttpError(400, 'Invalid list')
    return [...new Set(value.map((item) => transform(item)))]
}
const stringId = (value) => String(value)
const reference = ({ orderID, trackingReference }) => trackingReference || orderID
const adminUserFields = 'name email role access agent.online agent.areas agent.vehicle agent.capacity managedHubs setupPending createdAt'
const eventView = ({ status, at, actorRole, leg }) => ({ status, at, actorRole, leg })
const esc = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export async function paged(model, filter, query, projection) {
    const { limit, offset } = pagination(query)
    const [items, total] = await Promise.all([
        model.find(filter).select(projection || '').sort(recent).skip(offset).limit(limit).maxTimeMS(4000).lean(),
        model.countDocuments(filter).maxTimeMS(4000)
    ])
    return { items, total, limit, offset }
}
export function search(query, keys) {
    const term = text(query.q ?? '', 'search', { max: 100, optional: true })
    return term ? { $or: keys.map((key) => ({ [key]: new RegExp(esc(term), 'i') })) } : {}
}

function userView(user) {
    const { _id, name, email, role, access, agent, managedHubs, setupPending, createdAt } = user
    return { _id, name, email, role, access: access || 'active', agent, managedHubs, setupPending, createdAt }
}

export async function listAccounts(query) {
    const { role, access } = query
    const filter = { ...search(query, ['email', 'name']) }
    if (role === 'user') {
        filter.$and = [{ $or: [{ role: 'user' }, { roleAssignedByServer: { $ne: true } }] }]
    } else {
        filter.role = oneOf(role, staffRoles, 'account role')
        filter.roleAssignedByServer = true
    }
    if (access) {
        oneOf(access, statuses, 'account status')
        filter.access = access === 'active' ? { $nin: ['inactive', 'suspended'] } : access
    }
    const page = await paged(User, filter, query, adminUserFields)
    if (role === 'user') {
        return { ...page, items: page.items.map(({ _id, name, email, access, createdAt }) =>
            ({ _id, name, email, access, createdAt, role: 'user' })) }
    }
    if (role !== 'delivery agent') return page
    const counts = await workload(page.items.map((item) => stringId(item._id)))
    const settings = await Settings.findById('network').lean()
    page.items = page.items.map((item) => ({ ...item, workload: counts.get(stringId(item._id)) || 0,
        capacity: item.agent?.capacity ?? settings.riderCapacity }))
    return page
}

async function agentProfile(body, session) {
    const areas = array(body.areas, objectId, 50)
    const vehicle = oneOf(body.vehicle, ['bike', 'car', 'van', 'truck'], 'vehicle')
    const capacity = body.capacity == null ? undefined : number(body.capacity, 1, 10, 'rider capacity')
    if (!areas.length) throw new HttpError(400, 'Select at least one service area')
    await activeCoverage(areas, session)
    return { areas, vehicle, capacity }
}

async function hubProfile(body, session) {
    const hubs = array(body.managedHubs, objectId, 50)
    if (!hubs.length || await Hub.countDocuments({ _id: { $in: hubs }, active: true }).session(session) !== hubs.length) {
        throw new HttpError(400, 'Select one or more active hubs')
    }
    return hubs
}

export async function createStaff(principal, input) {
    const body = fields(input, ['role', 'email', 'name', 'vehicle', 'areas', 'capacity', 'managedHubs'])
    const role = oneOf(body.role, staffRoles, 'staff role')
    const email = emailAddress(body.email)
    const name = text(body.name, 'name', { max: 120 })
    if (config.recoveryMode === 'disabled') throw new HttpError(503, 'Configure account email delivery to provision staff')
    const token = randomBytes(32).toString('base64url')
    const recoveryTokenHash = hash(token)
    const user = await operation(principal, async (session) => {
        if (await User.exists({ email }).collation({ locale: 'en', strength: 2 }).session(session)) throw conflict('Email already registered')
        const profile = role === 'delivery agent'
            ? { agent: { ...await agentProfile(body, session), online: false, idleSince: new Date() } }
            : { managedHubs: await hubProfile(body, session) }
        const [created] = await User.create([{ email, name, role, roleAssignedByServer: true, setupPending: true, ...profile,
            recoveryTokenHash, recoveryExpiresAt: new Date(Date.now() + 15 * 60_000) }], { session })
        await record(session, principal, 'staff.created', created._id, { role })
        return created
    })
    try {
        await sendRecoveryMail(user.email, token)
        return { user: userView(user), invitationSent: true }
    } catch {
        await User.updateOne({ _id: user._id, recoveryTokenHash }, { $unset: { recoveryTokenHash: '', recoveryExpiresAt: '' } })
        return { user: userView(user), invitationSent: false }
    }
}

export async function reinviteStaff(principal, id) {
    if (config.recoveryMode === 'disabled') throw new HttpError(503, 'Configure account email delivery to send invitations')
    const token = randomBytes(32).toString('base64url')
    const recoveryTokenHash = hash(token)
    const target = await operation(principal, async (session) => {
        const user = await User.findById(id).select('+password +roleAssignedByServer').session(session)
        if (!user?.roleAssignedByServer || !staffRoles.includes(user.role)) throw missing()
        if (user.password || user.access !== 'active') throw conflict('Only active staff awaiting initial setup can be invited')
        await User.updateOne({ _id: id }, { $set: {
            recoveryTokenHash, recoveryExpiresAt: new Date(Date.now() + 15 * 60_000)
        } }, { session })
        await record(session, principal, 'staff.invited', id)
        return user
    })
    try {
        await sendRecoveryMail(target.email, token)
        return { invitationSent: true }
    } catch {
        await User.updateOne({ _id: id, recoveryTokenHash }, { $unset: { recoveryTokenHash: '', recoveryExpiresAt: '' } })
        return { invitationSent: false }
    }
}

export async function editAccount(principal, id, input) {
    const body = fields(input, ['access', 'areas', 'vehicle', 'capacity', 'managedHubs'])
    if (!Object.keys(body).length) throw new HttpError(400, 'Provide account changes')
    const result = await operation(principal, async (session) => {
        const user = await User.findById(id).select('+roleAssignedByServer').session(session)
        if (!user || (user.roleAssignedByServer && user.role === 'admin')) throw missing()
        const access = body.access === undefined ? user.access : oneOf(body.access, statuses, 'account status')
        const rider = user.roleAssignedByServer && user.role === 'delivery agent'
        const manager = user.roleAssignedByServer && user.role === 'hub manager'
        const changingAgent = ['areas', 'vehicle', 'capacity'].some((key) => Object.hasOwn(body, key))
        if ((!rider && changingAgent) || (!manager && body.managedHubs !== undefined)) throw new HttpError(400, 'Invalid role-specific settings')
        if (rider && (access !== 'active' || changingAgent) && await Order.exists({ agentId: id, status: activeOrder }).session(session)) {
            throw conflict('Release or finish the rider’s active assignments first')
        }
        if (rider && changingAgent) {
            const patch = await agentProfile({
                areas: Object.hasOwn(body, 'areas') ? body.areas : user.agent.areas,
                vehicle: Object.hasOwn(body, 'vehicle') ? body.vehicle : user.agent.vehicle,
                capacity: Object.hasOwn(body, 'capacity') ? body.capacity : user.agent.capacity
            }, session)
            for (const key of ['areas', 'vehicle', 'capacity']) {
                if (Object.hasOwn(body, key)) user.set('agent.' + key, patch[key])
            }
        }
        if (manager && body.managedHubs !== undefined) user.managedHubs = await hubProfile(body, session)
        if (manager) {
            const retained = access === 'active' ? user.managedHubs : []
            const old = (await User.findById(id).select('managedHubs').session(session)).managedHubs
            for (const hub of old.filter((value) => !retained.includes(value))) {
                if (await Order.exists({ status: activeOrder, $or: [
                    { 'logistics.originHub': hub }, { 'logistics.destinationHub': hub }
                ] }).session(session) && !await User.exists({
                    _id: { $ne: id }, managedHubs: hub, role: 'hub manager', roleAssignedByServer: true, access: 'active'
                }).session(session)) throw conflict('Assign another active manager before removing access to a hub with active shipments')
            }
        }
        const accessChanged = user.access !== access
        if (accessChanged) {
            user.access = access
            await User.updateOne({ _id: id }, { $inc: { sessionVersion: 1 },
                $unset: { recoveryTokenHash: '', recoveryExpiresAt: '' } }, { session })
            await Session.deleteMany({ user: id }, { session })
            if (rider && access !== 'active') user.agent.online = false
        }
        await user.save({ session })
        await record(session, principal, accessChanged ? 'account.access_changed' : 'account.configuration_changed', id, {
            access, ...(Object.hasOwn(body, 'areas') ? { areas: [...user.agent.areas] } : {})
        })
        return userView(user)
    })
    wakeDispatch()
    return result
}

const models = { hubs: Hub, areas: Area, lanes: Lane }
const configs = {
    hubs: ['name', 'address', 'city', 'state', 'pincode', 'point', 'active'],
    areas: ['name', 'city', 'state', 'pins', 'hub', 'active', 'direct'],
    lanes: ['origin', 'destination', 'active']
}
const references = {
    hubs: ['logistics.originHub', 'logistics.destinationHub'],
    areas: ['logistics.originArea', 'logistics.destinationArea'],
    lanes: ['logistics.lane', 'logistics.legs.lane']
}

export async function editNetwork(principal, resource, id, input) {
    const model = models[resource]
    const body = fields(input, configs[resource])
    return operation(principal, async (session) => {
        const existing = id ? await model.findById(id).session(session).lean() : null
        if (id && !existing) throw missing()
        const item = { ...existing, ...body }
        const active = booleanValue(item.active, 'active setting')
        const patch = { active }
        if (resource === 'lanes') {
            patch.origin = objectId(stringId(item.origin))
            patch.destination = objectId(stringId(item.destination))
            if (patch.origin === patch.destination || (active && await Hub.countDocuments({
                _id: { $in: [patch.origin, patch.destination] }, active: true
            }).session(session) !== 2)) throw new HttpError(400, 'Select different active hubs')
        } else {
            patch.name = text(item.name, 'name', { max: 120 })
            patch.city = text(item.city, 'city', { max: 120 })
            patch.state = normalizeState(text(item.state, 'state', { max: 120 }))
            if (resource === 'hubs') {
                patch.address = text(item.address, 'hub address', { max: 500 })
                patch.pincode = postalCode(item.pincode)
                if (!validPoint(item.point)) throw new HttpError(400, 'Enter valid longitude and latitude')
                patch.point = item.point
            } else {
                patch.hub = item.hub == null ? null : objectId(stringId(item.hub))
                patch.pins = array(item.pins, postalCode, 100)
                patch.direct = booleanValue(item.direct, 'direct eligibility')
                if (!patch.pins.length || (patch.hub && active && !await Hub.exists({ _id: patch.hub, active: true }).session(session))) {
                    throw new HttpError(400, 'Enter PIN codes and select an active hub if needed')
                }
            }
        }
        const activeShipments = id && await Order.exists({
            status: activeOrder, $or: references[resource].map((field) => ({ [field]: id }))
        }).session(session)
        const topologyChanged = id && Object.keys(patch).some((key) => key !== 'name' &&
            JSON.stringify(patch[key]) !== JSON.stringify(existing[key]))
        if (activeShipments && topologyChanged) throw conflict('This configuration serves active shipments')
        if (resource === 'hubs' && id && !active && (await Area.exists({ hub: id, active: true }).session(session) ||
            await Lane.exists({ active: true, $or: [{ origin: id }, { destination: id }] }).session(session))) {
            throw conflict('Deactivate dependent service areas and lanes first')
        }
        const [result] = id
            ? [await model.findByIdAndUpdate(id, { $set: patch }, { session, returnDocument: 'after', runValidators: true })]
            : await model.create([patch], { session })
        await Settings.updateOne({ _id: 'network' }, { $inc: { networkVersion: 1 } }, { session })
        await record(session, principal, id ? `${resource}.updated` : `${resource}.created`, result._id, { active })
        return result
    })
}

export async function editSettings(principal, input) {
    const body = fields(input, ['directEnabled', 'directKm', 'directKg', 'directCm', 'cutoffHour', 'riderCapacity'])
    return operation(principal, async (session, settings) => {
        const data = { ...settingsView(settings), ...body }
        booleanValue(data.directEnabled, 'direct setting')
        number(data.directKm, 1, 100, 'direct distance')
        number(data.directKg, 1, 30, 'direct weight limit')
        number(data.directCm, 1, 200, 'direct dimension limit')
        number(data.cutoffHour, 0, 24, 'cutoff hour')
        number(data.riderCapacity, 1, 10, 'rider capacity')
        if (data.riderCapacity < settings.riderCapacity) {
            const riders = await User.find({ role: 'delivery agent', 'agent.capacity': null }).select('_id').session(session)
            const counts = await workload(riders.map(({ _id }) => stringId(_id)), session)
            if ([...counts.values()].some((count) => count > data.riderCapacity)) throw conflict('Active assignments exceed the requested capacity')
        }
        await Settings.updateOne({ _id: 'network' }, { $set: data, $inc: { networkVersion: 1 } }, { session })
        await record(session, principal, 'settings.updated', 'network')
        return data
    }).then((result) => { wakeDispatch(); return result })
}

export const opsShipmentView = (order) => {
    const { logistics, payment } = order
    return { orderID: order.orderID, reference: reference(order), status: order.status, stage: recordedStage(order), createdAt: order.createdAt,
        type: logistics?.type, assignmentState: logistics?.assignmentState, custody: logistics?.custody,
        leg: logistics?.legs[logistics.activeLeg]?.kind, origin: logistics?.originName, destination: logistics?.destinationName,
        activeAgent: order.agentId, assignments: logistics?.assignments || [],
        events: (order.events || []).map((event) => ({ ...eventView(event), hubName: hubNameForEvent(logistics, event.hub) })), fulfillment: fulfillmentView(order, true), documents: documentTypes(order),
        payment: payment ? { status: payment.status, amountMinor: payment.amountMinor, collectedAt: payment.collectedAt, payer: payment.payer || 'receiver', collectionPoint: payment.collectionPoint || 'delivery' } : null }
}
const orderProjection = 'orderID trackingReference status createdAt agentId events payment fulfillment pickup.city delivery.city logistics.type logistics.assignmentState logistics.custody logistics.activeLeg logistics.coordinationVersion logistics.legs.milestone parcel.parcelType parcel.weight parcel.fragile logistics.legs.kind logistics.legs.state logistics.legs.fromHub logistics.legs.toHub logistics.assignments logistics.originName logistics.destinationName logistics.originHub logistics.destinationHub'
export async function listShipments(query, cash = false) {
    const filter = { status: { $nin: ['draft', 'created'] }, ...search(query, ['orderID', 'trackingReference']) }
    if (query.hub) {
        const hub = objectId(query.hub, 'hub ID')
        filter.$and = [{ $or: [{ 'logistics.originHub': hub }, { 'logistics.destinationHub': hub }] }]
    }
    if (query.custody) filter['logistics.custody'] = oneOf(query.custody, ['sender', 'agent', 'hub', 'recipient'], 'custody')
    if (query.type) filter['logistics.type'] = oneOf(query.type, ['direct', 'hub'], 'shipment type')
    if (query.status) filter.status = oneOf(query.status, shipmentStates.filter((value) => value !== 'draft'), 'shipment stage')
    if (query.work === 'failed') filter['fulfillment.failures.0'] = { $exists: true }
    if (query.work === 'returns') filter.status = { $in: ['return_requested', 'return_in_progress', 'return_in_transit', 'returning_to_sender', 'returned'] }
    if (query.work) oneOf(query.work, ['failed', 'returns'], 'work queue')
    if (query.payer) {
        const payer = oneOf(query.payer, ['sender', 'receiver'], 'cash payer')
        filter['payment.payer'] = payer === 'sender' ? payer : { $in: ['receiver', null] }
    }
    if (query.collectionPoint) {
        const stage = oneOf(query.collectionPoint, ['pickup', 'delivery'], 'collection stage')
        filter['payment.collectionPoint'] = stage === 'pickup' ? stage : { $in: ['delivery', null] }
    }
    if (query.assignmentState) filter['logistics.assignmentState'] = oneOf(query.assignmentState, ['pending', 'assigned', 'finished', 'cancelled'], 'assignment state')
    if (cash) filter['payment.status'] = 'collected'
    const page = await paged(Order, filter, query, orderProjection)
    if (!cash) return { ...page, items: page.items.map(opsShipmentView) }
    const owners = page.items.map((order) => order.payment?.collectedBy).filter((id) => typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id))
    const amount = { $ifNull: ['$payment.collectedAmountMinor', '$payment.amountMinor'] }
    const isSender = { $eq: ['$payment.payer', 'sender'] }
    const [actors, totals] = await Promise.all([
        User.find({ _id: { $in: owners } }).select('name').lean(),
        Order.aggregate([{ $match: filter }, { $group: { _id: null, count: { $sum: 1 },
            totalMinor: { $sum: amount }, senderMinor: { $sum: { $cond: [isSender, amount, 0] } },
            receiverMinor: { $sum: { $cond: [isSender, 0, amount] } }
        } }]).option({ maxTimeMS: 4000 })
    ])
    const names = new Map(actors.map((actor) => [String(actor._id), actor.name]))
    const { count = 0, totalMinor = 0, senderMinor = 0, receiverMinor = 0 } = totals[0] || {}
    return { ...page, summary: { count, totalMinor, senderMinor, receiverMinor },
        items: page.items.map((order) => ({ ...opsShipmentView(order),
            collectedMinor: order.payment.collectedAmountMinor ?? order.payment.amountMinor,
            collector: names.get(order.payment.collectedBy) })) }
}

export async function assignedHubs(principal) {
    const manager = await User.findById(principal.userid).select('managedHubs').lean()
    return Hub.find({ _id: { $in: manager?.managedHubs || [] } }).select('name city active').sort('name').lean()
}

export async function listHubShipments(principal, hub, query) {
    if (!(await assignedHubs(principal)).some((item) => stringId(item._id) === hub)) throw missing()
    const base = { $or: [{ 'logistics.originHub': hub }, { 'logistics.destinationHub': hub }] }
    const legField = (field) => ({ $getField: { field,
        input: { $arrayElemAt: ['$logistics.legs', '$logistics.activeLeg'] } } })
    const matchingLeg = (hubField, milestone) => ({ $expr: { $and: [
        { $eq: [legField(hubField), hub] }, { $eq: [legField('milestone'), milestone] }
    ] } })
    const legacy = { 'logistics.coordinationVersion': { $exists: false } }
    const tabs = {
        incoming: { $or: [
            { 'logistics.originHub': hub, status: 'confirmed' },
            { 'logistics.destinationHub': hub, status: { $in: ['confirmed', 'picked', 'at_origin', 'dispatched'] } }
        ] },
        receive: { 'logistics.custody': 'agent', $or: [
            matchingLeg('toHub', 'hub_receipt_requested'),
            { ...legacy, $expr: { $eq: [legField('toHub'), hub] },
                status: { $in: ['picked', 'intercity', 'return_in_progress', 'return_in_transit'] } }
        ] },
        inventory: { 'logistics.custody': 'hub', $or: [
            { 'logistics.originHub': hub, status: 'at_origin' },
            { 'logistics.destinationHub': hub, status: 'at_destination' }
        ] },
        dispatched: { 'events': { $elemMatch: { hub, status: { $in: ['dispatched', 'last_mile_handover', 'return_dispatched'] } } } },
        returns: { status: { $in: ['return_requested', 'return_in_progress', 'return_in_transit', 'returning_to_sender', 'returned'] } },
        history: {}
    }
    tabs.dispatch = { 'logistics.custody': 'hub', 'logistics.assignmentState': 'assigned', $or: [
        matchingLeg('fromHub', 'hub_dispatch_ready'), { ...legacy, $expr: { $eq: [legField('fromHub'), hub] } }
    ] }
    tabs.return_inventory = {
        status: 'return_in_progress', 'logistics.custody': 'hub',
        $expr: { $eq: [{ $getField: { field: 'fromHub',
            input: { $arrayElemAt: ['$logistics.legs', '$logistics.activeLeg'] } } }, hub] }
    }
    const tab = oneOf(query.tab || 'incoming', Object.keys(tabs), 'workspace filter')
    const page = await paged(Order, { $and: [base, tabs[tab], search(query, ['orderID', 'trackingReference'])] }, query, orderProjection)
    const counts = await Promise.all(Object.values(tabs).map((filter) => Order.countDocuments({ $and: [base, filter] })))
    const riderIds = page.items.filter((order) => assignmentHub(order) === hub || hubAction(order, hub) === 'dispatch')
        .map((order) => order.agentId).filter(Boolean)
    const riders = await User.find({ _id: { $in: riderIds } }).select('name').lean()
    const names = new Map(riders.map((rider) => [String(rider._id), rider.name || 'Delivery rider']))
    return { ...page, summary: Object.fromEntries(Object.keys(tabs).map((key, index) => [key, counts[index]])),
        items: page.items.map((order) => {
            const result = opsShipmentView(order)
            const leg = order.logistics.legs[order.logistics.activeLeg]
            return { orderID: result.orderID, labelAvailable: result.documents.includes('label') && [leg?.fromHub, leg?.toHub].includes(hub),
                canAssign: assignmentHub(order) === hub, assignedRider: names.get(order.agentId),
                direction: returnLeg(leg) ? 'Return' : 'Forward', payment: result.payment,
                reference: result.reference, type: result.type, status: result.status, stage: result.stage, origin: result.origin,
                destination: result.destination, leg: result.leg, custody: result.custody, handover: hubHandoverView(order, hub),
                events: result.events }
        }) }
}

export async function metrics() {
    const [orders, agents, customers, hubs, settings, recentActivity, assignmentCounts, cash] = await Promise.all([
        Order.aggregate([{ $match: { status: { $nin: ['draft', 'created'] } } },
            { $group: { _id: { type: '$logistics.type', status: '$status', assignment: '$logistics.assignmentState' }, count: { $sum: 1 } } }]),
        User.find({ role: 'delivery agent', roleAssignedByServer: true, access: 'active', 'agent.online': true }).select('agent.capacity').lean(),
        User.countDocuments({ $or: [{ role: 'user' }, { roleAssignedByServer: { $ne: true } }] }),
        Hub.countDocuments({ active: true }),
        Settings.findById('network').lean(),
        Audit.find().sort(recent).limit(8).lean(),
        Order.aggregate([{ $unwind: '$logistics.assignments' }, { $group: { _id: '$logistics.assignments.mode', count: { $sum: 1 } } }]),
        Order.aggregate([{ $match: { 'payment.status': 'collected' } },
            { $group: { _id: null, amount: { $sum: '$payment.amountMinor' }, count: { $sum: 1 } } }])
    ])
    const counts = await workload(agents.map(({ _id }) => stringId(_id)))
    const available = agents.filter(({ _id, agent }) => (counts.get(stringId(_id)) || 0) < (agent?.capacity ?? settings.riderCapacity)).length
    const total = (predicate) => orders.reduce((sum, entry) => sum + (predicate(entry._id) ? entry.count : 0), 0)
    return { submitted: total(() => true), direct: total((id) => id.type === 'direct'), hub: total((id) => id.type === 'hub'),
        pending: total((id) => id.assignment === 'pending'), active: total((id) => !['delivered', 'returned', 'cancelled'].includes(id.status)),
        deliveryReview: total((id) => id.status === 'delivery_failed'),
        returns: total((id) => id.status.startsWith('return') && id.status !== 'returned'),
        returned: total((id) => id.status === 'returned'),
        delivered: total((id) => id.status === 'delivered'), cancelled: total((id) => id.status === 'cancelled'),
        automatic: assignmentCounts.find(({ _id }) => _id === 'automatic')?.count || 0,
        manual: assignmentCounts.find(({ _id }) => _id === 'manual')?.count || 0,
        available, busy: agents.length - available, hubs, customers, cashMinor: cash[0]?.amount || 0, cashCount: cash[0]?.count || 0, recentActivity }
}

export function listNetwork(resource, query) {
    const filter = search(query, ['name', 'city', 'state', 'pins'])
    if (resource === 'lanes' && query.q) {
        const id = objectId(query.q, 'hub ID for lane search')
        filter.$or = [{ origin: id }, { destination: id }]
    }
    if (query.active) filter.active = oneOf(query.active, ['true', 'false'], 'active setting') === 'true'
    return paged(models[resource], filter, query)
}
