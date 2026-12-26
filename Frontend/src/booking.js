import { apiFetch } from './auth.js'

export async function bookingRequest(path, body, signal) {
    const response = await apiFetch(path, body === undefined ? { signal } : {
        method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.message || 'Request failed')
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
    draft: 'Draft', created: 'Legacy order', confirmed: 'Confirmed', picked: 'Picked up',
    intransit: 'In transit', out_for_delivery: 'Out for delivery', at_origin: 'Received at origin hub',
    dispatched: 'Dispatched from origin hub', intercity: 'In intercity transit', at_destination: 'Received at destination hub',
    awaiting_assignment: 'Awaiting assignment', assigned: 'Assigned', last_mile_handover: 'Handed to last-mile agent', delivered: 'Delivered', cancelled: 'Cancelled',
    pending: 'Payment pending', collected: 'Cash collected', void: 'Payment voided'
}
export const statusLabel = (status) => statusLabels[status] || status
