import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { promisify } from 'node:util'
import { test } from 'node:test'

const run = promisify(execFile)
const jwt = randomBytes(32).toString('hex')
const ingress = randomBytes(32).toString('hex')
const settings = {
    ...process.env,
    NODE_ENV: 'production', MONGODB_URI: 'mongodb://127.0.0.1:1/logisticpro_test_config',
    APP_ORIGIN: 'https://app.example.test', HOST: '127.0.0.1', PORT: '8000',
    JWT_SECRET: jwt, JWT_ISSUER: 'test', JWT_AUDIENCE: 'test',
    MAPS_PROVIDER: 'geoapify', GEOAPIFY_API_KEY: 'fixture-only', RECOVERY_MODE: 'disabled'
}
const options = (secret) => ({ timeout: 6000, cwd: new URL('..', import.meta.url),
    env: { ...settings, LOGISTICPRO_ORIGIN_SECRET: secret } })

test('production startup fails closed before database access if its ingress secret is missing', async () => {
    await assert.rejects(run(process.execPath, ['index.js'], options('')), (error) => {
        assert.equal(error.code, 1)
        assert.equal(error.stderr.trim(), 'Missing required configuration: LOGISTICPRO_ORIGIN_SECRET')
        return true
    })
})

test('ingress configuration requires a separate header-safe value and keeps local mode optional', async () => {
    const inspectConfig = async (secret, env = {}) => {
        const opts = options(secret)
        return run(process.execPath, ['--input-type=module', '-e',
            'import { config } from "./config.js"; console.log(Boolean(config.originSecret))'],
        { ...opts, env: { ...opts.env, ...env } })
    }
    for (const malformed of ['short', ' '.repeat(32), 'a'.repeat(32) + ',', jwt]) {
        await assert.rejects(inspectConfig(malformed), { code: 1 })
    }
    assert.equal((await inspectConfig(ingress)).stdout.trim(), 'true')
    assert.equal((await inspectConfig('', {
        NODE_ENV: 'development', APP_ORIGIN: 'http://127.0.0.1:5173', MAPS_PROVIDER: 'disabled'
    })).stdout.trim(), 'false')
})
