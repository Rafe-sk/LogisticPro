import { useCallback } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { bookingPath, bookingRequest, orderDetailsPath } from '../booking.js'
import { useResource } from '../useResource.js'
import ResourceStatus from './ResourceStatus.jsx'
import { ButtonLink, Empty } from './UI.jsx'

const stages = ['pickup', 'delivery', 'parcel', 'payment']

function LoadDraft({ orderID, step, Component }) {
  const load = useCallback((signal) => bookingRequest('/order/details', { orderID }, signal), [orderID])
  const resource = useResource(load, orderID)
  if (!resource.data) return <ResourceStatus resource={resource} loading="Loading your draft…" />
  const order = resource.data
  if (!order.nextStep) return <Navigate to={orderDetailsPath(orderID)} replace />
  if (stages.indexOf(step) > stages.indexOf(order.nextStep)) return <Navigate to={bookingPath(order.nextStep, orderID)} replace />
  return <Component order={order} />
}
export default function BookingStep({ step, component }) {
  const [params] = useSearchParams()
  const orderID = params.get('draft')
  if (!orderID) return <Empty title="Choose a shipment draft" action={<ButtonLink to="/orders">View shipments</ButtonLink>}>Open a draft from your shipment history to continue.</Empty>
  return <LoadDraft key={`${step}:${orderID}`} orderID={orderID} step={step} Component={component} />
}
