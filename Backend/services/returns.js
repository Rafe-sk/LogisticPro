import { Area, Hub, Lane, Settings } from '../models/operationsModel.js'
import { config } from '../config.js'
import { HttpError } from './http.js'
import { maps, validPoint } from './maps.js'

export const returnLeg = (leg) => leg?.kind?.startsWith('return_')
export async function planReturn(order) {
    const { logistics, fulfillment } = order
    const where = fulfillment.failures.at(-1)?.point
    const sender = logistics.legs[0].fromPoint
    if (!validPoint(where) || !validPoint(sender)) throw new HttpError(422, 'Verify and record the parcel location before planning a return.')
    const configured = config.mapsProvider === 'geoapify' ? { demo: { $ne: true } } : {}
    const [settings, areas] = await Promise.all([
        Settings.findById('network').select('networkVersion').lean(),
        Area.find({ ...configured, _id: { $in: [logistics.originArea, logistics.destinationArea] }, active: true }).select('_id').lean()
    ])
    if (areas.length !== new Set([logistics.originArea, logistics.destinationArea]).size) {
        throw new HttpError(422, 'Restore active service coverage for both shipment stops before planning a return.')
    }
    const basis = { networkVersion: settings.networkVersion, failureCount: fulfillment.failures.length }
    if (logistics.type === 'direct') {
        return { ...basis, legs: [{ kind: 'return_direct', state: 'in_progress', agent: order.agentId,
            areaIds: logistics.legs[0].areaIds, fromPoint: where, toPoint: sender, route: await maps.route([where, sender]) }] }
    }
    const [destination, origin, reverse] = await Promise.all([
        Hub.findOne({ ...configured, _id: logistics.destinationHub, active: true }).lean(),
        Hub.findOne({ ...configured, _id: logistics.originHub, active: true }).lean(),
        Lane.findOne({ ...configured, origin: logistics.destinationHub, destination: logistics.originHub, active: true }).lean()
    ])
    if (!destination || !origin || !reverse) {
        throw new HttpError(422, 'Activate both hubs and an active reverse lane from the destination hub to the origin hub, then retry.')
    }
    const routes = await Promise.all([
        maps.route([where, destination.point]), maps.route([destination.point, origin.point], 'light_truck'),
        maps.route([origin.point, sender])
    ])
    return { ...basis, legs: [
        { kind: 'return_pickup', state: 'in_progress', agent: order.agentId, toHub: logistics.destinationHub,
            areaIds: [logistics.destinationArea], fromPoint: where, toPoint: destination.point, route: routes[0] },
        { kind: 'return_intercity', state: 'waiting', lane: String(reverse._id), fromHub: logistics.destinationHub, toHub: logistics.originHub,
            areaIds: [logistics.destinationArea, logistics.originArea], fromPoint: destination.point, toPoint: origin.point, route: routes[1] },
        { kind: 'return_last_mile', state: 'waiting', fromHub: logistics.originHub,
            areaIds: [logistics.originArea], fromPoint: origin.point, toPoint: sender, route: routes[2] }
    ] }
}
