import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import emailjs from '@emailjs/nodejs'

const emailSettings = {
    EMAILJS_SERVICE_ID: 'service_fixture',
    EMAILJS_INVITE_TEMPLATE_ID: 'template_invite_fixture',
    EMAILJS_RECOVERY_TEMPLATE_ID: 'template_recovery_fixture',
    EMAILJS_PUBLIC_KEY: 'public-fixture',
    EMAILJS_PRIVATE_KEY: 'private-fixture'
}
const settings = {
    NODE_ENV: 'development', MONGODB_URI: 'mongodb://127.0.0.1:1/logisticpro_test_emailjs',
    APP_ORIGIN: 'http://127.0.0.1:5173', JWT_SECRET: 'fixture-signing-secret-for-emailjs-tests',
    JWT_ISSUER: 'test', JWT_AUDIENCE: 'test', MAPS_PROVIDER: 'disabled', RECOVERY_MODE: 'emailjs', ...emailSettings
}

function inspectConfig(env) {
    return spawnSync(process.execPath, ['--input-type=module', '-e', 'import "./config.js"'], {
        cwd: new URL('..', import.meta.url), env, encoding: 'utf8', timeout: 5_000
    })
}

test('EmailJS requires all five settings and is disabled in test-mode servers', () => {
    assert.equal(inspectConfig(settings).status, 0)
    for (const name of Object.keys(emailSettings)) {
        const missing = { ...settings }
        delete missing[name]
        for (const env of [missing, { ...settings, [name]: '   ' }]) {
            const result = inspectConfig(env)
            assert.equal(result.status, 1)
            assert.ok(result.stderr.includes(`Missing required configuration: ${name}`))
            for (const value of Object.values(emailSettings)) assert.ok(!result.stderr.includes(value))
        }
    }
    const result = inspectConfig({ ...settings, NODE_ENV: 'test' })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /Invalid recovery configuration/)
})

test('existing recovery modes do not require EmailJS settings', () => {
    const env = { ...settings }
    for (const name of Object.keys(emailSettings)) delete env[name]
    for (const provider of [
        { RECOVERY_MODE: 'disabled' },
        { RECOVERY_MODE: 'mailbox', RECOVERY_MAILBOX_DIR: '/fixture-mailbox' },
        { RECOVERY_MODE: 'resend', RESEND_API_KEY: 'resend-fixture', RECOVERY_FROM: 'sender@example.test' }
    ]) assert.equal(inspectConfig({ ...env, ...provider }).status, 0)
})

// These adapter tests load synthetic configuration, then replace the SDK send method for every call.
Object.assign(process.env, settings, { HOST: '127.0.0.1', PORT: '8000', LOGISTICPRO_ORIGIN_SECRET: '' })
const { sendRecoveryMail, sendStaffInvitation } = await import('../services/recoveryMail.js')
const email = 'recipient@example.test'
const token = 'synthetic-token'

test('EmailJS uses distinct templates and exact parameter contracts with trusted fragment links', async (t) => {
    const send = t.mock.method(emailjs, 'send', async () => ({ status: 200 }))
    await sendStaffInvitation({ email, name: 'Example Staff', role: 'hub manager' }, token)
    await sendRecoveryMail(email, token)
    const link = `${settings.APP_ORIGIN}/reset-password#token=${token}`
    const keys = { publicKey: emailSettings.EMAILJS_PUBLIC_KEY, privateKey: emailSettings.EMAILJS_PRIVATE_KEY }
    assert.deepEqual(send.mock.calls.map(({ arguments: args }) => args), [
        [emailSettings.EMAILJS_SERVICE_ID, emailSettings.EMAILJS_INVITE_TEMPLATE_ID,
            { email, name: 'Example Staff', role: 'hub manager', activation_link: link }, keys],
        [emailSettings.EMAILJS_SERVICE_ID, emailSettings.EMAILJS_RECOVERY_TEMPLATE_ID, { email, reset_link: link }, keys]
    ])
})

test('EmailJS provider errors are sanitized and delivery is not retried', async (t) => {
    const sensitive = new Error(`${emailSettings.EMAILJS_PRIVATE_KEY} /reset-password#token=${token}`)
    const send = t.mock.method(emailjs, 'send', async () => { throw sensitive })
    await assert.rejects(sendRecoveryMail(email, token), (error) => {
        assert.equal(error.message, 'Recovery delivery failed')
        assert.equal(error.cause, undefined)
        return true
    })
    assert.equal(send.mock.callCount(), 1)
})

test('EmailJS stops waiting after five seconds and does not retry a late failure', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const upstream = Promise.withResolvers()
    const send = t.mock.method(emailjs, 'send', () => upstream.promise)
    let settled = false
    const result = sendRecoveryMail(email, token).finally(() => { settled = true })
    const rejection = assert.rejects(result, { message: 'Recovery delivery failed' })
    t.mock.timers.tick(4_999)
    await Promise.resolve()
    assert.equal(settled, false)
    t.mock.timers.tick(1)
    await rejection
    upstream.reject(new Error('Late provider failure'))
    assert.equal(send.mock.callCount(), 1)
})
