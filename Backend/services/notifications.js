import Notification from '../models/notificationModel.js'
import User from '../models/userModel.js'
import { activeLeg, coordinated } from './lifecycle.js'
import { hubNameForEvent } from './planning.js'

const customerMessage = {
    confirmed: ['Shipment confirmed', 'Your shipment is confirmed.'],
    assigned: ['Rider assigned', 'A rider has been assigned to your shipment.'],
    pickup_travelling: ['Rider on the way', 'Your rider is on the way and will arrive shortly. Please keep your parcel ready.'],
    pickup_arrived: ['Rider at pickup', 'Your rider has arrived at the pickup location.'],
    picked: ['Parcel collected', 'Your parcel has been collected.'],
    at_origin: ['Received at origin hub', 'Your parcel has reached the origin hub.'],
    dispatched: ['Intercity shipment dispatched', 'Your parcel has left the origin hub.'],
    at_destination: ['Received at destination hub', 'Your parcel has reached the destination hub.'],
    out_for_delivery: ['Out for delivery', 'Your parcel is out for delivery.'],
    delivery_arrived: ['Rider at delivery stop', 'Your rider has arrived at the delivery location.'],
    delivered: ['Delivered', 'Your parcel has been delivered.'],
    cash_collected: ['Cash collection recorded', 'Simulated cash collection for the shipping charge was recorded.'],
    delivery_failed: ['Delivery attempt failed', 'Your parcel could not be delivered. Operations will review the attempt.'],
    reattempt_authorized: ['Second attempt authorized', 'A second delivery attempt has been authorized.'],
    return_in_progress: ['Return initiated', 'Your parcel is being returned to the sender.'],
    return_received: ['Return received at hub', 'Your return parcel has reached a hub.'],
    return_dispatched: ['Return dispatched', 'Your return parcel has left the hub.'],
    returning_to_sender: ['Return on the way', 'Your parcel is on the way back to the sender.'],
    sender_arrived: ['Rider at return stop', 'Your rider has arrived to return the parcel.'],
    returned: ['Returned to sender', 'Your parcel was returned to the sender.']
}

// The event's append position is stable for the lifetime of the shipment.
export async function notifyShipment(session, order, type, at, details = {}) {
    if (!coordinated(order)) return
    const { hub, rider = order.agentId, riderName } = details
    const leg = details.leg || activeLeg(order)?.kind
    const assignment = order.logistics.assignments.findLast((item) => item.agent === rider)?.id
    const hubName = hubNameForEvent(order.logistics, hub)
    const eventId = [order.orderID, order.events.length, type, details.nonce].join(':')
    const writes = []
    const queue = (recipient, title, message, audienceHub) => {
        if (recipient) writes.push({ updateOne: {
            filter: { recipient, eventId }, update: { $setOnInsert: {
                type, title, message, orderID: order.orderID, reference: order.trackingReference,
                hub: audienceHub, assignment, createdAt: at
            } }, upsert: true
        } })
    }
    if (customerMessage[type] && (type !== 'assigned' || ['direct', 'pickup', 'last_mile'].includes(leg))) {
        const [title, wording] = customerMessage[type]
        let message = wording
        if (type === 'assigned') message = (riderName || 'A rider') + (leg === 'last_mile' ? ' has been assigned to deliver your parcel.' : ' has been assigned to collect your parcel.')
        if (hubName && ['at_origin', 'at_destination', 'return_received'].includes(type)) message = 'Your parcel has been received at ' + hubName + '.'
        if (type === 'dispatched' && order.logistics.destinationName) message = 'Your parcel is on its way to ' + order.logistics.destinationName + '.'
        queue(order.userid, title, message)
    }
    const riderMessages = {
        assigned: ['New assignment', 'Open your assignments to see the next shipment action.'],
        at_origin: ['Parcel accepted', 'The origin hub accepted the parcel and completed your leg.'],
        at_destination: ['Parcel accepted', 'The destination hub accepted the parcel and completed your leg.'],
        return_received: ['Return accepted', 'The hub accepted the returned parcel and completed your leg.'],
        dispatched: ['Hub handover confirmed', 'The hub released the parcel into your custody.'],
        last_mile_handover: ['Hub handover confirmed', 'The hub released the parcel for final delivery.'],
        return_dispatched: ['Return handover confirmed', 'The hub released the return parcel into your custody.'],
        reattempt_authorized: ['Second attempt authorized', 'You can start a second delivery attempt from your assignments.'],
        return_in_progress: ['Return authorized', 'Open the shipment to review the next return action.'],
        return_transfer_requested: ['Return custody transfer', 'Open your assignments to coordinate the approved return transfer.']
    }
    if (riderMessages[type]) queue(rider, ...riderMessages[type])
    if (hub && ['hub_receipt_requested', 'hub_dispatch_ready'].includes(type)) {
        const receipt = type === 'hub_receipt_requested'
        const managers = await User.find({ access: 'active', role: 'hub manager', roleAssignedByServer: true,
            managedHubs: hub }).select('_id').session(session).lean()
        for (const manager of managers) queue(String(manager._id), receipt ? 'Parcel awaiting receipt' : 'Rider ready for handover',
            receipt ? 'An arriving rider has requested parcel receipt.' : 'The assigned rider is ready to collect the parcel.', hub)
    }
    if (['delivery_failed', 'return_blocked'].includes(type)) {
        const admins = await User.find({ access: 'active', role: 'admin', roleAssignedByServer: true }).select('_id').session(session).lean()
        for (const admin of admins) queue(String(admin._id), type === 'delivery_failed' ? 'Delivery needs review' : 'Return planning blocked',
            type === 'delivery_failed' ? 'A delivery attempt failed. Open Failed deliveries to review the shipment.' :
                'A return needs operational attention. Open Returns to review the shipment.')
    }
    if (writes.length) await Notification.bulkWrite(writes, { session })
}
