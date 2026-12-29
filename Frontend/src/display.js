export function addressText(value) {
  if (!value) return ''
  if (value.mapSelection || value.formatted) return value.formatted || value.address
  const street = value.address || ''
  const contains = (component) => component && (' ' + street.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ') + ' ')
    .includes(' ' + component.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ')
  return [street, value.city, value.state, value.pincode].filter((item, index) => item && (!index || !contains(item))).join(', ')
}
export const parcelLabel = (type) => type ? type[0].toUpperCase() + type.slice(1) : ''
export const displayedPayment = (status, shipment) => shipment === 'returned' && status === 'pending' ? 'return_uncollected' : status
