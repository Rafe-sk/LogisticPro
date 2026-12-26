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
    assert.equal(response.status, expected, `${path}: ${JSON.stringify(data)}`)
    return { data, cookie: response.headers.get('set-cookie')?.split(';')[0] }
}
const post = async (path, account, body, expected) => (await request(path, account?.cookie, body, expected)).data
const get = async (path, account, expected) => (await request(path, account?.cookie, undefined, expected)).data
const ops = '/ops/admin/'
const signIn = (email) => request('/user/login', null, { email, password })
const detail = (orderID) => post('/order/details', customer, { orderID })
const assign = (orderID, agentId, expected) => post(ops + 'assign', admin, { orderID, agentId }, expected)
const step = (orderID, status, account = rider, cash = false, expected = 200) =>
    post('/agent/transition', account, { orderID, status, ...(cash ? { codCollected: true } : {}) }, expected)
const hand = (hub, reference, action, manager, expected = 200) =>
    post(`/ops/hub/${hub._id}/handover`, manager, { reference, action }, expected)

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

async function draft(target = 'Pune', pickupStop = {}, deliveryStop = {}) {
    const order = await post('/order/createOrder', customer, {}, 201)
    const { orderID } = order
    const pickup = { address: 'Synthetic pickup', contact: '9000000000', city: 'Pune', state: 'Maharashtra', pincode: '411001' }
    const delivery = { ...pickup, address: 'Synthetic delivery', city: target,
        pincode: target === 'Mumbai' ? '400001' : target === 'Pune' ? '411002' : '999999' }
    await post('/address/createPickupAddress', customer, { orderID, ...pickup, ...pickupStop }, 201)
    await post('/address/createDeliveryAddress', customer, { orderID, ...delivery, ...deliveryStop }, 201)
    await post('/parcel/createParcel', customer, { orderID, parcelType: 'document', weight: 1 }, 201)
    return orderID
}

async function confirm(orderID) {
    const quote = await post('/order/quote', customer, { orderID })
    const result = await post('/payment/createPayment', customer, { orderID, revision: quote.revision, paymentMethod: 'COD' }, 201)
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
    await step(orderID, 'picked')
    await step(orderID, 'intransit')
    await step(orderID, 'out_for_delivery')
    await step(orderID, 'delivered', rider, false, 400)
    await step(orderID, 'delivered', rider, true)
    await step(orderID, 'delivered', rider, true)
    assert.equal((await detail(orderID)).payment.status, 'collected')
    assert.equal((await get('/agent/availability', rider)).count, 0)
    assert.equal((await get(ops + 'cash', admin)).total, 1)
    const tracking = await post('/order/getByOrderID', null, { orderID: booked.trackingReference })
    assert.ok(!JSON.stringify(tracking).match(/9000000000|actorId|route|address/))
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
        post('/payment/createPayment', first, { orderID: firstID, revision: q1.revision, paymentMethod: 'COD' }, 201),
        post('/payment/createPayment', second, { orderID: secondID, revision: q2.revision, paymentMethod: 'COD' }, 201)
    ])
    const retry = await post('/payment/createPayment', first, { orderID: firstID, revision: q1.revision, paymentMethod: 'COD' })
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
    await Promise.all([assign(orderID, riderId()), assign(orderID, riderId())])
    const assignedOrder = (await get(ops + 'shipments?q=' + orderID, admin)).items[0]
    assert.equal(assignedOrder.assignments.length, 1)
    await step(orderID, 'picked')
    await hand(pune, trackingReference, 'receive', destinationManager, 404)
    await hand(pune, trackingReference, 'receive', originManager)
    await hand(pune, trackingReference, 'receive', originManager, 409)
    await hand(pune, trackingReference, 'dispatch', originManager, 409)
    await post(ops + 'hubs/' + pune._id, admin, { active: false }, 409)
    await assign(orderID, riderId())
    await hand(pune, trackingReference, 'dispatch', originManager)
    await step(orderID, 'intercity')
    await hand(mumbai, trackingReference, 'receive', destinationManager)
    await assign(orderID, riderId())
    await step(orderID, 'out_for_delivery', rider, false, 409)
    await hand(mumbai, trackingReference, 'dispatch', destinationManager)
    await step(orderID, 'out_for_delivery')
    await step(orderID, 'delivered', rider, true)
    const state = await detail(orderID)
    assert.equal(state.status, 'delivered')
    assert.equal(state.logistics.custody, 'recipient')
    assert.equal(state.logistics.legs.filter(({ state }) => state === 'complete').length, 3)
    assert.equal((await get(ops + `shipments?hub=${mumbai._id}&custody=recipient&q=${orderID}`, admin)).total, 1)
    const hubResult = await get(`/ops/hub/${mumbai._id}/shipments?tab=history&q=${trackingReference}`, destinationManager)
    assert.equal(hubResult.items[0].status, 'delivered')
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
