import { useCallback, useRef, useState } from 'react'
import { CheckCircle2, ClipboardList, MapPin, PackageOpen, Truck } from 'lucide-react'
import { legLabel } from '../logistics.js'
import PlannedRoute from '../components/PlannedRoute.jsx'
import { useAuth } from '../auth.js'
import { bookingRequest, formatINR, statusLabel } from '../booking.js'
import { collectPages } from '../workspaceData.js'
import { useResource } from '../useResource.js'
import { Button, Empty, Field, Metric, Notice, ShipmentReference, StatusBadge } from '../components/UI.jsx'
import ResourceStatus from '../components/ResourceStatus.jsx'
import ui from '../components/UI.module.css'
import s from './WorkspacePages.module.css'

function Assignment({ order, onChange }) {
  const [collected, setCollected] = useState(false)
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
        orderID: order.orderID, status: order.nextStatus, ...(cash ? { codCollected: collected } : {})
      })
      onChange(updated)
      setCollected(false)
      setFeedback({ type: 'success', text: delivering && cash ? 'Delivery and cash collection recorded.' : `Shipment updated to ${statusLabel(updated.status).toLowerCase()}.` })
    } catch (error) { setFeedback({ type: 'error', text: error.message }) }
    finally { submissionRef.current = false; setBusy(false) }
  }
  return <article className={`${ui.card} ${ui.stack}`}>
    <div className={ui.head}><h2><ShipmentReference value={order.trackingReference} /></h2><StatusBadge status={order.status} /></div>
    {order.logistics && <div className={ui.tight}>
      <strong>{legLabel(order.assignmentLeg || order.logistics.activeLeg)}</strong>
      <p>{order.assignmentMode === 'automatic' ? 'Automatic assignment' : 'Manual assignment'}
        {order.assignmentOutcome ? ` · ${order.assignmentOutcome}` : ''}</p>
      {order.active && !order.nextStatus && <p className={ui.muted}>Waiting for the hub to record the handover.</p>}
      {[['From', order.from], ['To', order.to]].filter(([, stop]) => stop).map(([label, stop]) => <div key={label}>
        <strong>{label}{stop.name ? ` · ${stop.name}` : ''}</strong>
        <p>{stop.address}, {stop.city}, {stop.state} {stop.pincode}</p>
        {stop.contact && <a href={`tel:${stop.contact.replace(/[^+0-9]/g, '')}`}>Call {stop.contact}</a>}
      </div>)}
      {order.active && <PlannedRoute logistics={order.logistics} />}
    </div>}
    {order.stop && <div className={ui.tight}><div className={ui.actions}><MapPin size={17} aria-hidden /><h3>{order.status === 'confirmed' ? 'Pickup stop' : 'Delivery stop'}</h3></div>
      <p>{order.stop.address}, {order.stop.city}, {order.stop.state} {order.stop.pincode}</p>
      <div><a className={`${ui.button} ${ui.secondary}`} href={`tel:${order.stop.contact.replace(/[^+0-9]/g, '')}`}>Call {order.stop.contact}</a></div>
    </div>}
    <div className={ui.actions}>{order.amountMinor != null && <strong>{formatINR(order.amountMinor)}</strong>}{order.paymentStatus && <StatusBadge status={order.paymentStatus} />}</div>
    {cash && <label className={`${ui.notice} ${ui.check}`}><input type="checkbox" checked={collected} onChange={(event) => setCollected(event.target.checked)} />I collected {formatINR(order.amountMinor)} in cash.</label>}
    {feedback && <Notice type={feedback.type}>{feedback.text}</Notice>}
    {order.nextStatus && <div><Button disabled={busy || (cash && !collected)} onClick={advance}>{busy ? 'Saving…' : `Mark ${statusLabel(order.nextStatus).toLowerCase()}`}</Button></div>}
  </article>
}

function Shipments() {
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
    return (!filter || order.status === filter) && (!view || (view === 'active') === active)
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
    {orders.length > 0 && <div className={`${ui.card} ${s.filters}`}><Field label="Filter by shipment status" value={filter}
      options={[[ '', 'All statuses' ], ...['confirmed', 'picked', 'intransit', 'at_origin', 'dispatched', 'intercity', 'at_destination', 'out_for_delivery', 'delivered', 'cancelled'].map((status) => [status, statusLabel(status)])]}
      onChange={(event) => { setFilter(event.target.value); setPage(0) }} />
      <Field label="Assignment history" value={view} options={[[ '', 'All assignments' ], [ 'active', 'Active assignments' ], [ 'history', 'Past assignments' ]]}
        onChange={(event) => { setView(event.target.value); setPage(0) }} /></div>}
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
  return <><header className={s.banner}><div><p className={ui.eyebrow}>Delivery workspace</p><h1>Assigned shipments</h1><p>Manage your assigned stops and record cash collection on delivery.</p></div></header>
    {user.role === 'delivery agent' ? <><Availability /><Shipments /></> : <Notice type="error">Delivery agent access required.</Notice>}
  </>
}
