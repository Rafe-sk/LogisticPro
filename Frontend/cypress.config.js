import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { defineConfig } from 'cypress'
import { MongoClient } from 'mongodb'
import { createHash, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const baseUrl = process.env.TEST_FRONTEND_URL || 'http://localhost:5173'
const mongoUri = process.env.TEST_MONGODB_URI
const mailbox = process.env.RECOVERY_MAILBOX_DIR

function assertIsolation(effectiveUrl) {
  const target = new URL(effectiveUrl)
  if (!['localhost', '127.0.0.1'].includes(target.hostname) || !['http:', 'https:'].includes(target.protocol) ||
      target.href !== target.origin + '/' ||
      !/^mongodb:\/\/(localhost|127\.0\.0\.1):\d+\/logisticpro_test_[a-z0-9_]+$/.test(mongoUri || '')) {
    throw new Error('Cypress requires a loopback app and an isolated TEST_MONGODB_URI')
  }
  return target.origin
}
function syntheticEmail(email) {
  if (typeof email !== 'string' || !/^[a-z0-9_-]+@example\.test$/i.test(email)) {
    throw new Error('Cypress fixtures require synthetic example.test accounts')
  }
  return email
}

async function withUsers(action) {
  const client = new MongoClient(mongoUri, { directConnection: true, serverSelectionTimeoutMS: 5000 })
  try {
    await client.connect()
    return await action(client.db().collection('users'))
  } finally {
    await client.close()
  }
}

export default defineConfig({
  e2e: {
    baseUrl,
    viewportWidth: 1280,
    viewportHeight: 900,
    defaultCommandTimeout: 10000,
    supportFile: 'cypress/support/e2e.js',
    excludeSpecPattern: process.env.TEST_LIFECYCLE === '1' ? [] : ['**/coordinated_lifecycle.cy.js'],
    setupNodeEvents(on, config) {
      const origin = assertIsolation(config.baseUrl)
      on('task', {
        async lifecycleFixture() {
          if (process.env.TEST_LIFECYCLE !== '1' || process.env.MAPS_PROVIDER !== 'demo') throw new Error('Use the isolated demo lifecycle profile')
          const cwd = process.env.TEST_BACKEND_DIR || new URL('../Backend/', import.meta.url)
          const { stdout } = await promisify(execFile)(process.execPath, ['scripts/lifecycle-fixture.js'], { cwd })
          return JSON.parse(stdout)
        },
        findUserByEmail(email) {
          return withUsers((users) => users.findOne({ email: syntheticEmail(email) }, {
            projection: { _id: 1, name: 1, phone: 1, city: 1, pincode: 1, state: 1, role: 1 }
          }))
        },
        async assignDemoAgent({ email, orderID }) {
          const cwd = process.env.TEST_BACKEND_DIR || new URL('../Backend/', import.meta.url)
          const env = {
            ...process.env, NODE_ENV: 'test', MONGODB_URI: mongoUri, APP_ORIGIN: origin, HOST: '127.0.0.1',
            JWT_SECRET: randomBytes(32).toString('hex'), JWT_ISSUER: 'test-operator',
            JWT_AUDIENCE: 'test-operator', RECOVERY_MODE: 'disabled', MAPS_PROVIDER: 'disabled'
          }
          const run = (args) => promisify(execFile)(process.execPath, ['scripts/shipments.js', ...args], { cwd, env })
          await run(['provision', syntheticEmail(email)])
          await run(['assign', orderID, email])
          return null
        },
        async recoveryLink(email) {
          if (!mailbox) throw new Error('Set RECOVERY_MAILBOX_DIR for password recovery tests')
          const file = join(mailbox, createHash('sha256').update(syntheticEmail(email)).digest('hex') + '.json')
          for (let attempt = 0; attempt < 60; attempt++) {
            try {
              const message = JSON.parse(await readFile(file, 'utf8'))
              const url = new URL(message.url)
              if (url.origin !== origin) throw new Error('Mailbox link points outside the test app')
              return url.href
            } catch (error) {
              if (error.code !== 'ENOENT') throw error
              await new Promise((resolve) => setTimeout(resolve, 100))
            }
          }
          throw new Error('Recovery email did not arrive')
        }
      })
      return config
    }
  }
})
