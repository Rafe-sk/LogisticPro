import mongoose from 'mongoose'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { after, before, test } from 'node:test'

const uri = process.env.TEST_HYBRID_MONGODB_URI
const port = process.env.TEST_HYBRID_API_PORT || '18712'
const origin = 'http://127.0.0.1:' + port
const cwd = new URL('..', import.meta.url)
const password = randomUUID()
const suite = randomBytes(6).toString('hex')
const adminEmail = `admin-${suite}@example.test`
const env = {
    ...process.env, NODE_ENV: 'test', APP_ORIGIN: origin, HOST: '127.0.0.1', PORT: port, MONGODB_URI: uri,
    JWT_SECRET: randomBytes(40).toString('hex'), JWT_ISSUER: 'phase7-test', JWT_AUDIENCE: 'phase7-test',
    MAPS_PROVIDER: 'demo', RECOVERY_MODE: 'mailbox'
}
let server
let admin
let customer
let rider
let originManager
let destinationManager
let pune
let mumbai
let areas
let stopError

async function request(path, cookie, body, expected = 200) {
    const headers = {}
    if (cookie) headers.Cookie = cookie
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    const response = await fetch(origin + path, {
        method: body === undefined ? 'GET' : 'POST', headers, signal: AbortSignal.timeout(15_000),
        body: body === undefined ? undefined : JSON.stringify(body)
    })
    const data = await response.json()
    if (expected !== null) assert.equal(response.status, expected, `${path}: ${JSON.stringify(data.code ? { ...data, code: '[redacted]' } : data)}`)
    return { data, status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0] }
}
const post = async (path, account, body, expected) => (await request(path, account?.cookie, body, expected)).data
const get = async (path, account, expected) => (await request(path, account?.cookie, undefined, expected)).data
const ops = '/ops/admin/'
const signIn = (email) => request('/user/login', null, { email, password })
const detail = (orderID) => post('/order/details', customer, { orderID })
const assign = (orderID, agentId, expected) => post(ops + 'assign', admin, { orderID, agentId }, expected)
const riderOrder = async (orderID, account = rider) =>
    (await get('/agent/shipments', account)).find((item) => item.orderID === orderID)
async function step(orderID, status, account = rider, cash = false, expected = 200, otp) {
    const key = (await riderOrder(orderID, account))?.transitionKey
    return post('/agent/transition', account, { orderID, status, key,
        ...(cash ? { codCollected: true } : {}), ...(otp !== undefined ? { otp } : {}) }, expected)
}
async function pickup(orderID, cash = false) {
    await step(orderID, 'pickup_travelling')
    await step(orderID, 'pickup_arrived')
    await step(orderID, 'picked', rider, cash)
}
async function deliveryArrival(orderID) {
    await step(orderID, 'out_for_delivery')
    await step(orderID, 'delivery_arrived')
}
async function receiptRequest(orderID, start) {
    if (start) await step(orderID, start)
    await step(orderID, 'hub_arrived')
    await step(orderID, 'hub_receipt_requested')
}
const hubAssign = (hub, orderID, leg, manager, expected = 200) => post(
    `/ops/hub/${hub._id}/shipments/${orderID}/assign`, manager, { agentId: riderId(), leg }, expected)
const handoverPath = (hub) => `/ops/hub/${hub._id}/handover`
const preview = (hub, reference, manager, expected = 200) => get(handoverPath(hub) + '?reference=' + reference, manager, expected)
async function hand(hub, reference, action, manager, expected = 200) {
    const key = expected === 200 ? (await preview(hub, reference, manager)).key : undefined
    return post(handoverPath(hub), manager, { reference, action, key }, expected)
}


async function waitFor(check) {
    for (let attempt = 0; attempt < 50; attempt++) {
        const value = await check()
        if (value) return value
        await delay(160)
    }
    assert.fail('Timed out waiting for dispatch state')
}

async function cli(args, stdin) {
    const child = spawn(process.execPath, ['scripts/operations.js', ...args], { cwd, env, stdio: ['pipe', 'ignore', 'inherit'] })
    child.stdin.end(stdin)
    const [code] = await once(child, 'exit')
    assert.equal(code, 0, 'Phase 7 operator command failed')
}

async function start() {
    server = spawn(process.execPath, ['index.js'], { cwd, env, stdio: ['ignore', 'ignore', 'inherit'] })
    await waitFor(async () => {
        if (server.exitCode !== null) assert.fail('Phase 7 server exited during startup')
        try { return (await get('/healthz')).isolatedTest === true } catch { return false }
    })
}
async function stop() {
    if (!server || server.exitCode !== null) return
    const exiting = once(server, 'exit')
    server.kill('SIGTERM')
    const result = await exiting
    if (result[0] !== 0) stopError = result
}

async function invite(role, profile) {
    const email = `${randomUUID()}@example.test`
    const created = await post(ops + 'accounts', admin, { role, name: role, email, ...profile }, 201)
    assert.equal(created.invitationSent, true)
    assert.ok(!JSON.stringify(created).match(/recovery|password|token/i))
    const mailbox = join(env.RECOVERY_MAILBOX_DIR, createHash('sha256').update(email).digest('hex') + '.json')
    const message = JSON.parse(await readFile(mailbox, 'utf8'))
    const token = new URLSearchParams(new URL(message.url).hash.slice(1)).get('token')
    await post('/user/resetPassword', null, { token, newPassword: password })
    return signIn(email)
}

async function draft(target = 'Pune', pickupStop = {}, deliveryStop = {}, parcel = {}) {
    const order = await post('/order/createOrder', customer, {}, 201)
    const { orderID } = order
    const pickup = { address: 'Synthetic pickup', contact: '9000000000', city: 'Pune', state: 'Maharashtra', pincode: '411001' }
    const delivery = { ...pickup, address: 'Synthetic delivery', city: target,
        pincode: target === 'Mumbai' ? '400001' : target === 'Pune' ? '411002' : '999999' }
    await post('/address/createPickupAddress', customer, { orderID, ...pickup, ...pickupStop }, 201)
    await post('/address/createDeliveryAddress', customer, { orderID, ...delivery, ...deliveryStop }, 201)
    await post('/parcel/createParcel', customer, { orderID, parcelType: 'document', weight: 1, length: 20, breadth: 12, height: 2, ...parcel }, 201)
    return orderID
}

const issue = (orderID, account = customer, expected) => post('/order/handover-code', account, { orderID }, expected)

async function confirm(orderID, payer = 'receiver') {
    const quote = await post('/order/quote', customer, { orderID, payer })
    const result = await post('/payment/createPayment', customer, { orderID, revision: quote.revision, paymentMethod: 'COD', planReference: quote.planReference, payer }, 201)
    assert.equal(result.order.payment.amountMinor, quote.amountMinor)
    return result.order
}

before(async () => {
    if (!uri) return
    assert.match(uri, /^mongodb:\/\/(localhost|127\.0\.0\.1):\d+\/logisticpro_test_[a-z0-9_]+$/)
    env.RECOVERY_MAILBOX_DIR = await mkdtemp(join(tmpdir(), 'lp7-test-mail-'))
    await cli(['seed-demo'])
    await cli(['provision-admin', adminEmail], password)
    await start()
    admin = await signIn(adminEmail)
    customer = await request('/user/register', null, { email: `customer-${suite}@example.test`, password }, 201)
    const hubs = (await get(ops + 'hubs', admin)).items
    pune = hubs.find((hub) => hub.city === 'Pune')
    mumbai = hubs.find((hub) => hub.city === 'Mumbai')
    areas = (await get(ops + 'areas', admin)).items.filter((area) => ['Pune', 'Mumbai'].includes(area.city)).map((area) => area._id)
    await post(ops + 'settings', admin, { cutoffHour: 24, riderCapacity: 1 })
    rider = await invite('delivery agent', { areas, vehicle: 'van' })
    originManager = await invite('hub manager', { managedHubs: [pune._id] })
    destinationManager = await invite('hub manager', { managedHubs: [mumbai._id] })
})

after(async () => {
    await stop()
    assert.equal(stopError, undefined, 'Backend drained cleanly')
})
const hybridTest = (name, fn) => test(name, { skip: !uri && 'Set TEST_HYBRID_MONGODB_URI to a disposable loopback replica-set database' }, fn)
const riderId = () => rider.data.user.userid
const graph = (account, query) => post('/graphql', account, { query })
const orders = () => get('/agent/shipments', rider)
const assigned = (orderID) => waitFor(async () => (await detail(orderID)).logistics.assignmentState === 'assigned')

hybridTest('protected APIs enforce role, ownership, and hub scope', async () => {
    await get(ops + 'dashboard', null, 401)
    await get(ops + 'audit', customer, 403)
    await get('/ops/hub', rider, 403)
    assert.equal((await graph(customer, '{ operationsSummary { submitted } }')).errors[0].extensions.code, 'FORBIDDEN')
    assert.equal((await graph(customer, '{ assignedShipments { orderID } }')).errors[0].extensions.code, 'FORBIDDEN')
    assert.deepEqual((await graph(originManager, '{ managedHubs { name } }')).data.managedHubs, [{ name: pune.name }])
    await get(`/ops/hub/${mumbai._id}/shipments`, originManager, 404)
    await post('/user/register', null, { email: 'blocked@example.test', password, role: 'admin' }, 400)
    const outside = await draft('Unsupported')
    await post('/order/quote', customer, { orderID: outside }, 422)
    await post('/order/cancelOrder', customer, { orderID: outside })
})

hybridTest('pending direct booking survives restart and completes when a rider goes online', async () => {
    const draftID = await draft()
    const quoted = await post('/order/quote', customer, { orderID: draftID })
    await post('/payment/createPayment', customer, {
        orderID: draftID, revision: quoted.revision, paymentMethod: 'COD', planReference: 'out-of-date'
    }, 409)
    const booked = await confirm(draftID)
    const { orderID } = booked
    assert.equal(booked.logistics.type, 'direct')
    assert.equal(booked.logistics.assignmentState, 'pending')
    assert.equal((await get(ops + 'dashboard', admin)).pending, 1)
    await stop()
    await start()
    assert.equal((await detail(orderID)).logistics.assignmentState, 'pending')
    await post('/agent/availability', rider, { online: true })
    await assigned(orderID)
    assert.equal((await orders()).find((order) => order.orderID === orderID)?.assignmentMode, 'automatic')
    await step(orderID, 'delivered', rider, true, 409)
    await step(orderID, 'picked', rider, false, 409)
    await step(orderID, 'pickup_arrived', rider, false, 409)
    await Promise.all([step(orderID, 'pickup_travelling'), step(orderID, 'pickup_travelling')])
    const enRoute = await detail(orderID)
    assert.equal(enRoute.stage, 'pickup_travelling')
    assert.equal(enRoute.logistics.custody, 'sender')
    assert.equal(enRoute.events.filter((event) => event.status === 'pickup_travelling').length, 1)
    await step(orderID, 'pickup_arrived')
    assert.equal((await detail(orderID)).logistics.custody, 'sender')
    await step(orderID, 'picked')
    await step(orderID, 'out_for_delivery')
    await issue(orderID, customer, 409)
    await fail(orderID, 1, 409)
    await step(orderID, 'delivery_arrived')
    await step(orderID, 'delivered', rider, false, 400)
    const { code } = await issue(orderID)
    await step(orderID, 'delivered', rider, true, 200, code)
    await step(orderID, 'delivered', rider, true, 404, code)
    assert.equal((await detail(orderID)).payment.status, 'collected')
    assert.equal((await get('/agent/availability', rider)).count, 0)
    assert.equal((await get(ops + 'cash', admin)).total, 1)
    const tracking = await post('/order/getByOrderID', null, { orderID: booked.trackingReference })
    assert.ok(!JSON.stringify(tracking).match(/9000000000|actorId|route|address/))
})

hybridTest('notification inbox is private, persistent, paginated and idempotent', async () => {
    await get('/notifications', null, 401)
    const inbox = await get('/notifications?limit=2', customer)
    assert.equal(inbox.items.length, 2)
    assert.equal(inbox.more, true)
    const all = await get('/notifications', customer)
    const types = all.items.map((item) => item.type)
    for (const type of ['confirmed', 'assigned', 'pickup_travelling', 'pickup_arrived', 'picked',
        'out_for_delivery', 'delivery_arrived', 'delivered', 'cash_collected']) {
        assert.equal(types.filter((value) => value === type).length, 1, type)
    }
    assert.equal(inbox.unread, all.items.length)
    assert.equal((await get('/notifications?limit=2&offset=2', customer)).items.length, 2)
    const fixture = all.items.find((item) => item.type === 'pickup_travelling')
    assert.equal(Object.hasOwn(fixture, 'recipient'), false)
    assert.equal(Object.hasOwn(fixture, 'eventId'), false)
    await post('/notifications/' + fixture._id + '/read', rider, {}, 404)
    const first = await post('/notifications/' + fixture._id + '/read', customer, {})
    const second = await post('/notifications/' + fixture._id + '/read', customer, {})
    assert.equal(first.unread, inbox.unread - 1)
    assert.equal(second.unread, first.unread)
    const signedIn = await signIn(customer.data.user.email)
    const persisted = await get('/notifications', signedIn)
    assert.ok(persisted.items.find((item) => item._id === fixture._id).readAt)
    assert.equal((await post('/notifications/read-all', signedIn, {})).unread, 0)
    assert.equal((await get('/notifications/unread', signedIn)).unread, 0)
    assert.ok((await get('/notifications', rider)).items.some(({ type }) => type === 'assigned'))
})

hybridTest('clearing an inbox is durable, private and bounded by the confirmed snapshot', async () => {
    await post('/notifications/clear-all', null, {}, 401)
    await post('/notifications/clear-all', customer, { clearBefore: 'invalid' }, 400)
    await post('/notifications/clear-all', customer, { clearBefore: new Date(Date.now() + 60_000).toISOString() }, 400)
    const beforeClear = await get('/notifications?limit=1', customer)
    const riderBefore = await get('/notifications', rider)
    const older = beforeClear.items[0]
    const oldOrder = await detail(older.orderID)
    const olderAudit = await get(ops + 'audit?q=' + older.orderID, admin)
    const newDraft = await draft()
    const later = await confirm(newDraft)
    await assigned(newDraft)
    await post('/notifications/clear-all', customer, { clearBefore: beforeClear.clearBefore,
        recipient: rider.data.user.userid }, 400)
    const cleared = await Promise.all([
        post('/notifications/clear-all', customer, { clearBefore: beforeClear.clearBefore }),
        post('/notifications/clear-all', customer, { clearBefore: beforeClear.clearBefore })
    ])
    for (const state of cleared) {
        assert.equal(state.unread, 2)
        assert.equal(state.items.length, 2)
        assert.ok(state.items.every((item) => item.orderID === later.orderID))
    }
    await post('/notifications/' + older._id + '/read', customer, {}, 404)
    const riderAfter = await get('/notifications', rider)
    assert.ok(riderBefore.items.every((item) => riderAfter.items.some((after) => after._id === item._id)))
    assert.deepEqual((await detail(older.orderID)).events, oldOrder.events)
    assert.deepEqual((await get(ops + 'audit?q=' + older.orderID, admin)).items, olderAudit.items)
    const relogged = await signIn(customer.data.user.email)
    const current = await get('/notifications', relogged)
    assert.equal(current.unread, 2)
    assert.equal((await post('/notifications/clear-all', relogged, { clearBefore: current.clearBefore })).unread, 0)
    assert.equal((await get('/notifications/unread', relogged)).unread, 0)
    assert.deepEqual((await get('/notifications', relogged)).items, [])
    await post('/order/cancelOrder', customer, { orderID: later.orderID })
})

hybridTest('an existing in-progress shipment retains its recorded steps and code workflow', async () => {
    const { orderID } = await confirm(await draft(), 'receiver')
    await assigned(orderID)
    const connection = await mongoose.createConnection(uri, { directConnection: true }).asPromise()
    try {
        // Represent a pre-Phase-10 booking without rewriting any recorded stage.
        await connection.collection('orders').updateOne({ orderID }, { $unset: { 'logistics.coordinationVersion': '' } })
    } finally { await connection.close() }
    await step(orderID, 'picked')
    await step(orderID, 'intransit')
    await step(orderID, 'out_for_delivery')
    await step(orderID, 'delivered', rider, true, 200, (await issue(orderID)).code)
    const result = await detail(orderID)
    assert.equal(result.status, 'delivered')
    assert.equal(result.events.some((event) => event.status === 'pickup_arrived'), false)
    const notifications = (await get('/notifications', customer)).items.filter((item) => item.orderID === orderID)
    assert.ok(notifications.every(({ type }) => ['confirmed', 'assigned'].includes(type)))
})

hybridTest('simultaneous confirmations and manual dispatch share rider capacity', async () => {
    // A second customer owns an independent draft, preserving one open draft per account.
    const first = customer
    const second = await request('/user/register', null, { email: `second-${suite}@example.test`, password }, 201)
    const firstID = await draft()
    customer = second
    const secondID = await draft()
    const q2 = await post('/order/quote', second, { orderID: secondID })
    customer = first
    const q1 = await post('/order/quote', first, { orderID: firstID })
    await Promise.all([
        post('/payment/createPayment', first, { orderID: firstID, revision: q1.revision, planReference: q1.planReference, paymentMethod: 'COD' }, 201),
        post('/payment/createPayment', second, { orderID: secondID, revision: q2.revision, planReference: q2.planReference, paymentMethod: 'COD' }, 201)
    ])
    const retry = await post('/payment/createPayment', first, { orderID: firstID, revision: q1.revision, planReference: q1.planReference, paymentMethod: 'COD' })
    assert.equal(retry.order.orderID, firstID)
    const results = await Promise.allSettled([assign(secondID, riderId()), assign(secondID, riderId())])
    const active = await waitFor(async () => (await orders()).find((row) => row.active))
    assert.equal((await get('/agent/availability', rider)).count, 1)
    assert.ok(results.every(({ status, reason }) => status === 'fulfilled' || /capacity/.test(reason.message)))
    const activeOwner = active.orderID === firstID ? first : second
    const waitingOwner = active.orderID === firstID ? second : first
    const waiting = active.orderID === firstID ? secondID : firstID
    assert.match((await assign(waiting, riderId(), 409)).message, /at capacity/i)
    await post('/order/cancelOrder', activeOwner, { orderID: active.orderID })
    await waitFor(async () => (await post('/order/details', waitingOwner, { orderID: waiting })).logistics.assignmentState === 'assigned')
    const list = await get(ops + 'shipments?q=' + waiting, admin)
    assert.equal(list.items[0].assignments.length, 1)
    await post('/order/cancelOrder', waitingOwner, { orderID: waiting })
})

hybridTest('hub handovers enforce assignment, custody, lane and manager scope', async () => {
    const booked = await confirm(await draft('Mumbai'))
    const { orderID, trackingReference } = booked
    assert.equal(booked.logistics.type, 'hub')
    assert.equal(booked.logistics.legs.length, 3)
    assert.equal((await detail(orderID)).logistics.assignmentState, 'pending')
    await hand(pune, trackingReference, 'receive', originManager, 409)
    await hubAssign(pune, orderID, 'pickup', destinationManager, 404)
    await hubAssign(mumbai, orderID, 'pickup', destinationManager, 404)
    await hubAssign(pune, orderID, 'pickup', customer, 403)
    await hubAssign(pune, orderID, 'intercity', originManager, 409)
    const options = await get(`/ops/hub/${pune._id}/shipments/${orderID}/riders?leg=pickup`, originManager)
    assert.deepEqual(options.map(({ id }) => id), [riderId()])
    await post('/agent/availability', rider, { online: false })
    assert.match((await hubAssign(pune, orderID, 'pickup', originManager, 409)).message, /offline/)
    await post('/agent/availability', rider, { online: true })
    await Promise.all([hubAssign(pune, orderID, 'pickup', originManager), hubAssign(pune, orderID, 'pickup', originManager)])
    const competing = await confirm(await draft('Mumbai'))
    assert.match((await hubAssign(pune, competing.orderID, 'pickup', originManager, 409)).message, /capacity/)
    await post('/order/cancelOrder', customer, { orderID: competing.orderID })
    const publicOrder = await post('/order/getByOrderID', null, { orderID: trackingReference })
    assert.deepEqual(Object.keys(publicOrder).sort(), ['assignmentState', 'createdAt', 'events', 'orderID', 'shipmentType', 'status'])
    assert.ok(publicOrder.events.every((event) => Object.keys(event).every((key) => ['status', 'at', 'leg'].includes(key))))
    const assignedOrder = (await get(ops + 'shipments?q=' + orderID, admin)).items[0]
    assert.equal(assignedOrder.assignments.length, 1)
    await pickup(orderID)
    await hand(pune, trackingReference, 'receive', destinationManager, 404)
    await hand(pune, trackingReference, 'receive', originManager, 409)
    await step(orderID, 'hub_receipt_requested', rider, false, 409)
    await step(orderID, 'origin_travelling')
    await step(orderID, 'hub_arrived')
    await preview(pune, trackingReference, originManager, 404)
    const pickupKey = (await riderOrder(orderID)).transitionKey
    await Promise.all([step(orderID, 'hub_receipt_requested'), step(orderID, 'hub_receipt_requested')])
    assert.equal((await detail(orderID)).logistics.custody, 'agent')
    const receipt = await preview(pune, trackingReference, originManager)
    assert.equal(receipt.parcel.type, 'document')
    assert.equal((await get(`/ops/hub/${pune._id}/shipments?tab=receive&q=${trackingReference}`, originManager)).total, 1)
    const duplicate = { reference: trackingReference, action: 'receive', key: receipt.key }
    const responses = await Promise.all([request(handoverPath(pune), originManager.cookie, duplicate, null),
        request(handoverPath(pune), originManager.cookie, duplicate, null)])
    assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 409])
    const pendingInbox = (await get('/notifications', originManager)).items.filter((item) =>
        item.orderID === orderID && item.type === 'hub_receipt_requested')
    assert.equal(pendingInbox.length, 1)
    assert.equal(pendingInbox[0].hub, pune._id)
    assert.ok(!(await get('/notifications', destinationManager)).items.some((item) => item.orderID === orderID))
    assert.equal((await detail(orderID)).logistics.custody, 'hub')
    await hand(pune, trackingReference, 'dispatch', originManager, 409)
    await post(ops + 'hubs/' + pune._id, admin, { active: false }, 409)
    await hubAssign(pune, orderID, 'intercity', originManager)
    await hand(pune, trackingReference, 'dispatch', originManager, 409)
    await post('/agent/transition', rider, { orderID, status: 'hub_dispatch_ready', key: pickupKey }, 409)
    await step(orderID, 'hub_dispatch_ready')
    assert.equal((await detail(orderID)).logistics.custody, 'hub')
    await hand(pune, trackingReference, 'dispatch', originManager)
    await hubAssign(pune, orderID, 'intercity', originManager, 404)
    await step(orderID, 'intercity')
    await receiptRequest(orderID)
    await hand(mumbai, trackingReference, 'receive', destinationManager)
    await hubAssign(mumbai, orderID, 'last_mile', destinationManager)
    await step(orderID, 'out_for_delivery', rider, false, 409)
    await step(orderID, 'hub_dispatch_ready')
    await hand(mumbai, trackingReference, 'dispatch', destinationManager)
    await deliveryArrival(orderID)
    await step(orderID, 'delivered', rider, true, 200, (await issue(orderID)).code)
    const state = await detail(orderID)
    assert.equal(state.status, 'delivered')
    assert.equal(state.logistics.custody, 'recipient')
    assert.equal(state.logistics.legs.filter(({ state }) => state === 'complete').length, 3)
    assert.equal((await get(ops + `shipments?hub=${mumbai._id}&custody=recipient&q=${orderID}`, admin)).total, 1)
    const hubResult = await get(`/ops/hub/${mumbai._id}/shipments?tab=history&q=${trackingReference}`, destinationManager)
    assert.equal(hubResult.items[0].status, 'delivered')
    const logs = (await get(ops + 'audit?q=' + orderID, admin)).items.filter(({ action }) => action === 'assignment.created')
    assert.equal(logs.length, 3)
    assert.ok(logs.every(({ role, metadata }) => role === 'hub manager' && metadata.assignment && metadata.reference === trackingReference))
    assert.ok(logs.some(({ actor, metadata }) => actor === originManager.data.user.userid && metadata.hub === pune._id && metadata.leg === 'pickup'))
    await get(`/ops/hub/${pune._id}/labels/${orderID}`, destinationManager, 404)
    assert.equal((await get(ops + 'audit?q=' + orderID, admin)).items.filter(({ action }) => action === 'hub.receive').length, 2)
})

hybridTest('service-area-only edits persist, wake pending dispatch and preserve existing assignments', async () => {
    const network = (await get(ops + 'areas', admin)).items
    const previousMumbai = network.find((area) => area.city === 'Mumbai')
    // The demo provider recognizes this PIN. Split it into a distinct service area,
    // just as a live deployment can have several Mumbai service areas.
    await post(ops + 'areas/' + previousMumbai._id, admin, { pins: previousMumbai.pins.filter((pin) => pin !== '400050') })
    const newArea = await post(ops + 'areas', admin, { name: 'Mumbai Added Service Area', city: 'Mumbai',
        state: 'Maharashtra', pins: ['400050'], active: true, direct: true }, 201)
    const changes = ops + 'accounts/' + riderId()
    const reload = async () => (await get(ops + 'accounts?role=delivery+agent', admin)).items
        .find((account) => account._id === riderId()).agent
    const added = [...areas, newArea._id]
    const stop = { city: 'Mumbai', pincode: '400050' }
    const { orderID } = await confirm(await draft('Mumbai', stop, stop))
    assert.equal((await detail(orderID)).logistics.assignmentState, 'pending')
    await post('/agent/availability', rider, { online: false })
    assert.match((await assign(orderID, riderId(), 409)).message, /offline/i)
    await post('/agent/availability', rider, { online: true })
    assert.match((await assign(orderID, riderId(), 409)).message, /Mumbai Added Service Area/)
    await post(changes, admin, { areas: null }, 400)
    await post(changes, admin, { areas: [] }, 400)
    assert.deepEqual((await post(changes, admin, { areas: added })).agent.areas, added)
    const profile = await reload()
    assert.deepEqual(profile.areas, added)
    assert.equal(profile.online, true)
    assert.equal(profile.vehicle, 'van')
    await assigned(orderID)
    const attempts = await Promise.all([assign(orderID, riderId()), assign(orderID, riderId())])
    assert.ok(attempts.every((shipment) => shipment.assignments.length === 1 && shipment.assignments[0].mode === 'automatic'))
    await post(changes, admin, { areas }, 409)
    await post('/order/cancelOrder', customer, { orderID })
    assert.deepEqual((await post(changes, admin, { areas })).agent.areas, areas)
    assert.deepEqual((await reload()).areas, areas)
    const audit = (await get(ops + 'audit?q=' + riderId(), admin)).items.filter(({ action }) =>
        action === 'account.configuration_changed')
    assert.deepEqual(audit[0].metadata.areas, areas)
    assert.deepEqual(audit[1].metadata.areas, added)
})

hybridTest('pricing, documents and sender cash remain bound to the confirmed snapshot', async () => {
    const orderID = await draft('Pune', {}, {}, { length: 43, breadth: 20, height: 10, weight: 1.1 })
    const price = await post('/order/quote', customer, { orderID, payer: 'sender' })
    assert.equal(price.volumetricKg, 1.72)
    assert.equal(price.chargeableKg, 1.72)
    assert.equal(price.billableKg, 2)
    const rules = await get(ops + 'pricing', admin)
    await post(ops + 'pricing', admin, { version: rules.version, direct: { cashMinor: -1 } }, 400)
    await post(ops + 'pricing', admin, { version: rules.version, direct: { cashMinor: 2520 } })
    await post('/payment/createPayment', customer, { orderID, payer: 'sender', planReference: price.planReference,
        revision: price.revision, paymentMethod: 'COD' }, 409)
    await post('/payment/createPayment', customer, { orderID, amountMinor: 1, revision: price.revision, paymentMethod: 'COD' }, 400)
    await post('/parcel/createParcel', customer, { orderID, weight: 1, parcelType: 'document' }, 400)
    await post('/parcel/createParcel', customer, { orderID, weight: 1, parcelType: 'document', length: 0, breadth: 1, height: 1 }, 400)
    const booking = await confirm(orderID, 'sender')
    assert.equal(booking.price.amountMinor, price.amountMinor + 20)
    await assigned(orderID)
    await step(orderID, 'pickup_travelling')
    await step(orderID, 'pickup_arrived')
    await step(orderID, 'picked', rider, false, 400)
    await step(orderID, 'picked', rider, true)
    await step(orderID, 'picked', rider, true)
    assert.equal((await detail(orderID)).payment.collectedAmountMinor, booking.price.amountMinor)
    const ledger = await get(ops + 'cash?limit=1', admin)
    assert.ok(ledger.summary.count > ledger.items.length)
    assert.equal(ledger.summary.totalMinor, ledger.summary.senderMinor + ledger.summary.receiverMinor)
    const senderLedger = await get(ops + 'cash?limit=1&payer=sender&collectionPoint=pickup', admin)
    assert.deepEqual(senderLedger.summary, { count: 1, totalMinor: booking.price.amountMinor,
        senderMinor: booking.price.amountMinor, receiverMinor: 0 })
    assert.equal(senderLedger.items[0].collectedMinor, booking.price.amountMinor)
    assert.equal(senderLedger.items[0].collector, 'delivery agent')
    const download = async (type, account, expected = 200) => {
        const response = await fetch(origin + '/order/documents/' + orderID + '/' + type, { headers: { Cookie: account.cookie } })
        assert.equal(response.status, expected)
        if (expected === 200) {
            assert.match(response.headers.get('Content-Type'), /application\/pdf/)
            const contents = Buffer.from(await response.arrayBuffer())
            assert.equal(contents.subarray(0, 4).toString(), '%PDF')
        }
    }
    await download('label', customer)
    await download('booking', customer)
    await download('cash', customer)
    await download('delivery', customer, 404)
    await download('label', rider, 404)
    const other = await request('/user/register', null, { email: `unrelated-${suite}@example.test`, password }, 201)
    await download('booking', other, 404)
    await stopAndDeliver(orderID, false)
    await download('delivery', customer)
})

async function stopAndDeliver(orderID, collect) {
    await deliveryArrival(orderID)
    await issue(orderID, admin, 403)
    const { code } = await issue(orderID)
    await issue(orderID, customer, 429)
    const wrong = code === '123456' ? '654321' : '123456'
    await step(orderID, 'delivered', rider, collect, 400, wrong)
    await step(orderID, 'delivered', rider, collect, 200, code)
    assert.equal((await detail(orderID)).status, 'delivered')
}

const review = (orderID, action, expected = 200) => post(ops + 'review-delivery', admin, { orderID, action }, expected)
const fail = (orderID, attempt, expected = 200) => post('/agent/delivery-failure', rider,
    { orderID, attempt, atStop: true, reason: 'recipient_unavailable', notes: 'Synthetic fixture note' }, expected)

hybridTest('failed delivery retains capacity, supports one authorized retry and returns with separate proof', async () => {
    // The real per-IP budget persists in MongoDB. Put the two lifecycle groups in separate rate windows.
    await delay(60_000 - Date.now() % 60_000)
    const { orderID, trackingReference } = await confirm(await draft())
    await assigned(orderID)
    await pickup(orderID)
    await deliveryArrival(orderID)
    const original = await issue(orderID)
    await fail(orderID, 1)
    await fail(orderID, 1, 409)
    await step(orderID, 'out_for_delivery', rider, false, 409)
    assert.equal((await get('/agent/availability', rider)).count, 1)
    await post(ops + 'review-delivery', rider, { orderID, action: 'reattempt' }, 403)
    await review(orderID, 'reattempt')
    await deliveryArrival(orderID)
    await step(orderID, 'delivered', rider, true, 409, original.code)
    await fail(orderID, 2)
    await review(orderID, 'reattempt', 409)
    await review(orderID, 'return')
    const newRider = await invite('delivery agent', { areas, vehicle: 'van' })
    await post('/agent/availability', newRider, { online: true })
    const requested = await post(ops + 'return-transfer', admin, { orderID, agentId: newRider.data.user.userid })
    const id = requested.fulfillment.transfer.id
    await post('/agent/return-transfer', newRider, { orderID, id, action: 'receive' }, 409)
    await step(orderID, 'returning_to_sender', rider, false, 409)
    await post('/agent/return-transfer', rider, { orderID, id, action: 'release' })
    assert.equal((await get('/agent/availability', rider)).count, 1)
    await post('/agent/return-transfer', newRider, { orderID, id, action: 'receive' })
    assert.equal((await get('/agent/availability', rider)).count, 0)
    assert.equal((await get('/agent/availability', newRider)).count, 1)
    await step(orderID, 'returning_to_sender', newRider)
    await issue(orderID, customer, 409)
    await step(orderID, 'sender_arrived', newRider)
    const sender = await issue(orderID)
    assert.equal(sender.purpose, 'return')
    await step(orderID, 'returned', newRider, false, 200, sender.code)
    await post('/agent/availability', newRider, { online: false })
    const order = await detail(orderID)
    assert.equal(order.status, 'returned')
    assert.equal(order.logistics.custody, 'sender')
    assert.equal(order.payment.status, 'pending')
    assert.ok(order.documents.includes('return') && !order.documents.includes('delivery') && !order.documents.includes('cash'))
    assert.equal((await get('/agent/availability', rider)).count, 0)
    const tracking = await post('/order/getByOrderID', null, { orderID: trackingReference })
    assert.ok(!JSON.stringify(tracking).includes('Synthetic fixture note'))
})

hybridTest('expired and replaced codes and bounded guesses gate an approved second attempt', async () => {
    const { orderID } = await confirm(await draft())
    await assigned(orderID)
    await pickup(orderID)
    await deliveryArrival(orderID)
    await fail(orderID, 1)
    await review(orderID, 'reattempt')
    await deliveryArrival(orderID)
    const guest = await request('/user/register', null, { email: `guest-${suite}@example.test`, password }, 201)
    await issue(orderID, guest, 404)
    const original = await issue(orderID)
    const connection = await mongoose.createConnection(uri, { directConnection: true }).asPromise()
    try {
        const age = (expired = false) => connection.collection('orders').updateOne({ orderID }, { $set: {
            'handoverCode.issuedAt': Date.now() - 60_000,
            ...(expired ? { 'handoverCode.expiresAt': Date.now() - 1 } : {})
        } })
        await age(true)
        await step(orderID, 'delivered', rider, true, 409, original.code)
        let replacement = await issue(orderID)
        if (replacement.code === original.code) {
            await age()
            replacement = await issue(orderID)
            assert.ok(replacement.code !== original.code)
        }
        await step(orderID, 'delivered', rider, true, 400, original.code)
        const wrong = replacement.code === '123123' ? '432432' : '123123'
        for (let count = 0; count < 4; count++) await step(orderID, 'delivered', rider, true, 400, wrong)
        await step(orderID, 'delivered', rider, true, 429, replacement.code)
        await age()
        await step(orderID, 'delivered', rider, true, 200, (await issue(orderID)).code)
        const result = await detail(orderID)
        assert.equal(result.status, 'delivered')
        assert.equal(result.fulfillment.attempt, 2)
        assert.equal(result.fulfillment.failures.length, 1)
        assert.ok(result.fulfillment.deliveryProofAt)
        assert.equal(Object.hasOwn(result, 'handoverCode'), false)
    } finally { await connection.close() }
})

hybridTest('hub return blocks without a reverse lane and completes through both hubs with sender cash intact', async () => {
    const reverse = (await get(ops + 'lanes?q=' + mumbai._id, admin)).items.find((item) => item.origin === mumbai._id && item.destination === pune._id)
    await post(ops + 'lanes/' + reverse._id, admin, { active: false })
    const { orderID, trackingReference } = await confirm(await draft('Mumbai'), 'sender')
    await assign(orderID, riderId())
    await pickup(orderID, true)
    await receiptRequest(orderID, 'origin_travelling')
    await hand(pune, trackingReference, 'receive', originManager)
    await assign(orderID, riderId())
    await step(orderID, 'hub_dispatch_ready')
    await hand(pune, trackingReference, 'dispatch', originManager)
    await step(orderID, 'intercity')
    await receiptRequest(orderID)
    await hand(mumbai, trackingReference, 'receive', destinationManager)
    await assign(orderID, riderId())
    await step(orderID, 'hub_dispatch_ready')
    await hand(mumbai, trackingReference, 'dispatch', destinationManager)
    await deliveryArrival(orderID)
    await fail(orderID, 1)
    const blocked = await review(orderID, 'return')
    assert.match(blocked.fulfillment.returnException, /reverse lane/)
    assert.equal(blocked.custody, 'agent')
    await post(ops + 'lanes/' + reverse._id, admin, { active: true })
    await review(orderID, 'return')
    await hand(mumbai, trackingReference, 'receive', destinationManager, 409)
    await receiptRequest(orderID, 'return_hub_travelling')
    await hand(mumbai, trackingReference, 'receive', destinationManager)
    const reverseInventory = '/shipments?tab=return_inventory'
    assert.equal((await get('/ops/hub/' + mumbai._id + reverseInventory, destinationManager)).total, 1)
    assert.equal((await get('/ops/hub/' + pune._id + reverseInventory, originManager)).total, 0)
    await hubAssign(pune, orderID, 'return_intercity', originManager, 404)
    await hubAssign(mumbai, orderID, 'return_intercity', destinationManager)
    await step(orderID, 'hub_dispatch_ready')
    await hand(mumbai, trackingReference, 'dispatch', destinationManager)
    await hand(pune, trackingReference, 'receive', originManager, 409)
    await step(orderID, 'return_in_transit')
    await receiptRequest(orderID)
    await hand(pune, trackingReference, 'receive', originManager)
    await hubAssign(pune, orderID, 'return_last_mile', originManager)
    await step(orderID, 'hub_dispatch_ready')
    await hand(pune, trackingReference, 'dispatch', originManager)
    await step(orderID, 'returning_to_sender')
    await step(orderID, 'sender_arrived')
    await step(orderID, 'returned', rider, false, 200, (await issue(orderID)).code)
    assert.equal((await detail(orderID)).payment.status, 'collected')
})

hybridTest('suspending staff invalidates existing sessions and prevents login and dispatch', async () => {
    await post(ops + 'accounts/' + riderId(), admin, { access: 'suspended' })
    await get('/agent/shipments', rider, 401)
    await request('/graphql', rider.cookie, { query: '{ assignedShipments { orderID } }' }, 401)
    await request('/user/login', null, { email: rider.data.user.email, password }, 401)
    const booked = await confirm(await draft())
    assert.match((await assign(booked.orderID, riderId(), 409)).message, /inactive or suspended/i)
    await post('/order/cancelOrder', customer, { orderID: booked.orderID })
})

hybridTest('Geoapify selection binds the full address to a verified POI and avoids a second lookup', async () => {
    const source = `
        import assert from 'node:assert/strict'
        import { connectDB, closeDB } from './dbConnection.js'
        import { maps, verifySelection } from './services/maps.js'
        await connectDB()
        try {
            const point = [72.85, 19.06]
            const poi = {
                place_id: 'provider-poi-fixture', formatted: 'Jio World Drive, Bandra Kurla Complex Road, Mumbai - 400051, MH, India',
                name: 'Jio World Drive', address_line1: 'Jio World Drive', country_code: 'in',
                city: 'Mumbai', state: 'Maharashtra', postcode: '400051', result_type: 'amenity',
                lon: point[0], lat: point[1], rank: { confidence: 0.1111111, match_type: 'inner_part' }
            }
            let calls = 0
            globalThis.fetch = async (url) => {
                calls++
                assert.equal(url.origin, 'https://api.geoapify.com')
                if (url.pathname.endsWith('/search')) return Response.json({ results: [
                    { ...poi, name: 'Jio World Centre', address_line1: 'Jio World Centre', postcode: '400017', rank: { confidence: .9 } }
                ] })
                assert.ok(url.pathname.endsWith('/autocomplete'))
                const text = url.searchParams.get('text')
                const cityOnly = { ...poi, result_type: 'city' }
                return Response.json({ results: text.startsWith('Unknown') ? [cityOnly, { ...poi, postcode: '400017' }] : [cityOnly, poi] })
            }
            const [suggestion, ...extra] = await maps.autocomplete('Jio World Drive Mumbai')
            assert.equal(extra.length, 0)
            assert.equal(suggestion.address, poi.formatted)
            assert.equal(suggestion.pincode, '400051')
            assert.equal(Object.hasOwn(suggestion, 'lon'), false)
            assert.deepEqual(verifySelection(suggestion), point)
            assert.deepEqual(await maps.geocode(suggestion), point)
            assert.equal(calls, 1)
            for (const patch of [
                { address: 'Different landmark' }, { pincode: '400055' },
                { city: 'Pune' }, { mapSelection: suggestion.mapSelection.replace(/^./, (c) => c === 'A' ? 'B' : 'A') }
            ]) await assert.rejects(maps.geocode({ ...suggestion, ...patch }), { status: 422 })
            assert.equal(calls, 1)
            const manual = { address: 'Jio World Drive, Bandra Kurla Complex', city: 'Mumbai', state: 'MH', pincode: '400051' }
            assert.deepEqual(await maps.geocode(manual), point)
            await assert.rejects(maps.geocode({ ...manual, address: 'Unknown landmark' }), { status: 422 })
        } finally { await closeDB() }
    `
    const child = spawn(process.execPath, ['--input-type=module', '-e', source], { cwd,
        env: { ...env, MAPS_PROVIDER: 'geoapify', GEOAPIFY_API_KEY: 'fixture-only' }, stdio: 'inherit' })
    assert.equal((await once(child, 'exit'))[0], 0)
})

hybridTest('Geoapify adapter rejects ambiguous, unavailable, timed-out and quota-limited results', async () => {
    const source = `
        import assert from 'node:assert/strict'
        import { connectDB, closeDB } from './dbConnection.js'
        import { maps } from './services/maps.js'
        await connectDB()
        try {
            let calls = 0
            globalThis.fetch = async (url, options) => {
                calls++
                assert.equal(url.origin, 'https://api.geoapify.com')
                assert.equal(url.searchParams.get('apiKey'), 'fixture-only')
                assert.ok(options.signal instanceof AbortSignal)
                if (url.pathname === '/v1/routing') {
                    const points = url.searchParams.get('waypoints').split('|').map((point) => point.split(',').map(Number).reverse())
                    if (points[0][0] === 73.5) return new Response(null, { status: 404 })
                    return Response.json({ features: [{ properties: { distance: 1400, time: 180 },
                        geometry: { type: 'MultiLineString', coordinates: [points] } }] })
                }
                const query = url.searchParams.get('text')
                if (query.includes('Offline')) throw new DOMException('Timed out', 'TimeoutError')
                if (query.includes('Quota')) return new Response(null, { status: 429 })
                const result = { country_code: 'in', city: 'Pune', state: 'Maharashtra', postcode: '411001',
                    result_type: 'building', rank: { confidence: .95 }, lon: 73.8, lat: 18.5 }
                return Response.json({ results: query.includes('Ambiguous') ? [result, { ...result, lon: 73.9 }] : [result] })
            }
            const address = { address: 'Fixture road', city: 'Pune', state: 'MH', pincode: '411001' }
            const endpoints = [[73.8, 18.5], [73.81, 18.51]]
            await Promise.all([maps.geocode(address), maps.geocode(address)]).then((points) =>
                assert.deepEqual(points, [endpoints[0], endpoints[0]]))
            assert.equal(calls, 1)
            assert.equal((await maps.route(endpoints)).distance, 1400)
            await assert.rejects(maps.geocode({ ...address, address: 'Ambiguous' }), { status: 422 })
            await assert.rejects(maps.route([[73.5, 18.5], endpoints[1]]), { status: 422 })
            await assert.rejects(maps.geocode({ ...address, address: 'Offline' }), { status: 503 })
            await assert.rejects(maps.geocode({ ...address, address: 'Quota' }), { status: 503 })
            const afterQuota = calls
            await assert.rejects(maps.geocode({ ...address, address: 'Next request' }), { status: 503 })
            assert.equal(calls, afterQuota)
        } finally { await closeDB() }
    `
    const child = spawn(process.execPath, ['--input-type=module', '-e', source], { cwd,
        env: { ...env, MAPS_PROVIDER: 'geoapify', GEOAPIFY_API_KEY: 'fixture-only' }, stdio: 'inherit' })
    assert.equal((await once(child, 'exit'))[0], 0)
})
