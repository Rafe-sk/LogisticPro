export const activeLeg = (order) => order.logistics?.legs?.[order.logistics.activeLeg]
export const coordinated = (order) => order.logistics?.coordinationVersion === 1
export const recordedStage = (order) => coordinated(order) ? activeLeg(order)?.milestone || order.status : order.status

const pickups = {
    confirmed: 'pickup_travelling', pickup_travelling: 'pickup_arrived', pickup_arrived: 'picked'
}
const delivery = {
    reattempt_authorized: 'out_for_delivery', out_for_delivery: 'delivery_arrived', delivery_arrived: 'delivered'
}
const receiving = { hub_arrived: 'hub_receipt_requested' }
const nextSteps = {
    direct: { ...pickups, picked: 'out_for_delivery', ...delivery },
    pickup: { ...pickups, picked: 'origin_travelling', origin_travelling: 'hub_arrived', ...receiving },
    intercity: { dispatched: 'intercity', intercity: 'hub_arrived', ...receiving },
    last_mile: { last_mile_handover: 'out_for_delivery', ...delivery },
    return_pickup: { return_in_progress: 'return_hub_travelling', return_hub_travelling: 'hub_arrived', ...receiving },
    return_intercity: { return_dispatched: 'return_in_transit', return_in_transit: 'hub_arrived', ...receiving },
    return_direct: { return_in_progress: 'returning_to_sender', returning_to_sender: 'sender_arrived', sender_arrived: 'returned' },
    return_last_mile: { return_dispatched: 'returning_to_sender', returning_to_sender: 'sender_arrived', sender_arrived: 'returned' }
}
export const milestoneSteps = new Set([
    'pickup_travelling', 'pickup_arrived', 'origin_travelling', 'hub_arrived', 'hub_receipt_requested',
    'hub_dispatch_ready', 'delivery_arrived', 'return_hub_travelling', 'sender_arrived'
])
export function nextCoordinated(order) {
    const leg = activeLeg(order)
    if (order.fulfillment?.transfer || !leg) return null
    if (order.logistics.custody === 'hub') {
        return leg.state === 'assigned' && !leg.milestone && !!leg.fromHub ? 'hub_dispatch_ready' : null
    }
    if (order.logistics.custody === 'sender' && (!['direct', 'pickup'].includes(leg.kind) || leg.state !== 'assigned')) return null
    if (order.logistics.custody === 'agent' && leg.state !== 'in_progress') return null
    if (!['sender', 'agent'].includes(order.logistics.custody)) return null
    return nextSteps[leg.kind]?.[recordedStage(order)] || null
}

export const customerStage = (order) => recordedStage(order) === 'hub_dispatch_ready' ? order.status : recordedStage(order)
