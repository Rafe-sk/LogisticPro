import { bookingRequest } from './booking.js'

const limit = 100
const lastOffset = 5000
export async function collectPages(fetchPage, signal) {
  const records = []
  for (let offset = 0; offset <= lastOffset; offset += limit) {
    const page = await fetchPage(limit, offset, signal)
    records.push(...page)
    if (page.length < limit) return { records, bounded: false }
  }
  return { records, bounded: true }
}

export async function queryWorkspace(query, variables, signal) {
  const data = await bookingRequest('/graphql', { query, variables }, signal)
  if (data.errors?.length) throw new Error(data.errors[0].message || 'Could not load workspace data.')
  return data.data
}

export function loadOrders(userid, signal) {
  return collectPages(async (limit, offset, abort) => {
    const data = await queryWorkspace(
      'query History($userid:String!, $limit:Int!, $offset:Int!) { getOrdersByUser(userid:$userid, limit:$limit, offset:$offset) { orderId date status stage shipmentType assignmentState amountMinor paymentStatus trackingReference canCancel nextStep } }',
      { userid, limit, offset }, abort
    )
    return data.getOrdersByUser
  }, signal)
}

export function loadAddresses(kind, signal) {
  return collectPages((limit, offset, abort) =>
    bookingRequest(`/address/saved?kind=${kind}&limit=${limit}&offset=${offset}`, undefined, abort), signal)
}
