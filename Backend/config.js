const { env } = process
const production = env.NODE_ENV === 'production'
const testing = env.NODE_ENV === 'test'
const required = ['MONGODB_URI', 'JWT_SECRET', 'JWT_ISSUER', 'JWT_AUDIENCE', 'APP_ORIGIN']
function invalidConfig(message) {
    throw Object.assign(new Error(message), { code: 'LP_CONFIGURATION' })
}

for (const key of required) {
    if (!env[key]) invalidConfig(`Missing required configuration: ${key}`)
}
if (Buffer.byteLength(env.JWT_SECRET) < 32) invalidConfig('JWT_SECRET must be at least 32 bytes')
const originSecret = env.LOGISTICPRO_ORIGIN_SECRET
if (production && !originSecret) invalidConfig('Missing required configuration: LOGISTICPRO_ORIGIN_SECRET')
if (originSecret && (!/^[A-Za-z0-9_-]{32,256}$/.test(originSecret) || originSecret === env.JWT_SECRET)) {
    invalidConfig('LOGISTICPRO_ORIGIN_SECRET must be a separate 32–256 character header-safe value')
}


if (testing && !/^mongodb:\/\/(127\.0\.0\.1|localhost):[0-9]+\/logisticpro_test_[a-z0-9_]+$/.test(env.MONGODB_URI)) {
    invalidConfig('Test mode requires an isolated loopback database named logisticpro_test_*')
}
let origin
try {
    origin = new URL(env.APP_ORIGIN)
} catch {
    invalidConfig('APP_ORIGIN must be a valid URL origin')
}
const port = Number(env.PORT || 8000)
if (!Number.isInteger(port) || port < 1 || port > 65535) invalidConfig('PORT must be between 1 and 65535')
if (!/^mongodb(?:\+srv)?:\/\//.test(env.MONGODB_URI)) invalidConfig('MONGODB_URI must use a MongoDB URI scheme')
if (origin.origin !== env.APP_ORIGIN || !['http:', 'https:'].includes(origin.protocol) ||
    (production && origin.protocol !== 'https:')) {
    invalidConfig('APP_ORIGIN must be an origin and use HTTPS in production')
}
const host = env.HOST || (production ? '0.0.0.0' : '127.0.0.1')
if (testing && (!['127.0.0.1', 'localhost'].includes(origin.hostname) ||
    !['127.0.0.1', 'localhost'].includes(host))) {
    invalidConfig('Test mode requires a loopback API bind and frontend origin')
}
const recoveryMode = env.RECOVERY_MODE || 'disabled'
if (!['disabled', 'mailbox', 'resend', 'emailjs'].includes(recoveryMode) ||
    (production && recoveryMode === 'mailbox') || (testing && ['resend', 'emailjs'].includes(recoveryMode)) ||
    (recoveryMode === 'mailbox' && !env.RECOVERY_MAILBOX_DIR) ||
    (recoveryMode === 'resend' && (!env.RESEND_API_KEY || !env.RECOVERY_FROM))) {
    invalidConfig('Invalid recovery configuration')
}
let emailjs
if (recoveryMode === 'emailjs') {
    const variables = {
        serviceId: 'EMAILJS_SERVICE_ID', inviteTemplateId: 'EMAILJS_INVITE_TEMPLATE_ID',
        recoveryTemplateId: 'EMAILJS_RECOVERY_TEMPLATE_ID', publicKey: 'EMAILJS_PUBLIC_KEY', privateKey: 'EMAILJS_PRIVATE_KEY'
    }
    emailjs = Object.fromEntries(Object.entries(variables).map(([key, name]) => {
        const value = env[name]?.trim()
        if (!value) invalidConfig(`Missing required configuration: ${name}`)
        return [key, value]
    }))
}

const mapsProvider = env.MAPS_PROVIDER || 'disabled'
if (!['disabled', 'demo', 'geoapify'].includes(mapsProvider) ||
    (production && mapsProvider !== 'geoapify') ||
    (mapsProvider === 'geoapify' && !env.GEOAPIFY_API_KEY)) {
    invalidConfig('Invalid maps configuration')
}

export const config = {
    mapsProvider, geoapifyKey: env.GEOAPIFY_API_KEY,
    production, testing, origin: origin.origin, originSecret, recoveryMode,
    mailboxDir: env.RECOVERY_MAILBOX_DIR,
    emailjs, resendKey: env.RESEND_API_KEY,
    recoveryFrom: env.RECOVERY_FROM,
    mongoUri: env.MONGODB_URI,
    secret: new TextEncoder().encode(env.JWT_SECRET),
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    port,
    host,
    trustedProxy: env.TRUST_PROXY || false
}
