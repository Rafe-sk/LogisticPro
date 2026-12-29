export const workspaceHome = (role) => ({ 'delivery agent': '/agent', 'hub manager': '/hub', admin: '/admin' })[role] || '/dashboard'
export const roleLabel = (role) => ({ 'delivery agent': 'Delivery agent', 'hub manager': 'Hub manager', admin: 'Administrator' })[role] || 'Customer'
export const shipmentType = (type) => ({ direct: 'Direct local delivery', hub: 'Hub-based delivery' })[type]
export const legLabel = (leg) => ({ direct: 'Direct delivery', pickup: 'Pickup to origin hub',
  intercity: 'Hub-to-hub transport', last_mile: 'Last-mile delivery', return_direct: 'Direct return', return_pickup: 'Return to destination hub',
  return_intercity: 'Reverse hub transport', return_last_mile: 'Return to sender' })[leg] || '—'
export const assignmentLabel = (state, leg) => {
  if (state === 'pending') return ({ pickup: 'Awaiting pickup assignment', intercity: 'Awaiting intercity assignment',
    last_mile: 'Awaiting last-mile assignment' })[leg] || 'Awaiting rider assignment'
  if (state === 'assigned') return ({ pickup: 'Pickup agent assigned', intercity: 'Intercity agent assigned',
    last_mile: 'Last-mile agent assigned' })[leg] || 'Rider assigned'
  return state === 'finished' ? 'Assignment completed' : 'Assignment cancelled'
}
export const pendingMessage = 'We will assign a rider shortly.'
export const roadEstimate = (seconds) => {
  const minutes = Math.max(1, Math.ceil(seconds / 60))
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr ${minutes % 60} min`
}

export function eventLabel(event, statusLabel) {
  if (event.hubName) {
    if (event.status === 'hub_arrived') return 'Rider arrived at ' + event.hubName
    if (event.status === 'hub_receipt_requested') return 'Receipt requested at ' + event.hubName
    if (event.status === 'hub_dispatch_ready') return 'Rider ready to collect at ' + event.hubName
    if (event.status === 'return_received') return 'Return received at ' + event.hubName
    if (event.status === 'return_dispatched') return (event.leg === 'return_intercity' ? 'Reverse transport dispatched from ' : 'Return dispatched from ') + event.hubName
    if (['at_origin', 'at_destination'].includes(event.status)) return 'Parcel received at ' + event.hubName
    if (event.status === 'dispatched') return 'Dispatched from ' + event.hubName
  }
  if (event.status !== 'assigned') return statusLabel(event.status)
  return ({ direct: 'Direct delivery rider assigned', pickup: 'Pickup rider assigned',
    intercity: 'Intercity transport assigned', last_mile: 'Last-mile rider assigned', return_last_mile: 'Final return rider assigned' })[event.leg] ||
    (event.leg?.startsWith('return_') ? 'Return rider assigned' : 'Assigned')
}

export const payerText = (payer) => payer === 'sender' ? 'Sender pays at pickup' : 'Receiver pays at delivery'
export const failureLabels = {
  recipient_unavailable: 'Recipient unavailable', refused: 'Recipient refused delivery',
  unreachable: 'Unable to contact recipient', incorrect_address: 'Incorrect address',
  cash_unavailable: 'Cash payment unavailable', other: 'Other'
}
