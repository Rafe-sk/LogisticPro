import { randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import User from '../models/userModel.js'
import Session from '../models/sessionModel.js'
import { config } from '../config.js'
import { clearSession, createSession, getPrincipal } from '../middleware/auth.js'
import { HttpError } from '../services/http.js'
import { contactNumber, emailAddress, fields, postalCode, text } from '../services/validation.js'
import { hash, sendRecoveryMail } from '../services/recoveryMail.js'
import { withinLimit } from '../services/rateLimit.js'

const dummyHash = await bcrypt.hash(randomBytes(24).toString('hex'), 12)
const profileFields = ['name', 'phone', 'address', 'city', 'pincode', 'state']

export function passwordValue(value, minimum, maxBytes = 72) {
    if (typeof value !== 'string' || value.length < minimum || Buffer.byteLength(value) > maxBytes) {
        throw new HttpError(400, `Password must have at least ${minimum} characters and at most ${maxBytes} UTF-8 bytes`)
    }
    return value
}

export function accountByEmail(email) {
    return User.findOne({ email }).collation({ locale: 'en', strength: 2 })
}

async function replaceSession(req, res, user) {
    const previous = await getPrincipal(req)
    if (previous) await Session.deleteOne({ _id: previous.jti })
    return createSession(res, user)
}

export async function registerUser(req, res) {
    const body = fields(req.body, ['email', 'password'])
    const email = emailAddress(body.email)
    const password = passwordValue(body.password, 8)
    if (await accountByEmail(email).select('_id')) throw new HttpError(409, 'Email already registered')
    const user = await User.create({ email, password: await bcrypt.hash(password, 12) })
    res.status(201).json(await replaceSession(req, res, user))
}

export async function loginUser(req, res) {
    const body = fields(req.body, ['email', 'password'])
    const email = emailAddress(body.email)
    const password = passwordValue(body.password, 1, 4096)
    if (!await withinLimit('login-email', email, 15, 15)) {
        res.set('Retry-After', '900')
        throw new HttpError(429, 'Too many requests. Try again later.')
    }
    const user = await accountByEmail(email).select('+password +roleAssignedByServer +sessionVersion')
    const matches = await bcrypt.compare(password, user?.password || dummyHash)
    if (!user?.password || !matches || user.access !== 'active') throw new HttpError(401, 'Invalid email or password')
    res.json(await replaceSession(req, res, user))
}

export function getSession(req, res) {
    const { userid, email, name, role, expiresAt } = req.principal
    res.json({ user: { userid, email, name, role }, expiresAt })
}

export async function logout(req, res) {
    if (req.body !== undefined) fields(req.body, [])
    const principal = await getPrincipal(req)
    if (principal) await Session.deleteOne({ _id: principal.jti })
    clearSession(res)
    res.sendStatus(204)
}

export async function createUser(req, res) {
    const body = fields(req.body, profileFields)
    const update = {}
    for (const [key, value] of Object.entries(body)) {
        if (key === 'phone') update[key] = contactNumber(value, true)
        else if (key === 'pincode') update[key] = postalCode(value, true)
        else update[key] = text(value, key, { max: key === 'address' ? 500 : 120, optional: true })
    }
    if (!Object.keys(update).length) throw new HttpError(400, 'Provide profile fields to update')
    const user = await User.findByIdAndUpdate(req.principal.userid, { $set: update }, { returnDocument: 'after', runValidators: true })
    if (!user) throw new HttpError(404, 'Profile not found')
    res.status(201).json({ message: 'User profile saved successfully' })
}

export async function requestPasswordReset(req, res) {
    const { email: rawEmail } = fields(req.body, ['email'])
    const email = emailAddress(rawEmail)
    const allowed = await withinLimit('recovery-email', email, 3, 15)
    res.status(202).json({ message: 'If the account exists and recovery is available, a reset link will be sent.' })
    if (!allowed || config.recoveryMode === 'disabled') return

    // Perform delivery after the uniform response so provider timing does not identify accounts.
    try {
        const user = await accountByEmail(email).select('+password')
        if (!user?.password || user.access !== 'active') return
        const token = randomBytes(32).toString('base64url')
        const recoveryTokenHash = hash(token)
        const saved = await User.updateOne({ _id: user._id, password: user.password, access: { $nin: ['inactive', 'suspended'] } }, {
            $set: { recoveryTokenHash, recoveryExpiresAt: new Date(Date.now() + 15 * 60_000) },
            $unset: { resetToken: '', resetTokenExpiry: '' }
        }, { strict: false, runValidators: true })
        if (!saved.matchedCount) return
        try {
            await sendRecoveryMail(user.email, token)
        } catch {
            await User.updateOne({ _id: user._id, recoveryTokenHash }, { $unset: { recoveryTokenHash: '', recoveryExpiresAt: '' } }, { runValidators: true })
            throw new Error('Recovery delivery failed')
        }
    } catch {
        console.error('Recovery delivery failed')
    }
}

export async function resetPassword(req, res) {
    const { token, newPassword } = fields(req.body, ['token', 'newPassword'])
    if (config.recoveryMode === 'disabled') throw new HttpError(503, 'Password recovery is unavailable')
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
        throw new HttpError(400, 'Invalid or expired reset link')
    }
    const password = passwordValue(newPassword, 8)
    const filter = () => ({ access: { $nin: ['inactive', 'suspended'] }, recoveryTokenHash: hash(token), recoveryExpiresAt: { $gt: new Date() } })
    if (!await User.exists(filter())) throw new HttpError(400, 'Invalid or expired reset link')
    const updated = await User.findOneAndUpdate(filter(), {
        $set: { password: await bcrypt.hash(password, 12), setupPending: false },
        $unset: { recoveryTokenHash: '', recoveryExpiresAt: '', resetToken: '', resetTokenExpiry: '' },
        $inc: { sessionVersion: 1 }
    }, { strict: false, runValidators: true })
    if (!updated) throw new HttpError(400, 'Invalid or expired reset link')
    clearSession(res)
    res.json({ message: 'Password reset successfully' })
}
