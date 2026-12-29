import { HttpError } from './http.js'

export function fields(value, allowed) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new HttpError(400, 'Expected an object')
    }
    if (Object.keys(value).some((key) => !allowed.includes(key))) {
        throw new HttpError(400, 'Unexpected request field')
    }
    return value
}

export function text(value, name, { max = 128, optional = false } = {}) {
    if (typeof value !== 'string' || value.length > max ||
        /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value) ||
        (!optional && !value.trim())) {
        throw new HttpError(400, `Invalid ${name}`)
    }
    return value.trim()
}

export function objectId(value, name = 'ID') {
    if (typeof value !== 'string' || !/^[0-9a-fA-F]{24}$/.test(value)) {
        throw new HttpError(400, `Invalid ${name}`)
    }
    return value.toLowerCase()
}

export function orderReference(value) {
    const id = text(value, 'order ID')
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id)) throw new HttpError(400, 'Invalid order ID')
    return id
}

export function emailAddress(value) {
    const address = text(value, 'email', { max: 254 }).toLowerCase()
    const [local, domain, extra] = address.split('@')
    if (extra !== undefined || !local || local.length > 64 || local.startsWith('.') ||
        local.endsWith('.') || local.includes('..') || /[\s<>]/.test(local) || !domain ||
        !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(domain)) {
        throw new HttpError(400, 'Invalid email')
    }
    return address
}

export function contactNumber(value, optional = false) {
    const input = text(value, 'contact number', { max: 32, optional })
    if (!input && optional) return input
    const digits = input.replace(/[^0-9]/g, '')
    if (!/^\+?[\d ()-]+$/.test(input) || digits.length < 7 || digits.length > 15) {
        throw new HttpError(400, 'Invalid contact number')
    }
    return input
}

export function postalCode(value, optional = false) {
    const input = typeof value === 'number' && Number.isInteger(value) ? String(value) : value
    if (input === '' && optional) return ''
    if (typeof input !== 'string' || !/^[0-9]{6}$/.test(input.trim())) {
        throw new HttpError(400, 'Invalid postal code')
    }
    return input.trim()
}

export function oneOf(value, allowed, name) {
    if (!allowed.includes(value)) throw new HttpError(400, `Invalid ${name}`)
    return value
}

export function booleanValue(value, name) {
    if (typeof value !== 'boolean') throw new HttpError(400, `Invalid ${name}`)
    return value
}

export function parcelMeasurement(value, name) {
    const number = typeof value === 'string' && /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value.trim())
        ? Number(value) : value
    if (!Number.isFinite(number) || number <= 0 || number > 10000) {
        throw new HttpError(400, `Invalid ${name}`)
    }
    return number
}

export function pagination({ limit = 100, offset = 0 }) {
    for (const [name, raw, minimum, maximum] of [['limit', limit, 1, 100], ['offset', offset, 0, 5000]]) {
        const value = typeof raw === 'string' && /^[0-9]+$/.test(raw) ? Number(raw) : raw
        if (!Number.isInteger(value) || value < minimum || value > maximum) {
            throw new HttpError(400, `Invalid ${name}`)
        }
    }
    return { limit: Number(limit), offset: Number(offset) }
}
