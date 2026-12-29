import { randomUUID } from 'node:crypto'
import { SignJWT, jwtVerify } from 'jose'
import mongoose from 'mongoose'
import { config } from '../config.js'
import User from '../models/userModel.js'
import Session from '../models/sessionModel.js'
import { HttpError } from '../services/http.js'
import { withinLimit } from '../services/rateLimit.js'

const cookieName = config.production ? '__Host-lp_session' : 'lp_session'
const cookieOptions = { httpOnly: true, secure: config.production, sameSite: 'lax', path: '/' }
const sessionSeconds = 30 * 60

export function publicUser(user) {
    return { userid: String(user._id), email: user.email, name: user.name || '', role: user.roleAssignedByServer && ['delivery agent', 'admin', 'hub manager'].includes(user.role) ? user.role : 'user' }
}

export async function createSession(res, user) {
    const jti = randomUUID()
    const expiry = Math.floor(Date.now() / 1000) + sessionSeconds
    const expiresAt = new Date(expiry * 1000)
    const token = await new SignJWT({ version: user.sessionVersion || 0 })
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setSubject(String(user._id)).setIssuer(config.issuer).setAudience(config.audience)
        .setJti(jti).setIssuedAt().setExpirationTime(expiry).sign(config.secret)
    await Session.create({ _id: jti, user: user._id, expiresAt })
    res.cookie(cookieName, token, { ...cookieOptions, maxAge: sessionSeconds * 1000 })
    return { user: publicUser(user), expiresAt }
}

export function clearSession(res) {
    res.clearCookie(cookieName, cookieOptions)
}

export async function getPrincipal(req) {
    const token = (req.headers.cookie || '').split(';')
        .map((part) => part.trim()).find((part) => part.startsWith(`${cookieName}=`))
        ?.slice(cookieName.length + 1)
    if (!token || token.length > 1024) return null
    let payload
    try {
        ({ payload } = await jwtVerify(token, config.secret, {
            algorithms: ['HS256'], typ: 'JWT', issuer: config.issuer, audience: config.audience,
            requiredClaims: ['sub', 'exp', 'iat', 'jti'], maxTokenAge: `${sessionSeconds}s`
        }))
    } catch {
        return null
    }
    if (!mongoose.isObjectIdOrHexString(payload.sub) || typeof payload.jti !== 'string' ||
        !Number.isInteger(payload.version)) return null
    const [session, user] = await Promise.all([
        Session.exists({ _id: payload.jti, user: payload.sub, expiresAt: { $gt: new Date() } }),
        User.findById(payload.sub).select('email name role access +roleAssignedByServer +sessionVersion').lean()
    ])
    if (!session || !user || (user.access && user.access !== 'active') || (user.sessionVersion || 0) !== payload.version) return null
    return { ...publicUser(user), jti: payload.jti, version: payload.version, expiresAt: new Date(payload.exp * 1000) }
}

export const requireAuth = async (req, res, next) => {
    req.principal = await getPrincipal(req)
    if (!req.principal) throw new HttpError(401, 'Sign in required')
    if (!await withinLimit('private-user', req.principal.userid, 180, 1)) {
        res.set('Retry-After', '60')
        throw new HttpError(429, 'Too many requests. Try again later.')
    }
    next()
}

export function protectOrigin(req, res, next) {
    const origin = req.get('Origin')
    const site = req.get('Sec-Fetch-Site')
    if ((origin && origin !== config.origin) ||
        (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && site && site !== 'same-origin' && site !== 'none')) {
        return next(new HttpError(403, 'Request origin is not allowed'))
    }
    next()
}
