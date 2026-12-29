import { apiFetch } from './auth.js'

export async function bookingRequest(path, body, signal) {
    const response = await apiFetch(path, body === undefined ? { signal } : {
        method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.message || 'Request failed')
    if (body !== undefined && /^\/(?:payment\/createPayment|agent\/(?:transition|delivery-failure|return-transfer)|ops\/(?:admin\/(?:assign|review-delivery|return-transfer)|hub\/[^/]+\/(?:handover|shipments\/[^/]+\/assign)))$/.test(path)) {
        window.dispatchEvent(new Event('lp:notifications-refresh'))
    }
    return data
}

const requestStorageKey = 'lp_booking_request'
let opening
let requestId

export function startOrder() {
    if (opening) return opening
    if (!requestId) {
        try { requestId = sessionStorage.getItem(requestStorageKey) } catch { /* Storage can be disabled. */ }
        requestId ||= crypto.randomUUID()
        try { sessionStorage.setItem(requestStorageKey, requestId) } catch { /* In-memory retries still work. */ }
    }
    opening = bookingRequest('/order/createOrder', { requestId }).then((order) => {
        requestId = undefined
        try { sessionStorage.removeItem(requestStorageKey) } catch { /* No stored request to clear. */ }
        return order.nextStep ? bookingPath(order.nextStep, order.orderID) : orderDetailsPath(order.orderID)
    }).finally(() => { opening = undefined })
    return opening
}

export const bookingPath = (step, orderID) => `/${step}?draft=${encodeURIComponent(orderID)}`
export const orderDetailsPath = (orderID) => `/orders/${encodeURIComponent(orderID)}`
export const trackingPath = (ref) => `/tracking?id=${encodeURIComponent(ref)}`
export const formatINR = (amountMinor) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(amountMinor / 100)

const statusLabels = {
    pickup_travelling: 'Rider travelling to pickup', pickup_arrived: 'Rider arrived at pickup',
    origin_travelling: 'Travelling to origin hub', hub_arrived: 'Rider arrived at hub',
    hub_receipt_requested: 'Awaiting hub receipt', hub_dispatch_ready: 'Rider ready for handover',
    delivery_arrived: 'Rider arrived at delivery', return_hub_travelling: 'Returning to destination hub',
    sender_arrived: 'Rider arrived at return stop',
    draft: 'Draft', created: 'Legacy order', confirmed: 'Confirmed', picked: 'Picked up',
    intransit: 'In transit', out_for_delivery: 'Out for delivery', at_origin: 'Received at origin hub',
    dispatched: 'Dispatched from origin hub', intercity: 'In intercity transit', at_destination: 'Received at destination hub',
    awaiting_assignment: 'Awaiting assignment', assigned: 'Assigned', last_mile_handover: 'Handed to last-mile agent', delivered: 'Delivered', delivery_failed: 'Delivery attempt failed', reattempt_authorized: 'Second attempt authorized',
    return_requested: 'Return requested', return_in_progress: 'Return in progress', return_in_transit: 'Reverse transit',
    returning_to_sender: 'Returning to sender', returned: 'Returned to sender',
    return_handover: 'Return parcel handed to another rider', return_received: 'Return received at hub', return_dispatched: 'Return dispatched', cancelled: 'Cancelled',
    return_uncollected: 'Not collected — Returned to sender', pending: 'Payment pending', collected: 'Cash collected', void: 'Payment voided'
}
export const statusLabel = (status) => statusLabels[status] || status
