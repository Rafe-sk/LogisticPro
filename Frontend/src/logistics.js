export const workspaceHome = (role) => ({ 'delivery agent': '/agent', 'hub manager': '/hub', admin: '/admin' })[role] || '/dashboard'
export const roleLabel = (role) => ({ 'delivery agent': 'Delivery agent', 'hub manager': 'Hub manager', admin: 'Administrator' })[role] || 'Customer'
export const shipmentType = (type) => ({ direct: 'Direct local delivery', hub: 'Hub-based delivery' })[type]
export const legLabel = (leg) => ({ direct: 'Direct delivery', pickup: 'Pickup to origin hub',
  intercity: 'Hub-to-hub transport', last_mile: 'Last-mile delivery' })[leg] || '—'
export const assignmentLabel = (state, leg) => {
  if (state === 'pending') return ({ pickup: 'Awaiting pickup assignment', intercity: 'Awaiting intercity assignment',
    last_mile: 'Awaiting last-mile assignment' })[leg] || 'Awaiting rider assignment'
  if (state === 'assigned') return ({ pickup: 'Pickup agent assigned', intercity: 'Intercity agent assigned',
    last_mile: 'Last-mile agent assigned' })[leg] || 'Rider assigned'
  return state === 'finished' ? 'Assignment completed' : 'Assignment cancelled'
}
export const pendingMessage = "Your booking is confirmed. We'll assign a delivery partner shortly."
export const roadEstimate = (seconds) => {
  const minutes = Math.max(1, Math.ceil(seconds / 60))
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr ${minutes % 60} min`
}
