import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { after, before, test } from 'node:test'
import { SignJWT, decodeJwt } from 'jose'
import mongoose from 'mongoose'

const mongoUri = process.env.TEST_MONGODB_URI
const mailbox = process.env.RECOVERY_MAILBOX_DIR
const port = Number(process.env.TEST_API_PORT || 8011)
const origin = `http://127.0.0.1:${port}`
const key = randomBytes(48).toString('hex')
const ingressKey = randomBytes(32).toString('hex')
const issuer = 'logisticpro-security-test'
const audience = 'logisticpro-test-web'
const password = randomUUID()
const email = () => `${randomUUID()}@example.test`
const addressData = { address: 'Test address', contact: '9000000000', city: 'Pune', pincode: '411001', state: 'MH' }
const parcelData = { parcelType: 'document', weight: 1 }
let server
let alice
let bob
let orderID
let addressId
let trackingReference

async function request(path, { method = 'GET', body, raw, cookie, requestOrigin, originHeader = ingressKey, extraHeaders = {} } = {}) {
    const headers = { ...(originHeader === null ? {} : { 'x-origin-secret': originHeader }), ...extraHeaders }
    if (body !== undefined || raw !== undefined) headers['Content-Type'] ??= 'application/json'
    if (cookie) headers.Cookie = cookie
    if (requestOrigin) headers.Origin = requestOrigin
    const response = await fetch(origin + path, {
        method, headers, redirect: 'error', signal: AbortSignal.timeout(15_000),
        body: raw ?? (body === undefined ? undefined : JSON.stringify(body))
    })
    const text = await response.text()
    return { status: response.status, data: text ? JSON.parse(text) : null, cookie: response.headers.get('set-cookie'), headers: response.headers }
}

const post = (path, body, cookie) => request(path, { method: 'POST', body, cookie })
const graphql = (query, variables, cookie) => post('/graphql', { query, variables }, cookie)

async function register() {
    const result = await post('/user/register', { email: email(), password })
    assert.equal(result.status, 201)
    assert.match(result.cookie, /HttpOnly/i)
    assert.match(result.cookie, /SameSite=Lax/i)
    assert.ok(!result.data.token && !result.data.user.password)
    return { ...result.data.user, cookie: result.cookie.split(';')[0] }
}

async function recoveryToken(targetEmail) {
    const filename = createHash('sha256').update(targetEmail).digest('hex') + '.json'
    for (let attempt = 0; attempt < 60; attempt++) {
        try {
            const message = JSON.parse(await readFile(join(mailbox, filename), 'utf8'))
            return new URLSearchParams(new URL(message.url).hash.slice(1)).get('token')
        } catch (error) {
            if (error.code !== 'ENOENT') throw error
            await delay(100)
        }
    }
    assert.fail('Test mailbox did not receive the reset email')
}

before(async () => {
    assert.match(mongoUri || '', /^mongodb:\/\/(localhost|127\.0\.0\.1):\d+\/logisticpro_test_[a-z0-9_]+$/)
    assert.ok(mailbox, 'Use an isolated RECOVERY_MAILBOX_DIR')
    server = spawn(process.execPath, ['index.js'], {
        cwd: new URL('..', import.meta.url),
        env: {
            ...process.env, NODE_ENV: 'test', MONGODB_URI: mongoUri, PORT: String(port), HOST: '127.0.0.1',
            JWT_SECRET: key, JWT_ISSUER: issuer, JWT_AUDIENCE: audience, LOGISTICPRO_ORIGIN_SECRET: ingressKey,
            APP_ORIGIN: origin, RECOVERY_MODE: 'mailbox', TRUST_PROXY: '', MAPS_PROVIDER: 'disabled'
        },
        stdio: ['ignore', 'ignore', 'inherit']
    })
    await mongoose.connect(mongoUri, { directConnection: true })
    let started = false
    for (let attempt = 0; attempt < 100; attempt++) {
        if (server.exitCode !== null) break
        try {
            const health = await request('/healthz', { originHeader: null })
            started = health.status === 200 && health.data?.ready === true && health.data?.isolatedTest === true
            if (started) break
        } catch {
            // Wait for the child process to bind its test port.
        }
        await delay(75)
    }
    assert.ok(started, 'Isolated backend did not start')
    alice = await register()
    bob = await register()
    const created = await post('/order/createOrder', {}, alice.cookie)
    assert.equal(created.status, 201)
    orderID = created.data.orderID
    assert.equal((await post('/address/createPickupAddress', {
        orderID, ...addressData
    }, alice.cookie)).status, 201)
    addressId = (await request(`/address/getPickupAddress?orderID=${orderID}`, { cookie: alice.cookie })).data._id
    assert.equal((await post('/parcel/createParcel', { orderID, ...parcelData }, alice.cookie)).status, 201)
    assert.equal((await post('/address/createDeliveryAddress', { orderID, ...addressData }, alice.cookie)).status, 201)
    const quote = (await post('/order/quote', { orderID }, alice.cookie)).data
    const confirmed = await post('/payment/createPayment', { orderID, paymentMethod: 'COD', revision: quote.revision }, alice.cookie)
    assert.equal(confirmed.status, 201)
    trackingReference = confirmed.data.order.trackingReference
})

after(async () => {
    if (server && server.exitCode === null) {
        const [code, signal] = await new Promise((resolve) => {
            server.once('exit', (...result) => resolve(result))
            server.kill('SIGTERM')
        })
        assert.deepEqual([code, signal], [0, null], 'Server should handle SIGTERM and drain')
    }
    await mongoose.disconnect()
})

test('ingress requires the proxy secret before normal parsing and route authorization', async () => {
    for (const originHeader of [null, 'wrong', randomBytes(32).toString('hex'), ingressKey + ',' + ingressKey]) {
        const rejected = await request('/user/login', {
            method: 'POST', raw: 'not JSON', requestOrigin: origin, originHeader
        })
        assert.equal(rejected.status, 403)
        assert.deepEqual(rejected.data, { message: 'Access denied' })
        assert.equal(rejected.headers.get('cache-control'), 'no-store')
    }
    assert.equal((await request('/graphql', { originHeader: null })).status, 403)
    assert.equal((await request('/user/session', { cookie: alice.cookie })).status, 200)
    assert.equal((await request('/user/session')).status, 401)
    assert.equal((await request('/user/login', {
        method: 'POST', raw: 'not JSON', requestOrigin: 'https://other.example.test'
    })).status, 403)
    assert.equal((await request('/user/login', { method: 'POST', raw: 'not JSON' })).status, 400)
    for (const originHeader of [null, 'wrong']) {
        assert.equal((await request('/healthz', { originHeader })).status, 200)
    }
})

test('private REST and GraphQL require a verified session', async () => {
    for (const path of ['/user/session', '/order/getOrder', '/address/getPickupAddress', '/parcel/getParcels', '/payment/getPayment']) {
        assert.equal((await request(path)).status, 401, path)
    }
    assert.equal((await graphql('{ getOrder(userid: "unused", orderID: "unused") { orderID } }')).status, 401)
    const crossOrigin = await request('/user/create', {
        method: 'POST', body: { name: 'Blocked' }, cookie: alice.cookie, requestOrigin: 'https://example.test'
    })
    assert.equal(crossOrigin.status, 403)
})

test('expired, malformed, wrong signature, issuer and audience sessions are rejected', async () => {
    const claims = decodeJwt(alice.cookie.split('=')[1])
    const now = Math.floor(Date.now() / 1000)
    const sign = (secret, values = {}) => new SignJWT({ ...claims, ...values })
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' }).sign(new TextEncoder().encode(secret))
    for (const token of [
        'invalid',
        await sign(randomUUID() + randomUUID()),
        await sign(key, { exp: now - 1, iat: now - 60 }),
        await sign(key, { iss: 'incorrect' }),
        await sign(key, { aud: 'incorrect' })
    ]) {
        assert.equal((await request('/user/session', { cookie: `lp_session=${token}` })).status, 401)
    }
})

test('customers can edit their profile but cannot alter role, identity or password', async () => {
    assert.equal((await post('/user/create', { name: 'Test Customer' }, alice.cookie)).status, 201)
    for (const input of [{ role: 'delivery agent' }, { userid: bob.userid }, { email: bob.email }, { password }]) {
        assert.equal((await post('/user/create', input, alice.cookie)).status, 400)
    }
    const session = (await request('/user/session', { cookie: alice.cookie })).data
    assert.equal(session.user.role, 'user')
    assert.equal(session.user.name, 'Test Customer')
    assert.ok(!session.user.password)
})

test('cross-account orders, addresses, parcels and payments are private', async () => {
    assert.equal((await post('/order/details', { orderID }, alice.cookie)).status, 200)
    const own = await graphql('query($id: String!, $order: String!) { getOrder(userid: $id, orderID: $order) { orderID } }', { id: alice.userid, order: orderID }, alice.cookie)
    assert.equal(own.status, 200)
    assert.equal(own.data.data?.getOrder?.orderID, orderID, JSON.stringify(own.data.errors || []))
    for (const [path, extra] of [
        ['/order/details', {}], ['/order/cancelOrder', {}],
        ['/address/createPickupAddress', addressData], ['/parcel/createParcel', parcelData],
        ['/payment/createPayment', { paymentMethod: 'COD', revision: 0 }]
    ]) assert.equal((await post(path, { orderID, ...extra }, bob.cookie)).status, 404, path)
    for (const path of ['/address/getPickupAddress', '/parcel/getParcels', '/payment/getPayment']) {
        assert.equal((await request(`${path}?orderID=${orderID}`, { cookie: bob.cookie })).status, 404)
    }
    for (const path of ['/address/updatePickupAddress', '/address/deletePickupAddress']) {
        assert.equal((await post(path, path.endsWith('updatePickupAddress') ? { addressId, city: 'Pune' } : { addressId }, bob.cookie)).status, 404)
    }
    const limited = await post('/order/getByOrderID', { orderID: trackingReference })
    assert.equal(limited.status, 200)
    assert.deepEqual(Object.keys(limited.data).sort(), ['createdAt', 'events', 'orderID', 'status'])
    for (const [field, attr] of [['getParcel', 'weight'], ['getPayment', 'price']]) {
        const denied = await graphql(`query($id: String!) { ${field}(orderID: $id) { ${attr} } }`, { id: orderID }, bob.cookie)
        assert.equal(denied.data.errors[0].extensions.code, 'NOT_FOUND')
    }
    const identity = await graphql('query($email: String!) { getUserByEmail(email: $email) { email } }', { email: alice.email }, bob.cookie)
    assert.equal(identity.data.errors[0].extensions.code, 'FORBIDDEN')
    const directory = await graphql('{ getUser { email } }', {}, alice.cookie)
    assert.equal(directory.data.errors[0].extensions.code, 'GRAPHQL_VALIDATION_FAILED')
    assert.equal((await post('/payment/createPayment', { orderID, paymentMethod: 'COD', paymentStatus: 'Paid' }, alice.cookie)).status, 400)
})

test('logout revokes the current session', async () => {
    const temporary = await register()
    assert.equal((await post('/user/logout', {}, temporary.cookie)).status, 204)
    assert.equal((await request('/user/session', { cookie: temporary.cookie })).status, 401)
})

test('recovery is mailbox-only, stores a hash, is expiring and one-time, and revokes old sessions', async () => {
    const missing = await post('/user/requestReset', { email: email() })
    const known = await post('/user/requestReset', { email: alice.email })
    assert.equal(known.status, 202)
    assert.deepEqual(missing.data, known.data)
    assert.deepEqual(Object.keys(known.data), ['message'])
    const first = await recoveryToken(alice.email)
    const users = mongoose.connection.collection('users')
    const hash = createHash('sha256').update(first).digest('hex')
    const record = await users.findOne({ email: alice.email })
    assert.equal(record.recoveryTokenHash, hash)
    assert.equal(record.resetToken, undefined)
    assert.ok(!JSON.stringify(record).includes(first))
    await users.updateOne({ email: alice.email }, { $set: { recoveryExpiresAt: new Date(0) } })
    assert.equal((await post('/user/resetPassword', { token: first, newPassword: randomUUID() })).status, 400)
    await users.updateOne({ email: alice.email }, { $set: { recoveryExpiresAt: new Date(Date.now() + 60_000) } })
    const nextPassword = randomUUID()
    const results = await Promise.all([1, 2].map(() => post('/user/resetPassword', { token: first, newPassword: nextPassword })))
    assert.deepEqual(results.map(({ status }) => status).sort(), [200, 400])
    assert.equal((await request('/user/session', { cookie: alice.cookie })).status, 401)
    assert.equal((await post('/user/login', { email: alice.email, password })).status, 401)
    const renewed = await post('/user/login', { email: alice.email, password: nextPassword })
    assert.equal(renewed.status, 200)
    alice.cookie = renewed.cookie.split(';')[0]
})

test('recovery requests are rate-limited', async () => {
    let refused
    for (let count = 0; count < 16 && !refused; count++) {
        const response = await post('/user/requestReset', { email: email() })
        if (response.status === 429) refused = response
        else assert.equal(response.status, 202)
    }
    assert.ok(refused?.headers.get('retry-after'))
})

test('security headers, preflight, CSRF and JSON transport are consistent', async () => {
    const forbidden = await request('/user/logout', {
        method: 'POST', cookie: bob.cookie, requestOrigin: origin, extraHeaders: { 'Sec-Fetch-Site': 'same-site' }
    })
    assert.equal(forbidden.status, 403)
    const form = await request('/user/logout', {
        method: 'POST', cookie: bob.cookie, raw: 'unused=1',
        extraHeaders: { 'Content-Type': 'application/x-www-form-urlencoded' }
    })
    assert.equal(form.status, 415)
    const session = await request('/user/session', { cookie: bob.cookie, requestOrigin: origin })
    assert.equal(session.status, 200)
    assert.equal(session.headers.get('access-control-allow-origin'), origin)
    assert.equal(session.headers.get('access-control-allow-credentials'), 'true')
    assert.equal(session.headers.get('cache-control'), 'no-store')
    assert.equal(session.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(session.headers.get('referrer-policy'), 'no-referrer')
    assert.match(session.headers.get('content-security-policy'), /frame-ancestors/)
    assert.equal(session.headers.get('x-powered-by'), null)
    const preflight = await request('/graphql', {
        method: 'OPTIONS', requestOrigin: origin, extraHeaders: {
            'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type'
        }
    })
    assert.equal(preflight.status, 204)
    assert.equal(preflight.headers.get('access-control-allow-headers'), 'Content-Type')
    const blocked = await request('/graphql', { method: 'OPTIONS', requestOrigin: 'https://other.example.test' })
    assert.equal(blocked.status, 403)
    assert.equal(blocked.headers.get('access-control-allow-origin'), null)

    const oversized = await post('/user/create', { name: 'a'.repeat(33000) }, bob.cookie)
    assert.equal(oversized.status, 413)
    const malformed = await request('/user/create', { method: 'POST', raw: '{"name":', cookie: bob.cookie })
    assert.deepEqual([malformed.status, malformed.data], [400, { message: 'Invalid JSON body' }])
    const compressed = await request('/user/create', {
        method: 'POST', raw: '{}', cookie: bob.cookie, extraHeaders: { 'Content-Encoding': 'gzip' }
    })
    assert.equal(compressed.status, 415)
    const missing = await request('/missing')
    assert.deepEqual([missing.status, missing.data], [404, { message: 'Resource not found' }])
})

test('GraphQL enforces transport, parsing, alias, field, depth and operation budgets', async () => {
    const ownOrder = 'getOrder(userid: $id, orderID: "unused") { orderID }'
    const list = 'getOrdersByUser(userid: $id) { orderId date status totalAmount }'
    const variables = { id: bob.userid }
    const rejected = [
        [`query One($id:String!) { ${ownOrder} } query Two($id:String!) { ${ownOrder} }`, variables],
        [`query D($id:String!) { ${Array.from({ length: 9 }, (_, i) => `a${i}: ${ownOrder}`).join(' ')} }`, variables],
        [`query D($id:String!) { ${Array.from({ length: 3 }, (_, i) => `a${i}: ${list}`).join(' ')} }`, variables],
        ['{ __schema { queryType { fields { type { ofType { ofType { name } } } } } } }', {}],
        [`{ ${'x '.repeat(1001)} }`, {}],
        ['{ ...A } fragment A on Query { ...B } fragment B on Query { ...A }', {}]
    ]
    for (const [query, values] of rejected) {
        const failure = await graphql(query, values, bob.cookie)
        assert.equal(failure.status, 400)
        assert.ok(failure.data.errors[0])
        assert.equal(failure.data.errors[0].extensions.stacktrace, undefined)
    }
    const expanded = await graphql(
        `query Page($id:String!) { a: ${ownOrder} ...Account } fragment Account on Query { ${ownOrder} }`,
        variables, bob.cookie
    )
    assert.equal(expanded.status, 200)
    assert.equal((await post('/graphql', [{ query: '{ __typename }' }], bob.cookie)).status, 400)
    assert.equal((await request('/graphql', { cookie: bob.cookie })).status, 405)
    assert.equal((await graphql('{ __typename }', [], bob.cookie)).status, 400)
})

test('write validation, state conflicts and collection bounds preserve supported requests', async () => {
    const second = (await post('/order/createOrder', {}, bob.cookie)).data.orderID
    for (const [path, input] of [
        ['/order/details', { orderID: 4 }],
        ['/address/createDeliveryAddress', { orderID: second, ...addressData, addressType: 'warehouse' }],
        ['/address/createPickupAddress', { orderID: second, ...addressData, contact: 'abc' }],
        ['/address/createPickupAddress', { orderID: second, ...addressData, pincode: '12' }],
        ['/address/updatePickupAddress', { addressId: 'bad-id', city: 'Pune' }],
        ['/parcel/createParcel', { orderID: second, ...parcelData, weight: 'Infinity' }],
        ['/parcel/createParcel', { orderID: second, parcelType: 'Box', weight: 5 }],
        ['/payment/createPayment', { orderID: second, paymentMethod: 1 }],
        ['/user/create', { phone: true }],
        ['/user/login', { email: 'bad-address', password }]
    ]) assert.equal((await post(path, input, bob.cookie)).status, 400, path)
    const saved = await post('/address/createDeliveryAddress', {
        orderID: second, ...addressData, pincode: '012345'
    }, bob.cookie)
    assert.equal(saved.status, 201)
    const delivery = await request(`/address/getDeliveryAddress?orderID=${second}`, { cookie: bob.cookie })
    assert.equal(delivery.data.pincode, '012345')
    const updated = await post('/address/updateDeliveryAddress', { addressId: delivery.data._id, contact: '+91 90000 00000' }, bob.cookie)
    assert.equal(updated.status, 200)
    assert.equal(updated.data.address.contact, '+91 90000 00000')
    assert.equal((await post('/order/cancelOrder', { orderID: second }, bob.cookie)).status, 200)
    assert.equal((await post('/order/cancelOrder', { orderID: second }, bob.cookie)).status, 200)
    const third = (await post('/order/createOrder', {}, bob.cookie)).data.orderID
    assert.equal((await post('/payment/createPayment', { orderID: third, paymentMethod: 'COD', revision: 0 }, bob.cookie)).status, 409)
    assert.equal((await request('/order/getOrder?limit=101', { cookie: bob.cookie })).status, 400)
    assert.equal((await request('/order/getOrder?limit=1&limit=2', { cookie: bob.cookie })).status, 400)
    const page = await request('/order/getOrder?limit=1&offset=1', { cookie: bob.cookie })
    assert.deepEqual(page.data.map((order) => order.orderID), [second])
    const orderList = 'query($id:String!, $limit:Int!) { getOrdersByUser(userid:$id,limit:$limit,offset:1){ orderId status } }'
    const graphqlPage = await graphql(orderList, { id: bob.userid, limit: 1 }, bob.cookie)
    assert.deepEqual(graphqlPage.data.data.getOrdersByUser, [{ orderId: second, status: 'cancelled' }])
    const invalid = await graphql(orderList, { id: bob.userid, limit: 101 }, bob.cookie)
    assert.equal(invalid.data.errors[0].extensions.code, 'BAD_USER_INPUT')
    const orders = await mongoose.connection.collection('orders').indexes()
    const payments = await mongoose.connection.collection('payments').indexes()
    assert.ok(orders.some(({ key }) => key.userid === 1 && key.createdAt === -1))
    assert.ok(payments.some(({ key }) => key.orderID === 1 && key.createdAt === -1))
})

test('legacy records remain privately readable without publishing or converting them', async () => {
    const legacyID = 'ORDlegacyfixture'
    const orders = mongoose.connection.collection('orders')
    await orders.insertOne({ orderID: legacyID, userid: bob.userid, status: 'created', createdAt: new Date() })
    await mongoose.connection.collection('pickupaddresses').insertOne({
        orderID: legacyID, ...addressData, pincode: Number(addressData.pincode)
    })
    const privateOrder = await post('/order/details', { orderID: legacyID }, bob.cookie)
    assert.equal(privateOrder.status, 200)
    assert.equal(privateOrder.data.legacy, true)
    assert.equal(privateOrder.data.pickup.pincode, addressData.pincode)
    assert.equal((await post('/order/details', { orderID: legacyID }, alice.cookie)).status, 404)
    assert.equal((await post('/order/getByOrderID', { orderID: legacyID })).status, 404)
    assert.equal((await post('/order/cancelOrder', { orderID: legacyID }, bob.cookie)).status, 409)
    assert.equal((await orders.findOne({ orderID: legacyID })).workflowVersion, undefined)
})

async function fillBudget(scope, key, count, minutes = 1) {
    const windowMs = minutes * 60_000
    const slot = Math.floor(Date.now() / windowMs)
    const counters = mongoose.connection.collection('requestlimits')
    for (const window of [slot, slot + 1]) {
        const id = createHash('sha256').update(JSON.stringify([scope, key, window])).digest('hex')
        await counters.updateOne({ _id: id }, { $set: { count, expiresAt: new Date((window + 1) * windowMs) } }, { upsert: true })
    }
}

async function bookDraft(customer, draft, profile = parcelData) {
    const orderID = draft.orderID
    const save = (path, body) => post(path, { orderID, ...body }, customer.cookie)
    assert.equal((await save('/address/createPickupAddress', addressData)).status, 201)
    assert.equal((await save('/address/createDeliveryAddress', addressData)).status, 201)
    assert.equal((await save('/parcel/createParcel', profile)).status, 201)
    const response = await save('/order/quote', {})
    assert.equal(response.status, 200)
    return response.data
}

test('explicit draft continuation, quote and COD confirmation are ownership-bound and retry-safe', async () => {
    const customer = await register()
    const requestIds = Array.from({ length: 5 }, () => randomUUID())
    const openings = await Promise.all(requestIds.map((requestId) => post('/order/createOrder', { requestId }, customer.cookie)))
    assert.equal(openings.filter(({ status }) => status === 201).length, 1)
    const draft = openings[0].data
    assert.ok(openings.every(({ data }) => data.orderID === draft.orderID && data.status === 'draft'))
    const { orderID } = draft
    assert.equal((await post('/order/details', { orderID }, bob.cookie)).status, 404)
    assert.equal((await post('/order/getByOrderID', { orderID })).status, 404)
    assert.equal((await post('/payment/createPayment', { orderID, paymentMethod: 'COD', revision: 0 }, customer.cookie)).status, 409)
    assert.equal((await post('/payment/createPayment', { orderID, paymentMethod: 'Online', revision: 0 }, customer.cookie)).status, 400)

    const address = { orderID, revision: 0, saveAddress: true, ...addressData }
    const stages = await Promise.all([1, 2].map(() => post('/address/createPickupAddress', address, customer.cookie)))
    assert.deepEqual(stages.map(({ status }) => status), [201, 201])
    const restored = await post('/order/details', { orderID }, customer.cookie)
    assert.equal(restored.data.revision, 1)
    assert.equal(restored.data.nextStep, 'delivery')
    assert.equal((await post('/address/createPickupAddress', { ...address, city: 'Other' }, customer.cookie)).status, 409)
    const saved = await request('/address/saved?kind=pickup', { cookie: customer.cookie })
    assert.equal(saved.data.length, 1)
    assert.deepEqual((await request('/address/saved?kind=pickup', { cookie: bob.cookie })).data, [])
    const edit = { addressId: saved.data[0].addressId, address: { ...saved.data[0].address, city: 'New city' } }
    assert.equal((await post('/address/saved/update', edit, bob.cookie)).status, 404)
    assert.equal((await post('/address/saved/update', edit, customer.cookie)).status, 200)
    assert.equal((await post('/order/details', { orderID }, customer.cookie)).data.pickup.city, addressData.city)

    const quote = await bookDraft(customer, draft, { parcelType: 'Box', weight: 1, length: 30, breadth: 25, height: 20 })
    assert.equal(quote.billableKg, 3)
    assert.equal(quote.amountMinor, 14500)
    const submit = { orderID, paymentMethod: 'COD', revision: quote.revision }
    assert.equal((await post('/payment/createPayment', { ...submit, revision: quote.revision - 1 }, customer.cookie)).status, 409)
    const confirmations = await Promise.all([1, 2].map(() => post('/payment/createPayment', submit, customer.cookie)))
    assert.deepEqual(confirmations.map(({ status }) => status).sort(), [200, 201])
    const order = confirmations[0].data.order
    assert.equal(order.payment.status, 'pending')
    assert.equal(order.payment.amountMinor, 14500)
    assert.equal(order.events.length, 1)
    assert.equal(order.trackingReference, confirmations[1].data.order.trackingReference)
    for (const requestId of requestIds) {
        assert.equal((await post('/order/createOrder', { requestId }, customer.cookie)).data.orderID, orderID)
    }
    assert.equal((await post('/parcel/createParcel', { orderID, ...parcelData }, customer.cookie)).status, 409)

    const cancel = await post('/order/cancelOrder', { orderID }, customer.cookie)
    assert.equal(cancel.data.order.payment.status, 'void')
    assert.equal((await post('/order/cancelOrder', { orderID }, customer.cookie)).data.order.events.length, 2)
    const publicRead = await post('/order/getByOrderID', { orderID: order.trackingReference })
    assert.equal(publicRead.data.status, 'cancelled')
    assert.deepEqual(publicRead.data.events.map(Object.keys), [['status', 'at'], ['status', 'at']])
})

test('the operator provisions and assigns agents, and only assigned agents record sequential COD delivery', async () => {
    const agent = await register()
    const unassigned = await register()
    const runOperator = (...args) => promisify(execFile)(process.execPath, ['scripts/shipments.js', ...args], {
        cwd: new URL('..', import.meta.url),
        env: { ...process.env, NODE_ENV: 'test', MONGODB_URI: mongoUri, APP_ORIGIN: origin,
            JWT_SECRET: key, JWT_ISSUER: issuer, JWT_AUDIENCE: audience, RECOVERY_MODE: 'disabled' }
    })
    assert.equal((await request('/agent/shipments', { cookie: alice.cookie })).status, 403)
    await runOperator('provision', agent.email)
    await runOperator('provision', unassigned.email)
    await runOperator('assign', orderID, agent.email)
    const assigned = await request('/agent/shipments', { cookie: agent.cookie })
    assert.equal(assigned.data.length, 1)
    assert.equal(assigned.data[0].status, 'confirmed')
    assert.ok(!('userid' in assigned.data[0]) && !('recipientName' in assigned.data[0].stop))
    assert.deepEqual((await request('/agent/shipments', { cookie: unassigned.cookie })).data, [])
    const change = (status, cookie, extra = {}) => post('/agent/transition', { orderID, status, ...extra }, cookie)
    assert.equal((await change('picked', unassigned.cookie)).status, 404)
    assert.equal((await change('intransit', agent.cookie)).status, 409)
    assert.equal((await change('picked', agent.cookie)).status, 200)
    assert.equal((await post('/order/cancelOrder', { orderID }, alice.cookie)).status, 409)
    assert.equal((await change('intransit', agent.cookie)).status, 200)
    assert.equal((await change('delivered', agent.cookie)).status, 400)
    assert.equal((await change('delivered', agent.cookie, { codCollected: true })).data.paymentStatus, 'collected')
    assert.equal((await change('delivered', agent.cookie, { codCollected: true })).status, 200)
    const owned = await post('/order/details', { orderID }, alice.cookie)
    assert.equal(owned.data.payment.amountMinor, 8500)
    assert.equal(owned.data.payment.status, 'collected')
    assert.deepEqual(owned.data.events.map(({ status }) => status), ['confirmed', 'picked', 'intransit', 'delivered'])
    assert.equal(owned.data.events[3].actorId, agent.userid)
    assert.equal((await post('/order/cancelOrder', { orderID }, alice.cookie)).status, 409)
    assert.equal((await post('/order/getByOrderID', { orderID: trackingReference })).data.status, 'delivered')
})

test('GraphQL has an independent authenticated request budget', async () => {
    await fillBudget('graphql-user', bob.userid, 60)
    const blocked = await graphql('{ __typename }', {}, bob.cookie)
    assert.equal(blocked.status, 429)
    assert.ok(blocked.headers.get('retry-after'))
    assert.equal((await request('/user/session', { cookie: bob.cookie })).status, 200)
})

test('login, private REST and global IP budgets apply independently of readiness', async () => {
    await fillBudget('login-email', bob.email, 15, 15)
    assert.equal((await post('/user/login', { email: bob.email, password })).status, 429)
    assert.equal((await request('/user/session', { cookie: bob.cookie })).status, 200)
    await fillBudget('private-user', bob.userid, 180)
    assert.equal((await request('/order/getOrder', { cookie: bob.cookie })).status, 429)
    await fillBudget('api-ip', '127.0.0.1', 360)
    assert.equal((await post('/order/getByOrderID', { orderID })).status, 429)
    assert.equal((await request('/healthz')).status, 200)
})

test('test configuration refuses non-loopback targets and external recovery', async () => {
    const isolated = {
        ...process.env, NODE_ENV: 'test', MONGODB_URI: mongoUri, APP_ORIGIN: origin,
        HOST: '127.0.0.1', RECOVERY_MODE: 'disabled',
        JWT_SECRET: key, JWT_ISSUER: issuer, JWT_AUDIENCE: audience
    }
    const overrides = [
        { MONGODB_URI: 'mongodb://127.0.0.1:27017/logisticpro_dev' },
        { MONGODB_URI: 'mongodb://db.example.test:27017/logisticpro_test_fixture' },
        { APP_ORIGIN: 'https://app.example.test' },
        { HOST: '0.0.0.0' },
        { RECOVERY_MODE: 'resend', RESEND_API_KEY: 'synthetic', RECOVERY_FROM: 'demo@example.test' }
    ]
    const check = 'try { await import("./config.js") } catch (error) { process.exitCode = error.code === "LP_CONFIGURATION" ? 2 : 3 }'
    for (const value of overrides) {
        await assert.rejects(promisify(execFile)(process.execPath, ['--input-type=module', '-e', check], {
            cwd: new URL('..', import.meta.url), env: { ...isolated, ...value }
        }), { code: 2 })
    }
})
