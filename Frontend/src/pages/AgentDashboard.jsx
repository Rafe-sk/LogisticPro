import { useCallback, useRef, useState } from 'react'
import { CheckCircle2, ClipboardList, MapPin, PackageOpen, Truck } from 'lucide-react'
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
  async function advance() {
    if (submissionRef.current || !order.nextStatus || (delivering && !collected)) return
    submissionRef.current = true; setBusy(true); setFeedback(null)
    try {
      const updated = await bookingRequest('/agent/transition', {
        orderID: order.orderID, status: order.nextStatus, ...(delivering ? { codCollected: collected } : {})
      })
      onChange(updated)
      setCollected(false)
      setFeedback({ type: 'success', text: delivering ? 'Delivery and cash collection recorded.' : `Shipment updated to ${statusLabel(updated.status).toLowerCase()}.` })
    } catch (error) { setFeedback({ type: 'error', text: error.message }) }
    finally { submissionRef.current = false; setBusy(false) }
  }
  return <article className={`${ui.card} ${ui.stack}`}>
    <div className={ui.head}><h2><ShipmentReference value={order.trackingReference} /></h2><StatusBadge status={order.status} /></div>
    {order.stop && <div className={ui.tight}><div className={ui.actions}><MapPin size={17} aria-hidden /><h3>{order.status === 'confirmed' ? 'Pickup stop' : 'Delivery stop'}</h3></div>
      <p>{order.stop.address}, {order.stop.city}, {order.stop.state} {order.stop.pincode}</p>
      <div><a className={`${ui.button} ${ui.secondary}`} href={`tel:${order.stop.contact.replace(/[^+0-9]/g, '')}`}>Call {order.stop.contact}</a></div>
    </div>}
    <div className={ui.actions}>{order.amountMinor != null && <strong>{formatINR(order.amountMinor)}</strong>}<StatusBadge status={order.paymentStatus} /></div>
    {delivering && <label className={`${ui.notice} ${ui.check}`}><input type="checkbox" checked={collected} onChange={(event) => setCollected(event.target.checked)} />I collected {formatINR(order.amountMinor)} in cash.</label>}
    {feedback && <Notice type={feedback.type}>{feedback.text}</Notice>}
    {order.nextStatus && <div><Button disabled={busy || (delivering && !collected)} onClick={advance}>{busy ? 'Saving…' : `Mark ${statusLabel(order.nextStatus).toLowerCase()}`}</Button></div>}
  </article>
}

function Shipments() {
  const load = useCallback((signal) => collectPages((limit, offset, abort) =>
    bookingRequest(`/agent/shipments?limit=${limit}&offset=${offset}`, undefined, abort), signal), [])
  const resource = useResource(load, 'assignments')
  const [updates, setUpdates] = useState({})
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(0)
  const orders = resource.data?.records.map((order) => updates[order.orderID] || order)
  if (!orders) return <ResourceStatus resource={resource} loading="Loading assigned shipments…" />
  const visible = filter ? orders.filter((order) => order.status === filter) : orders
  const pages = Math.max(1, Math.ceil(visible.length / 8))
  const current = Math.min(page, pages - 1)
  return <>
    {resource.data.bounded && <Notice>Summary uses the first 5,100 assigned shipments.</Notice>}
    <section className={ui.metrics} aria-label="Assignment totals">
      <Metric icon={ClipboardList} label="Assigned" value={orders.length} />
      <Metric icon={PackageOpen} label="Ready for pickup" value={orders.filter((order) => order.status === 'confirmed').length} />
      <Metric icon={Truck} label="Picked up or in transit" value={orders.filter((order) => ['picked', 'intransit'].includes(order.status)).length} />
      <Metric icon={CheckCircle2} label="Delivered" value={orders.filter((order) => order.status === 'delivered').length} />
    </section>
    {orders.length > 0 && <div className={`${ui.card} ${s.filters}`}><Field label="Filter by shipment status" value={filter}
      options={[[ '', 'All statuses' ], ...['confirmed', 'picked', 'intransit', 'delivered', 'cancelled'].map((status) => [status, statusLabel(status)])]}
      onChange={(event) => { setFilter(event.target.value); setPage(0) }} /></div>}
    {visible.length ? <>
      <div className={s.twoCol}>{visible.slice(current * 8, current * 8 + 8).map((order) => <Assignment key={order.orderID} order={order}
        onChange={(updated) => setUpdates((existing) => ({ ...existing, [updated.orderID]: updated }))} />)}</div>
      {pages > 1 && <div className={s.pagination}><p role="status">Page {current + 1} of {pages}</p><div className={ui.actions}>
        <Button variant="secondary" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</Button>
        <Button variant="secondary" disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>Next</Button>
      </div></div>}
    </> : <Empty title={orders.length ? 'No shipments match this status' : 'No assigned shipments'}>{orders.length ? 'Choose another status to see more assignments.' : 'Shipments appear here after assignment.'}</Empty>}
  </>
}
export default function AgentDashboard() {
  const { user } = useAuth()
  return <><header className={s.banner}><div><p className={ui.eyebrow}>Delivery workspace</p><h1>Assigned shipments</h1><p>Manage your assigned stops and record cash collection on delivery.</p></div></header>
    {user.role === 'delivery agent' ? <Shipments /> : <Notice type="error">Delivery agent access required.</Notice>}
  </>
}
