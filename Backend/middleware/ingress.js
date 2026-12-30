import { createHash, timingSafeEqual } from 'node:crypto'
import { HttpError } from '../services/http.js'

const digest = (value) => createHash('sha256').update(value).digest()

export function protectIngress(secret) {
    if (!secret) return (req, res, next) => next()
    const expected = digest(secret)
    return (req, res, next) => {
        const values = req.headersDistinct['x-origin-secret']
        // Compare fixed-width digests and require a single header value.
        if (values?.length === 1 && timingSafeEqual(expected, digest(values[0]))) return next()
        return next(new HttpError(403, 'Access denied'))
    }
}
