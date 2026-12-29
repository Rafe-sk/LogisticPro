import { addressText, displayedPayment } from '../display.js'
import { OperationForm } from '../components/OperationsUI.jsx'
import { useSearchParams } from 'react-router-dom'
import { useCallback, useRef, useState } from 'react'
import { CheckCircle2, ClipboardList, MapPin, PackageOpen, Truck } from 'lucide-react'
import { legLabel, payerText, failureLabels } from '../logistics.js'
import PlannedRoute from '../components/PlannedRoute.jsx'
import { useAuth } from '../auth.js'
import { bookingRequest, formatINR, statusLabel } from '../booking.js'
import { collectPages } from '../workspaceData.js'
import { useResource } from '../useResource.js'
import { Button, Empty, Field, Metric, Notice, ShipmentReference, StatusBadge } from '../components/UI.jsx'
import ResourceStatus from '../components/ResourceStatus.jsx'
import ui from '../components/UI.module.css'
import s from './WorkspacePages.module.css'

const riderActions = {
  pickup_travelling: 'Start pickup', pickup_arrived: 'Arrived at pickup', picked: 'Mark parcel collected',
  origin_travelling: 'Start trip to origin hub', hub_arrived: 'Arrived at hub', hub_receipt_requested: 'Request hub handover',
  hub_dispatch_ready: 'Ready to collect at hub', intercity: 'Begin intercity transit',
  out_for_delivery: 'Start delivery', delivery_arrived: 'Arrived at delivery location', delivered: 'Mark delivered',
  return_hub_travelling: 'Start return trip to hub', return_in_transit: 'Begin reverse transit',
  returning_to_sender: 'Start return to sender', sender_arrived: 'Arrived at sender', returned: 'Confirm return to sender'
}

function Assignment({ order, onChange }) {
  const [collected, setCollected] = useState(false)
  const [otp, setOtp] = useState('')
  const [failure, setFailure] = useState(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const submissionRef = useRef(false)
  const delivering = order.nextStatus === 'delivered'
  const cash = order.requiresCash ?? delivering
  async function advance() {
    if (submissionRef.current || !order.nextStatus || (cash && !collected)) return
    submissionRef.current = true; setBusy(true); setFeedback(null)
    try {
      const updated = await bookingRequest('/agent/transition', {
        orderID: order.orderID, status: order.nextStatus, ...(order.transitionKey ? { key: order.transitionKey } : {}), ...(cash ? { codCollected: collected } : {}), ...(order.requiresCode ? { otp } : {})
      })
      onChange(updated)
      setCollected(false)
      setOtp('')
      setFeedback({ type: 'success', text: delivering && cash ? 'Delivery and cash collection recorded.' : `Shipment updated to ${statusLabel(updated.stage || updated.status).toLowerCase()}.` })
    } catch (error) { setFeedback({ type: 'error', text: error.message }) }
    finally { submissionRef.current = false; setBusy(false) }
  }
  return <article className={`${ui.card} ${ui.stack}`}>
    <div className={ui.head}><h2><ShipmentReference value={order.trackingReference} /></h2><StatusBadge status={order.stage || order.status} /></div>
    {order.logistics && <div className={ui.tight}>
      <strong>{legLabel(order.assignmentLeg || order.logistics.activeLeg)}</strong>
      <p>{order.assignmentMode === 'automatic' ? 'Automatic assignment' : 'Manual assignment'}
        {order.assignmentOutcome ? ` · ${order.assignmentOutcome}` : ''}</p>
      {order.active && !order.nextStatus &&
        <p className={ui.muted}>{['delivery_failed', 'return_requested'].includes(order.status) ? 'Keep custody while operations reviews the shipment.' : 'Waiting for the hub to confirm the physical handover.'}</p>}
      {order.active && order.fulfillment && !order.assignmentLeg?.startsWith('return_') && <p>Delivery attempt {order.fulfillment.attempt} of 2</p>}
      {[['From', order.from], ['To', order.to]].filter(([, stop]) => stop).map(([label, stop]) => <div key={label}>
        <strong>{label}{stop.name ? ` · ${stop.name}` : ''}</strong>
        <p>{addressText(stop)}</p>
        {stop.contact && <a href={`tel:${stop.contact.replace(/[^+0-9]/g, '')}`}>Call {stop.contact}</a>}
      </div>)}
      {order.to && <a href={`https://www.openstreetmap.org/search?query=${encodeURIComponent([order.to.address, order.to.city, order.to.pincode].join(', '))}`}
        target="_blank" rel="noreferrer">Open destination in OpenStreetMap</a>}
      {order.active && <PlannedRoute logistics={order.logistics} />}
    </div>}
    {order.stop && <div className={ui.tight}><div className={ui.actions}><MapPin size={17} aria-hidden /><h3>{order.status === 'confirmed' ? 'Pickup stop' : 'Delivery stop'}</h3></div>
      <p>{addressText(order.stop)}</p>
      <div><a className={`${ui.button} ${ui.secondary}`} href={`tel:${order.stop.contact.replace(/[^+0-9]/g, '')}`}>Call {order.stop.contact}</a></div>
    </div>}
    <div className={ui.actions}>{order.amountMinor != null && <strong>{formatINR(order.amountMinor)} · {payerText(order.payer)}</strong>}{order.paymentStatus && <StatusBadge status={displayedPayment(order.paymentStatus, order.status)} />}</div>
    {order.requiresCode && <Field label="Six-digit handover code" value={otp} inputMode="numeric" maxLength={6}
      autoComplete="off" onChange={(event) => setOtp(event.target.value.replace(/[^0-9]/g, ''))} />}
    {cash && <label className={`${ui.notice} ${ui.check}`}><input type="checkbox" checked={collected} onChange={(event) => setCollected(event.target.checked)} />I collected {formatINR(order.amountMinor)} in cash.</label>}
    {feedback && <Notice type={feedback.type}>{feedback.text}</Notice>}
    {order.nextStatus && !order.transfer && <div><Button disabled={busy || (cash && !collected) || (order.requiresCode && otp.length !== 6)} onClick={advance}>{busy ? 'Saving…' : (order.transitionKey && riderActions[order.nextStatus]) || `Mark ${statusLabel(order.nextStatus).toLowerCase()}`}</Button></div>}
    {order.transfer && !order.transfer.action && <Notice>Custody transfer pending. Wait for the other rider to confirm.</Notice>}
    {order.transfer?.action && <OperationForm title="Direct return custody transfer"
      confirm="I confirm the physical handover with the other rider at the recorded failed-delivery stop."
      submitLabel={order.transfer.action === 'release' ? 'Confirm release' : 'Confirm receipt'}
      onSave={async () => {
        const updated = await bookingRequest('/agent/return-transfer', {
          orderID: order.orderID, id: order.transfer.id, action: order.transfer.action
        })
        onChange(updated)
      }}>
      <p>Match the tracking reference to the parcel.</p>
    </OperationForm>}
    {order.canReportFailure && !failure &&
      <div><Button variant="secondary" onClick={() => setFailure(true)}>Record failed delivery</Button></div>}
    {failure && <OperationForm title="Record failed delivery" onClose={() => setFailure(false)}
      confirm="I attempted delivery at the recorded destination and still hold the parcel."
      submitLabel="Record failure" onSave={async (data) => {
        const updated = await bookingRequest('/agent/delivery-failure', { orderID: order.orderID,
          attempt: order.fulfillment.attempt, reason: data.get('reason'), notes: data.get('notes'), atStop: true })
        setFailure(false); setOtp(''); setCollected(false); onChange(updated)
      }}>
      <Field label="Failure reason" name="reason" options={Object.entries(failureLabels)} />
      <Field label="Notes (required for Other)" name="notes" maxLength={500} multiline />
    </OperationForm>}
  </article>
}

function Shipments() {
  const [searchParams, setSearchParams] = useSearchParams()
  const shipment = searchParams.get('shipment')
  const load = useCallback((signal) => collectPages((limit, offset, abort) =>
    bookingRequest(`/agent/shipments?limit=${limit}&offset=${offset}`, undefined, abort), signal), [])
  const resource = useResource(load, 'assignments', 12000)
  const [filter, setFilter] = useState('')
  const [view, setView] = useState('')
  const [page, setPage] = useState(0)
  const orders = resource.data?.records
  if (!orders) return <ResourceStatus resource={resource} loading="Loading assigned shipments…" />
  const visible = orders.filter((order) => {
    const active = order.active ?? !['cancelled', 'delivered'].includes(order.status)
    const match = { active, history: !active, failed: ['delivery_failed', 'reattempt_authorized', 'return_requested'].includes(order.status),
      returns: order.assignmentLeg?.startsWith('return_') }
    return (!shipment || shipment === order.orderID) && (!filter || order.status === filter) && (!view || match[view])
  })
  const pages = Math.max(1, Math.ceil(visible.length / 8))
  const current = Math.min(page, pages - 1)
  return <>
    {resource.data.bounded && <Notice>Summary uses the first 5,100 assigned shipments.</Notice>}
    <section className={ui.metrics} aria-label="Assignment totals">
      <Metric icon={ClipboardList} label="Assigned" value={orders.length} />
      <Metric icon={PackageOpen} label="Ready for pickup" value={orders.filter((order) => order.status === 'confirmed').length} />
      <Metric icon={Truck} label="Picked up or in transit" value={orders.filter((order) => ['picked', 'intransit'].includes(order.status)).length} />
      <Metric icon={CheckCircle2} label="Delivered" value={orders.filter((order) => order.status === 'delivered' && (!order.logistics || ['direct', 'last_mile'].includes(order.assignmentLeg))).length} />
    </section>
    {(orders.length > 0 || shipment) && <div className={`${ui.card} ${s.filters}`}><Field label="Filter by shipment status" value={filter}
      options={[[ '', 'All statuses' ], ...['confirmed', 'picked', 'intransit', 'at_origin', 'dispatched', 'intercity', 'at_destination', 'out_for_delivery', 'delivered', 'cancelled'].map((status) => [status, statusLabel(status)])]}
      onChange={(event) => { setFilter(event.target.value); setPage(0) }} />
      <Field label="Assignment history" value={view} options={[[ '', 'All assignments' ], [ 'active', 'Active assignments' ], [ 'history', 'Completed assignments' ], ['failed', 'Failed attempts'], ['returns', 'Returns']]}
        onChange={(event) => { setView(event.target.value); setPage(0) }} />
      <div><Button variant="secondary" onClick={() => {
        setFilter(''); setView(''); setPage(0)
        if (searchParams.size) setSearchParams({}, { replace: true })
      }}>Clear filters</Button></div>
    </div>}
    {visible.length ? <>
      <div className={s.twoCol}>{visible.slice(current * 8, current * 8 + 8).map((order) => <Assignment key={order.orderID} order={order}
        onChange={() => resource.retry()} />)}</div>
      {pages > 1 && <div className={s.pagination}><p role="status">Page {current + 1} of {pages}</p><div className={ui.actions}>
        <Button variant="secondary" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</Button>
        <Button variant="secondary" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>Next</Button>
      </div></div>}
    </> : <Empty title={orders.length ? 'No shipments match this status' : 'No assigned shipments'}>{orders.length ? 'Choose another status to see more assignments.' : 'Shipments appear here after assignment.'}</Empty>}
  </>
}
function Availability() {
  const load = useCallback((signal) => bookingRequest('/agent/availability', undefined, signal), [])
  const resource = useResource(load, 'availability', 12000)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (resource.data === null) return null
  if (!resource.data) return <ResourceStatus resource={resource} loading="Loading rider availability…" />
  const { online, count, capacity, available } = resource.data
  return <section className={`${ui.card} ${ui.tight}`} aria-label="Rider availability">
    <div className={ui.head}><div><h2>{online ? available ? 'Online · Available' : 'Online · Busy' : 'Offline'}</h2>
      <p>{count} of {capacity} assignment slots in use</p></div>
      <Button disabled={busy} aria-pressed={online} onClick={async () => {
        setBusy(true); setError('')
        try { await bookingRequest('/agent/availability', { online: !online }); resource.retry() }
        catch (error) { setError(error.message) }
        finally { setBusy(false) }
      }}>{online ? 'Go offline' : 'Go online'}</Button>
    </div>
    <Notice type="error">{error}</Notice>
  </section>
}

export default function AgentDashboard() {
  const { user } = useAuth()
  return <><header className={s.banner}><div><p className={ui.eyebrow}>Delivery workspace</p><h1>Assigned shipments</h1><p>Manage your assigned stops and record shipping cash at pickup or delivery.</p></div></header>
    {user.role === 'delivery agent' ? <><Availability /><Shipments /></> : <Notice type="error">Delivery agent access required.</Notice>}
  </>
}
