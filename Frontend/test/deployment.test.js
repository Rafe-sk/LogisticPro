import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))

test('static Vercel routes forward API requests with the server-side ingress header before the SPA fallback', () => {
  const [api, files, spa] = config.routes
  const matcher = new RegExp(api.src)
  for (const path of ['/api', '/api/', '/api/graphql', '/api/user/session']) assert.match(path, matcher)
  for (const path of ['/', '/assets/main.js', '/logisticpro.svg', '/apiary', '/tracking']) assert.doesNotMatch(path, matcher)
  assert.equal(api.dest, 'https://logisticpro-api.onrender.com/$1')
  assert.deepEqual(api.transforms, [{
    type: 'request.headers', op: 'set', target: { key: 'x-origin-secret' },
    args: '$LOGISTICPRO_ORIGIN_SECRET', env: ['LOGISTICPRO_ORIGIN_SECRET']
  }])
  assert.deepEqual(api.headers, { 'Cache-Control': 'no-store', 'x-vercel-enable-rewrite-caching': '0' })
  assert.deepEqual(files, { handle: 'filesystem' })
  assert.deepEqual(spa, { src: '^/.*$', dest: '/index.html' })
})
