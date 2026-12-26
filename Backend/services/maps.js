import { createHmac, timingSafeEqual } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { config } from '../config.js'
import { HttpError } from './http.js'
import { withinLimit } from './rateLimit.js'

export const demoCities = [
    ['Mumbai', 'Maharashtra', ['400001', '400002', '400050'], [72.835, 18.94]],
    ['Pune', 'Maharashtra', ['411001', '411002', '411004'], [73.876, 18.528]],
    ['Ahmedabad', 'Gujarat', ['380001', '380002'], [72.58, 23.025]],
    ['Bengaluru', 'Karnataka', ['560001', '560002'], [77.597, 12.975]],
    ['Delhi', 'Delhi', ['110001', '110002'], [77.211, 28.632]]
]
const stateAliases = { mh: 'maharashtra', gj: 'gujarat', ka: 'karnataka', dl: 'delhi', 'new delhi': 'delhi', 'national capital territory of delhi': 'delhi' }
export const normalizeState = (value) => stateAliases[value.trim().toLowerCase()] || value.trim().toLowerCase()
export const normalizeCity = (value) => ({ bangalore: 'bengaluru', 'new delhi': 'delhi' })[value.trim().toLowerCase()] || value.trim().toLowerCase()
export const validPoint = (point) => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite) &&
    Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90

export function airMeters([lng1, lat1], [lng2, lat2]) {
    const rad = Math.PI / 180
    const h = Math.sin((lat2 - lat1) * rad / 2) ** 2 +
        Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lng2 - lng1) * rad / 2) ** 2
    return 12_742_000 * Math.asin(Math.sqrt(Math.min(h, 1)))
}

const demo = {
    async autocomplete(query) {
        return demoCities.flatMap(([city, state, pins]) => pins.map((pincode) => ({
            address: 'Synthetic demo stop', city, state, pincode, label: `Demo stop, ${city} ${pincode}`
        }))).filter(({ label }) => label.toLowerCase().includes(query.toLowerCase())).slice(0, 5)
    },
    async geocode(address) {
        const city = demoCities.find(([name, state, pins]) => pins.includes(address.pincode) &&
            normalizeState(state) === normalizeState(address.state) && normalizeCity(name) === normalizeCity(address.city))
        if (!city) throw new HttpError(422, 'Address is outside the synthetic demonstration network')
        const [lng, lat] = city[3]
        return [lng + 0.006 * city[2].indexOf(address.pincode), lat + 0.004]
    },
    async route(points) {
        const distance = Math.round(points.slice(1).reduce((total, point, index) =>
            total + 1.27 * airMeters(points[index], point), 0))
        return { distance, seconds: Math.round(distance / 13), lines: [points] }
    }
}

const unavailable = () => new HttpError(503, 'Address and routing service is temporarily unavailable')
const noRoute = () => new HttpError(422, 'No supported road route was found')
const cache = new Map()
let quotaUntil = 0
async function geoRequest(path, params) {
    const key = path + '?' + new URLSearchParams(params)
    const cached = cache.get(key)
    if (cached?.expires > Date.now()) return cached.result
    const url = new URL(key, 'https://api.geoapify.com')
    url.searchParams.set('apiKey', config.geoapifyKey)
    const result = (async () => {
        if (quotaUntil > Date.now()) throw unavailable()
        let permitted = await withinLimit('geoapify-second', 'provider', 4, 1 / 60)
        for (let attempt = 0; !permitted && attempt < 2; attempt++) {
            await delay(1000 - Date.now() % 1000 + 30)
            permitted = await withinLimit('geoapify-second', 'provider', 4, 1 / 60)
        }
        if (!permitted || !await withinLimit('geoapify-day', 'provider', 1800, 1440)) throw unavailable()
        let response
        try {
            response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(4500) })
        } catch {
            throw unavailable()
        }
        if (response.status === 429 || response.status === 402) {
            quotaUntil = Date.now() + 60_000
            throw unavailable()
        }
        if (path === '/v1/routing' && response.status === 404) throw noRoute()
        if (!response.ok) throw unavailable()
        try { return await response.json() } catch { throw unavailable() }
    })()
    if (cache.size >= 350) cache.delete(cache.keys().next().value)
    cache.set(key, { result, expires: Date.now() + 5 * 60_000 })
    try { return await result } catch (error) {
        if (cache.get(key)?.result === result) cache.delete(key)
        throw error
    }
}

function limitedLine(line) {
    if (!Array.isArray(line) || line.length < 2 || !line.every(validPoint)) throw unavailable()
    const stride = Math.ceil(line.length / 550)
    return line.filter((point, index) => index % stride === 0 || index === line.length - 1)
}

const india = { filter: 'countrycode:in', format: 'json' }
const preciseTypes = ['building', 'street', 'amenity']
export const selectionFields = ['address', 'city', 'state', 'pincode']
const addressKey = (address) => [address.address.trim(), normalizeCity(address.city), normalizeState(address.state), address.pincode]
const signature = (payload) => createHmac('sha256', config.secret).update('logisticpro:geoapify-selection:v1:')
    .update(payload).digest()
const invalidSelection = () => new HttpError(422, 'Select the address suggestion again or edit the address to verify it manually.')

function selectionFor(address, hit) {
    const payload = Buffer.from(JSON.stringify([addressKey(address), hit.place_id, [hit.lon, hit.lat]])).toString('base64url')
    return payload + '.' + signature(payload).toString('base64url')
}

export function verifySelection(address) {
    const token = address.mapSelection
    if (token === undefined) return null
    if (config.mapsProvider !== 'geoapify' || typeof token !== 'string' || token.length > 2500 ||
        !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) throw invalidSelection()
    const [payload, mac] = token.split('.')
    const supplied = Buffer.from(mac, 'base64url')
    if (!timingSafeEqual(signature(payload), supplied) || supplied.toString('base64url') !== mac) throw invalidSelection()
    const [identity, placeId, point] = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (JSON.stringify(identity) !== JSON.stringify(addressKey(address)) || !placeId || !validPoint(point)) throw invalidSelection()
    return point
}

const validHit = (hit) => hit.country_code === 'in' && /^[0-9]{6}$/.test(hit.postcode) &&
    typeof hit.city === 'string' && !!hit.city.trim() && typeof hit.state === 'string' && !!hit.state.trim() &&
    preciseTypes.includes(hit.result_type) && validPoint([hit.lon, hit.lat])
const sameArea = (hit, address) => validHit(hit) && hit.postcode === address.pincode &&
    normalizeState(hit.state) === normalizeState(address.state) && normalizeCity(hit.city) === normalizeCity(address.city)
const nameKey = (name) => typeof name === 'string' ? name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() : ''
const matchesName = (hit, name) => name === nameKey(hit.name) || name === nameKey(hit.address_line1)
const pointOf = (hit) => [hit.lon, hit.lat]

async function geoResults(path, query) {
    const data = await geoRequest(path, { ...india, text: query, limit: '5' })
    if (!Array.isArray(data.results)) throw unavailable()
    return data.results
}

function resolveMatch(matches) {
    const [best] = matches
    if (!best || matches.some((hit) => airMeters(pointOf(hit), pointOf(best)) > 150)) return null
    return pointOf(best)
}

const geoapify = {
    async autocomplete(query) {
        const results = await geoResults('/v1/geocode/autocomplete', query)
        return results.filter((hit) => validHit(hit) && typeof hit.formatted === 'string' && !!hit.formatted.trim() &&
            hit.formatted.length <= 500 && hit.city.length <= 120 && hit.state.length <= 120 &&
            typeof hit.place_id === 'string' && !!hit.place_id && hit.place_id.length <= 300)
            .map((hit) => {
                const address = { address: hit.formatted.trim(), city: hit.city.trim(), state: hit.state.trim(), pincode: hit.postcode }
                return { ...address, label: address.address, mapSelection: selectionFor(address, hit) }
            })
    },
    async geocode(address) {
        const selected = verifySelection(address)
        if (selected) return selected
        const query = [address.address, address.city, normalizeState(address.state), address.pincode, 'India'].join(', ')
        const results = await geoResults('/v1/geocode/search', query)
        const matches = results.filter((hit) => sameArea(hit, address) && hit.rank?.confidence >= 0.75)
            .sort((a, b) => b.rank.confidence - a.rank.confidence)
        if (matches.length) {
            const point = resolveMatch(matches.filter((hit) => hit.rank.confidence >= matches[0].rank.confidence - 0.05))
            if (point) return point
        } else {
            // Forward geocoding can omit exact POIs that autocomplete indexes.
            // Require the complete name and same service-address fields for this fallback.
            const head = address.address.split(',')[0].trim()
            const name = nameKey(head)
            if (name.length >= 4 && head.length + address.city.length < 150) {
                const candidates = await geoResults('/v1/geocode/autocomplete', head + ' ' + address.city)
                const point = resolveMatch(candidates.filter((hit) =>
                    sameArea(hit, address) && hit.result_type !== 'street' && matchesName(hit, name)))
                if (point) return point
            }
        }
        throw new HttpError(422, 'Check the street, city, state and PIN code, or select the exact address from suggestions.')
    },
    async route(points, mode = 'drive') {
        const data = await geoRequest('/v1/routing', {
            waypoints: points.map(([lng, lat]) => `${lat},${lng}`).join('|'), mode
        })
        const route = data.features?.[0]
        if (!route) throw noRoute()
        const { distance, time } = route.properties || {}
        if (!Number.isFinite(distance) || distance < 0 || !Number.isFinite(time) || time < 0) throw noRoute()
        const { type, coordinates } = route.geometry || {}
        if (!['LineString', 'MultiLineString'].includes(type)) throw unavailable()
        const lines = type === 'LineString' ? [coordinates] : coordinates
        if (!Array.isArray(lines) || !lines.length || lines.length > 10) throw unavailable()
        const geometry = lines.map(limitedLine)
        if (airMeters(geometry[0][0], points[0]) > 500 || airMeters(geometry.at(-1).at(-1), points.at(-1)) > 500) throw noRoute()
        return { distance, seconds: time, lines: geometry }
    }
}

export const maps = { demo, geoapify }[config.mapsProvider]
