import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import proxy from '../proxy.js'

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
const secret = 'routing_middleware_fixture_only_0000'
const request = (path, init) => new Request('https://preview.example.test' + path, init)

function setFixtureSecret(t, value) {
  const previous = process.env.LOGISTICPRO_ORIGIN_SECRET
  if (value === undefined) delete process.env.LOGISTICPRO_ORIGIN_SECRET
  else process.env.LOGISTICPRO_ORIGIN_SECRET = value
  t.after(() => {
    if (previous === undefined) delete process.env.LOGISTICPRO_ORIGIN_SECRET
    else process.env.LOGISTICPRO_ORIGIN_SECRET = previous
  })
}

test('Routing Middleware is scoped to the API and SPA fallback excludes API paths', () => {
  assert.deepEqual(config.proxy, { entrypoint: 'proxy.js', matcher: '/api/:path*' })
  assert.equal(config.skipMiddlewareRequestBody, true)
  assert.deepEqual(config.routes[0], { handle: 'filesystem' })
  const fallback = new RegExp(config.routes[1].src)
  for (const path of ['/api', '/api/', '/api/graphql', '/API/graphql']) assert.doesNotMatch(path.toLowerCase(), fallback)
  for (const path of ['/', '/tracking', '/apiary']) {
    assert.match(path, fallback)
    assert.equal(proxy(request(path)).headers.get('x-middleware-next'), '1')
  }
  assert.equal(config.routes[1].dest, '/index.html')
  assert.ok(!config.rewrites && !config.routes.some(({ transforms }) => transforms))
})

test('API middleware fails closed for a missing or malformed secret', async (t) => {
  setFixtureSecret(t)
  for (const value of [undefined, '', 'short', '$LOGISTICPRO_ORIGIN_SECRET']) {
    if (value !== undefined) process.env.LOGISTICPRO_ORIGIN_SECRET = value
    for (const path of ['/api', '/api/healthz', '/api/user/session']) {
      const response = proxy(request(path, { headers: { 'x-origin-secret': secret } }))
      assert.equal(response.status, 503)
      assert.deepEqual(await response.json(), { message: 'API temporarily unavailable' })
      assert.equal(response.headers.get('Cache-Control'), 'no-store')
      assert.equal(response.headers.has('x-middleware-rewrite'), false)
      assert.equal(response.headers.has('x-middleware-request-x-origin-secret'), false)
    }
  }
})

test('the SDK rewrite sends only the configured ingress secret upstream and keeps request metadata', (t) => {
  setFixtureSecret(t, secret)
  const body = JSON.stringify({ query: 'query { __typename }' })
  const req = request('/api/graphql?version=1&name=a%2Bb&version=2', {
    method: 'POST', body,
    headers: {
      'x-origin-secret': 'untrusted',
      'x-middleware-request-x-origin-secret': 'untrusted',
      host: 'preview.example.test',
      origin: 'https://preview.example.test', 'sec-fetch-site': 'same-origin',
      cookie: '__Host-lp_session=fixture', 'content-type': 'application/json',
    },
  })
  const result = proxy(req)
  const headers = result.headers
  assert.equal(headers.get('x-middleware-rewrite'), 'https://logisticpro-api.onrender.com/graphql?version=1&name=a%2Bb&version=2')
  assert.equal(headers.get('x-middleware-request-x-origin-secret'), secret)
  assert.equal(headers.has('x-origin-secret'), false)
  assert.equal(headers.has('x-middleware-request-x-middleware-request-x-origin-secret'), false)
  assert.equal(headers.has('x-middleware-request-host'), false)
  assert.equal(headers.get('x-middleware-request-origin'), 'https://preview.example.test')
  assert.equal(headers.get('x-middleware-request-sec-fetch-site'), 'same-origin')
  assert.equal(headers.get('x-middleware-request-cookie'), '__Host-lp_session=fixture')
  assert.equal(headers.get('x-middleware-request-content-type'), 'application/json')
  assert.equal(headers.get('cache-control'), 'no-store')
  assert.equal(headers.get('x-vercel-enable-rewrite-caching'), '0')
  assert.equal(result.body, null)
  assert.equal(req.bodyUsed, false)
  assert.equal(req.method, 'POST')
})

test('rewrites pin the upstream host and leave binary requests and downloads to Vercel', async (t) => {
  setFixtureSecret(t, secret)
  const masqueradingPath = proxy(request('/api//other.example.test/file'))
  assert.equal(new URL(masqueradingPath.headers.get('x-middleware-rewrite')).origin, 'https://logisticpro-api.onrender.com')
  assert.equal(proxy(request('/api')).headers.get('x-middleware-rewrite'), 'https://logisticpro-api.onrender.com/')

  const form = new FormData()
  form.set('file', new Blob([new Uint8Array(256 * 1024).fill(42)]), 'fixture.bin')
  const upload = request('/api/upload', { method: 'POST', body: form })
  const rewriteUpload = proxy(upload)
  assert.equal(rewriteUpload.headers.get('x-middleware-request-content-type'), upload.headers.get('content-type'))
  assert.equal(upload.bodyUsed, false)
  assert.equal((await (await upload.formData()).get('file').arrayBuffer()).byteLength, 256 * 1024)

  const download = proxy(request('/api/order/documents/ORD-fixture/label', { headers: { range: 'bytes=0-4095' } }))
  assert.equal(download.headers.get('x-middleware-rewrite'), 'https://logisticpro-api.onrender.com/order/documents/ORD-fixture/label')
  assert.equal(download.headers.get('x-middleware-request-range'), 'bytes=0-4095')
  assert.equal(download.body, null)
})
