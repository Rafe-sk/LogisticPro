import { config } from '../config.js'
import { Area, Hub, Lane, Settings } from '../models/operationsModel.js'
import { HttpError } from './http.js'
import { maps, normalizeCity, normalizeState } from './maps.js'

async function verifyStop(address, label) {
    try {
        return await maps.geocode(address)
    } catch (error) {
        if (!(error instanceof HttpError)) throw error
        if (error.status === 422) throw new HttpError(422, label + ' address could not be verified. ' + error.message)
        if (error.status === 503) throw new HttpError(503, label + ' address verification is temporarily unavailable. Try again shortly.')
        throw error
    }
}
const id = (value) => String(value)
const areaMatches = (area, address) => normalizeCity(area.city) === normalizeCity(address.city) &&
    normalizeState(area.state) === normalizeState(address.state) && area.pins.includes(address.pincode)
const cutoffOpen = (config) => Number(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23'
}).format(new Date())) < config.cutoffHour
const parcelFits = (parcel, settings) => parcel.weight <= settings.directKg &&
    Math.max(parcel.length || 0, parcel.breadth || 0, parcel.height || 0) <= settings.directCm

export async function planShipment(order) {
    if (!maps) return null
    const configured = config.mapsProvider === 'geoapify' ? { demo: { $ne: true } } : {}
    const [settings, areas] = await Promise.all([
        Settings.findById('network').lean(),
        Area.find({ ...configured, active: true, pins: { $in: [order.pickup.pincode, order.delivery.pincode] } }).lean()
    ])
    const origin = areas.find((area) => areaMatches(area, order.pickup))
    const destination = areas.find((area) => areaMatches(area, order.delivery))
    if (!origin) throw new HttpError(422, 'Pickup address is outside the configured service network. Check its city, state and PIN code.')
    if (!destination) throw new HttpError(422, 'Delivery address is outside the configured service network. Check its city, state and PIN code.')
    const [pickup, delivery] = await Promise.all([verifyStop(order.pickup, 'Pickup'), verifyStop(order.delivery, 'Delivery')])
    const originArea = id(origin._id)
    const destinationArea = id(destination._id)
    const common = { provider: config.mapsProvider, originArea, destinationArea,
        activeLeg: 0, custody: 'sender', assignmentState: 'pending' }
    if (settings.directEnabled && origin.direct && destination.direct && normalizeState(origin.state) === normalizeState(destination.state) &&
        parcelFits(order.parcel, settings) && cutoffOpen(settings)) {
        const route = await maps.route([pickup, delivery])
        if (route.distance <= settings.directKm * 1000) {
            return { networkVersion: settings.networkVersion, logistics: {
                ...common, type: 'direct', legs: [{ kind: 'direct', state: 'pending', fromPoint: pickup, toPoint: delivery, areaIds: [...new Set([originArea, destinationArea])], route }]
            } }
        }
    }
    if (!origin.hub || !destination.hub || id(origin.hub) === id(destination.hub)) {
        throw new HttpError(422, 'No eligible direct service or onward hub route covers these addresses')
    }
    const [originHub, destinationHub, lane] = await Promise.all([
        Hub.findOne({ ...configured, _id: origin.hub, active: true }).lean(),
        Hub.findOne({ ...configured, _id: destination.hub, active: true }).lean(),
        Lane.findOne({ ...configured, origin: origin.hub, destination: destination.hub, active: true }).lean()
    ])
    if (!originHub || !destinationHub || !lane) throw new HttpError(422, 'No active transport lane serves these addresses')
    const [first, middle, last] = await Promise.all([
        maps.route([pickup, originHub.point]), maps.route([originHub.point, destinationHub.point], 'light_truck'),
        maps.route([destinationHub.point, delivery])
    ])
    return { networkVersion: settings.networkVersion, logistics: {
        ...common, type: 'hub', lane: id(lane._id), originHub: id(originHub._id), destinationHub: id(destinationHub._id),
        originName: originHub.name, destinationName: destinationHub.name,
        legs: [
            { kind: 'pickup', state: 'pending', fromPoint: pickup, toPoint: originHub.point, toHub: id(originHub._id), areaIds: [originArea], route: first },
            { kind: 'intercity', state: 'waiting', fromPoint: originHub.point, toPoint: destinationHub.point, fromHub: id(originHub._id), toHub: id(destinationHub._id), areaIds: [originArea, destinationArea], route: middle },
            { kind: 'last_mile', state: 'waiting', fromPoint: destinationHub.point, toPoint: delivery, fromHub: id(destinationHub._id), areaIds: [destinationArea], route: last }
        ]
    } }
}

export function plannedView(logistics, legs = logistics.legs) {
    return {
        type: logistics.type, provider: logistics.provider, originName: logistics.originName, destinationName: logistics.destinationName,
        assignmentState: logistics.assignmentState, custody: logistics.custody,
        activeLeg: logistics.legs[logistics.activeLeg]?.kind,
        legs: legs.map(({ kind, state, route, fromPoint, toPoint }) => ({ kind, state, route, fromPoint, toPoint })),
        roadSeconds: legs.reduce((total, leg) => total + (leg.route?.seconds || 0), 0)
    }
}

export function hubNameForEvent(logistics, hub) {
    if (!logistics || !hub) return undefined
    if (hub === logistics.originHub) return logistics.originName
    if (hub === logistics.destinationHub) return logistics.destinationName
    return undefined
}
