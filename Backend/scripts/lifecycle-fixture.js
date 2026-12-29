import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const origin = new URL(process.env.TEST_FRONTEND_URL)
assert.match(origin.origin, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/)
assert.equal(origin.href, origin.origin + '/')
assert.equal(process.env.MAPS_PROVIDER, 'demo')
assert.match(process.env.TEST_MONGODB_URI, /^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/logisticpro_test_[a-z0-9_]+$/)
assert.equal(process.env.MONGODB_URI, process.env.TEST_MONGODB_URI)
assert.equal(process.env.NODE_ENV, 'test')
assert.equal(process.env.APP_ORIGIN, origin.origin)
assert.ok(process.env.RECOVERY_MAILBOX_DIR)
const request = async (path, body, cookie, status = 200) => {
    const response = await fetch(new URL('/api' + path, origin), {
        signal: AbortSignal.timeout(12000), redirect: 'error', method: body === undefined ? 'GET' : 'POST',
        headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: JSON.stringify(body)
    })
    assert.equal(response.status, status, path)
    return { data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] }
}
assert.equal((await request('/healthz')).data.isolatedTest, true)
const operator = (args, input) => execFileSync(process.execPath, ['scripts/operations.js', ...args], { input, stdio: ['pipe', 'ignore', 'ignore'] })
operator(['seed-demo'])
const email = (role) => role + '-' + randomUUID() + '@example.test'
const credentials = (role) => ({ email: email(role), password: randomUUID() })
const admin = credentials('admin')
operator(['provision-admin', admin.email], admin.password)
const session = (account) => request('/user/login', account)
const { cookie } = await session(admin)
await request('/ops/admin/settings', { cutoffHour: 24, riderCapacity: 1 }, cookie)
const hubs = (await request('/ops/admin/hubs', undefined, cookie)).data.items
const pune = hubs.find((hub) => hub.city === 'Pune')._id
const mumbai = hubs.find((hub) => hub.city === 'Mumbai')._id
const areas = (await request('/ops/admin/areas', undefined, cookie)).data.items
    .filter(({ city }) => ['Mumbai', 'Pune'].includes(city)).map(({ _id }) => _id)
async function staff(label, role, profile) {
    const account = credentials(label)
    const reply = await request('/ops/admin/accounts', { role, name: label, email: account.email, ...profile }, cookie, 201)
    const digest = createHash('sha256').update(account.email).digest('hex')
    const message = JSON.parse(await readFile(join(process.env.RECOVERY_MAILBOX_DIR, digest + '.json'), 'utf8'))
    const target = new URL(message.url)
    assert.equal(target.origin, origin.origin)
    const token = new URLSearchParams(target.hash.slice(1)).get('token')
    await request('/user/resetPassword', { token, newPassword: account.password })
    return { ...account, id: reply.data.user._id }
}
const rider = await staff('rider', 'delivery agent', { areas, vehicle: 'van' })
const originManager = await staff('origin', 'hub manager', { managedHubs: [pune] })
const destinationManager = await staff('destination', 'hub manager', { managedHubs: [mumbai] })
const riderSession = await session({ email: rider.email, password: rider.password })
await request('/agent/availability', { online: true }, riderSession.cookie)
const customer = credentials('customer')
const customerSession = await request('/user/register', customer, undefined, 201)
let booked
if (process.argv.includes('--prepare')) {
    const account = customerSession.cookie
    const { orderID } = (await request('/order/createOrder', {}, account, 201)).data
    const stop = { orderID, address: '123 Coordination lane', contact: '9000000000', state: 'Maharashtra' }
    await request('/address/createPickupAddress', { ...stop, city: 'Pune', pincode: '411001' }, account, 201)
    await request('/address/createDeliveryAddress', { ...stop, city: 'Mumbai', pincode: '400001' }, account, 201)
    await request('/parcel/createParcel', { orderID, parcelType: 'document', weight: 1, length: 20, breadth: 12, height: 2 }, account, 201)
    const quote = (await request('/order/quote', { orderID, payer: 'receiver' }, account)).data
    booked = (await request('/payment/createPayment', { orderID, revision: quote.revision, planReference: quote.planReference,
        paymentMethod: 'COD', payer: 'receiver' }, account, 201)).data.order
    await request('/ops/hub/' + pune + '/shipments/' + orderID + '/assign', { leg: 'pickup', agentId: rider.id }, (await session({
        email: originManager.email, password: originManager.password })).cookie)
}
process.stdout.write(JSON.stringify({ admin, rider, originManager, destinationManager, customer,
    ...(booked ? { orderID: booked.orderID, reference: booked.trackingReference } : {}) }))
