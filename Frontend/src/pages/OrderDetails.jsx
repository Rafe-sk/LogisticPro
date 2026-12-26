import { useCallback, useState } from 'react'
import { useParams } from 'react-router-dom'
import { bookingPath, bookingRequest, formatINR, trackingPath } from '../booking.js'
import PlannedRoute from '../components/PlannedRoute.jsx'
import { assignmentLabel, legLabel, pendingMessage, shipmentType } from '../logistics.js'
import ShipmentTimeline from '../components/ShipmentTimeline.jsx'
import { Button, ButtonLink, ConfirmDialog, CopyReference, Notice, RecordedTime, ShipmentReference, StatusBadge } from '../components/UI.jsx'
import { useResource } from '../useResource.js'
import ResourceStatus from '../components/ResourceStatus.jsx'
import ui from '../components/UI.module.css'
import s from './WorkspacePages.module.css'

function Address({ title, address }) {
  if (!address) return <section className={`${ui.card} ${ui.tight}`}><h2>{title}</h2><p className={ui.muted}>No address recorded.</p></section>
  return <section className={`${ui.card} ${ui.tight}`}><h2>{title}</h2>
    {(address.senderName || address.recipientName) && <p>{address.senderName || address.recipientName}</p>}
    <p>{address.address}, {address.city}, {address.state} {address.pincode}</p>
    {address.contact && <a href={`tel:${String(address.contact).replace(/[^+0-9]/g, '')}`}>{address.contact}</a>}
    {address.landmark && <p className={ui.muted}>Landmark: {address.landmark}</p>}
    {address.deliveryInstructions && <p>{address.deliveryInstructions}</p>}
  </section>
}
function Details({ orderID }) {
  const load = useCallback((signal) => bookingRequest('/order/details', { orderID }, signal), [orderID])
  const resource = useResource(load, orderID, 6000)
  const [updated, setUpdated] = useState(null)
  const [dialog, setDialog] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const order = updated || resource.data

  async function cancel() {
    setDialog(false); setBusy(true); setError('')
    try { const response = await bookingRequest('/order/cancelOrder', { orderID }); setUpdated(response.order) }
    catch (error) { setError(error.message) }
    finally { setBusy(false) }
  }

  if (!order) return <ResourceStatus resource={resource} loading="Loading order details…" />
  return <>
    <header className={ui.head}>
      <div><h1>Order details</h1><p><ShipmentReference value={order.orderID} /></p></div>
      <div className={ui.actions}><ButtonLink variant="secondary" to="/orders">Back to shipments</ButtonLink>
        {order.nextStep && <ButtonLink to={bookingPath(order.nextStep, orderID)}>Continue draft</ButtonLink>}
        {order.canCancel && <Button variant="danger" disabled={busy} onClick={() => setDialog(true)}>{busy ? 'Cancelling…' : 'Cancel order'}</Button>}
      </div>
    </header>
    {dialog && <ConfirmDialog title="Cancel this order?" confirmLabel="Cancel shipment" onConfirm={cancel} onClose={() => setDialog(false)}>This removes the shipment from the booking queue. Any pending cash-on-delivery payment will be voided.</ConfirmDialog>}
    <Notice type="error">{error}</Notice>
    {updated && <Notice type="success">Shipment cancelled.</Notice>}
    {order.legacy && <Notice>This is a read-only historical booking.</Notice>}
    <div className={s.twoCol}>
      <section className={`${ui.card} ${ui.tight}`}><h2>Shipment</h2>
        <div><StatusBadge status={order.status} /></div>
        {order.logistics && <><strong>{shipmentType(order.logistics.type)}</strong>
          <p>{assignmentLabel(order.logistics.assignmentState, order.logistics.activeLeg)}</p>
          {order.logistics.originName && <p>{order.logistics.originName} → {order.logistics.destinationName}</p>}
          {order.logistics.assignmentState !== 'finished' && order.logistics.assignmentState !== 'cancelled' &&
            <p className={ui.muted}>{legLabel(order.logistics.activeLeg)}</p>}
          {order.logistics.type === 'direct' && order.logistics.assignmentState === 'pending' && <Notice>{pendingMessage}</Notice>}
        </>}
        {order.createdAt && <p className={ui.muted}>Created <RecordedTime value={order.createdAt} /></p>}
        {order.trackingReference && <CopyReference value={order.trackingReference} to={trackingPath(order.trackingReference)} />}
      </section>
      <section className={`${ui.card} ${ui.tight}`}><h2>Payment</h2>
        {order.payment ? <><p><strong>{formatINR(order.payment.amountMinor)}</strong> · Cash on delivery</p><div><StatusBadge status={order.payment.status} /></div></>
          : order.legacyPayment ? <p>Historical payment · {order.legacyPayment.paymentMethod} · {order.legacyPayment.paymentStatus}</p> : <p className={ui.muted}>No payment has been recorded.</p>}
      </section>
    </div>
    {order.logistics && <PlannedRoute logistics={order.logistics} />}
    <div className={s.twoCol}><Address title="Pickup address" address={order.pickup} /><Address title="Delivery address" address={order.delivery} /></div>
    <div className={s.twoCol}><section className={`${ui.card} ${ui.tight}`}><h2>Parcel</h2>
      {order.parcel ? <><p>{order.parcel.parcelType} · {order.parcel.weight} kg</p>{order.parcel.length && <p>{order.parcel.length} × {order.parcel.breadth} × {order.parcel.height} cm</p>}{order.parcel.description && <p>{order.parcel.description}</p>}{order.parcel.fragile && <p>Fragile parcel</p>}</> : <p className={ui.muted}>No parcel recorded.</p>}
    </section><section className={`${ui.card} ${ui.stack}`}><h2>Shipment history</h2><ShipmentTimeline shipmentType={order.logistics?.type} status={order.status} events={order.events} /></section></div>
  </>
}
export default function OrderDetails() {
  const { orderID } = useParams()
  return <Details key={orderID} orderID={orderID} />
}
