import mongoose from 'mongoose'
import { createHash } from 'node:crypto'
import { HttpError } from './http.js'

const schema = new mongoose.Schema({
    _id: String,
    count: Number,
    expiresAt: { type: Date, expires: 0 }
})
const Counter = mongoose.model('RequestLimit', schema)

export async function withinLimit(scope, key, limit, minutes) {
    const windowMs = minutes * 60_000
    const window = Math.floor(Date.now() / windowMs)
    const id = createHash('sha256').update(JSON.stringify([scope, key, window])).digest('hex')
    const update = { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((window + 1) * windowMs) } }
    let counter
    try {
        counter = await Counter.findOneAndUpdate({ _id: id }, update, { upsert: true, returnDocument: 'after', projection: { count: 1 } })
    } catch (error) {
        if (error.code !== 11000) throw error
        counter = await Counter.findOneAndUpdate({ _id: id }, update, { returnDocument: 'after', projection: { count: 1 } })
    }
    return counter.count <= limit
}

export const rateLimit = (scope, limit, minutes, key = (req) => req.ip) => async (req, res, next) => {
    if (!await withinLimit(scope, key(req), limit, minutes)) {
        res.set('Retry-After', String(Math.ceil((minutes * 60_000 - Date.now() % (minutes * 60_000)) / 1000)))
        throw new HttpError(429, 'Too many requests. Try again later.')
    }
    next()
}
