import Appearance from '../components/Appearance.jsx'
import { useCallback, useState } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import { Boxes, CheckCircle2, FilePenLine, Truck, XCircle } from 'lucide-react'
import { restoreSession, useAuth } from '../auth.js'
import { bookingPath, bookingRequest, formatINR, orderDetailsPath, statusLabel } from '../booking.js'
import { loadAddresses, loadOrders, queryWorkspace } from '../workspaceData.js'
import { useResource } from '../useResource.js'
import CreateShipment from '../components/CreateShipment.jsx'
import ResourceStatus from '../components/ResourceStatus.jsx'
import AddressFields from '../components/AddressFields.jsx'
import { assignmentLabel, roleLabel, shipmentType } from '../logistics.js'
import { addressText, displayedPayment } from '../display.js'
import { Button, ButtonLink, Empty, Field, Metric, Notice, ShipmentReference, StatusBadge } from '../components/UI.jsx'
import ui from '../components/UI.module.css'
import s from './WorkspacePages.module.css'

function useOrders() {
  const { user } = useAuth()
  const load = useCallback((signal) => loadOrders(user.userid, signal), [user.userid])
  return useResource(load, user.userid)
}

function OrderRows({ orders }) {
  return <div className={s.table}>
    <div className={s.tableHead} aria-hidden="true"><span>Shipment</span><span>Shipment status</span><span>Payment</span><span /></div>
    {orders.map((order) => <article className={s.row} key={order.orderId} aria-label={`Shipment ${order.orderId}`}>
      <div><ShipmentReference to={orderDetailsPath(order.orderId)} value={order.trackingReference || order.orderId} /><small>{order.date || 'Date unavailable'}</small></div>
      <div><StatusBadge status={order.stage || order.status} />{order.shipmentType && <p>{shipmentType(order.shipmentType)}
        {order.shipmentType === 'direct' && order.assignmentState === 'pending' ? ` · ${assignmentLabel('pending')}` : ''}</p>}</div>
      <div>{order.amountMinor != null ? <strong>{formatINR(order.amountMinor)}</strong> : <span className={ui.muted}>No COD charge</span>}
        {order.paymentStatus && <small>{statusLabel(displayedPayment(order.paymentStatus, order.status))}</small>}</div>
      <ButtonLink className={s.rowButton} variant="secondary" to={order.nextStep ? bookingPath(order.nextStep, order.orderId) : orderDetailsPath(order.orderId)}>
        {order.nextStep ? 'Continue draft' : 'View details'}
      </ButtonLink>
    </article>)}
  </div>
}

export function Dashboard() {
  const { user } = useAuth()
  const resource = useOrders()
  const orders = resource.data?.records
  const draft = orders?.find((order) => order.nextStep)
  return <>
    <header className={s.banner}><div><p className={ui.eyebrow}>Customer workspace</p><h1>{user.name ? `Welcome, ${user.name.split(' ')[0]}` : 'Your shipment overview'}</h1>
      <p>Manage your drafts, bookings and delivery updates.</p></div><div className={ui.actions}><CreateShipment id="dashboard-create-order" />{draft && <ButtonLink variant="secondary" to={bookingPath(draft.nextStep, draft.orderId)}>Continue draft</ButtonLink>}</div></header>
    <ResourceStatus resource={resource} loading="Loading shipment overview…" />
    {orders && <>
      {resource.data.bounded && <Notice>Overview uses the first 5,100 available shipments.</Notice>}
      <section className={`${ui.metrics} ${resource.data.bounded ? '' : s.customerMetrics}`} aria-label="Shipment totals">
        <Metric icon={Boxes} label="Total records" value={orders.length} />
        {!resource.data.bounded && <Metric icon={Truck} label="Active shipments" value={orders.filter((order) =>
          !['created', 'draft', 'delivered', 'returned', 'cancelled'].includes(order.status)).length} />}
        <Metric icon={FilePenLine} label="Active drafts" value={orders.filter((order) => order.nextStep).length} />
        <Metric icon={CheckCircle2} label="Delivered" value={orders.filter((order) => order.status === 'delivered').length} />
        <Metric icon={XCircle} label="Cancelled" value={orders.filter((order) => order.status === 'cancelled').length} />
      </section>
      {orders.length ? <section className={`${ui.card} ${s.panel}`}><div className={s.panelHead}><h2>Recent shipments</h2><Link to="/orders">View all shipments</Link></div><OrderRows orders={orders.slice(0, 5)} /></section>
        : <Empty title="No shipments yet">Your drafts and confirmed shipments will appear here.</Empty>}
    </>}
  </>
}

const states = ['draft', 'confirmed', 'picked', 'intransit', 'at_origin', 'dispatched', 'intercity', 'at_destination', 'out_for_delivery', 'delivery_failed', 'reattempt_authorized', 'return_requested', 'return_in_progress', 'return_in_transit', 'returning_to_sender', 'returned', 'delivered', 'cancelled', 'created']
export function Orders() {
  const [params, setParams] = useSearchParams()
  const resource = useOrders()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(0)
  const orders = resource.data?.records
  const needle = search.trim().toLowerCase()
  const shown = orders?.filter((order) => (!status || order.status === status) &&
    (!needle || [order.orderId, order.trackingReference].some((value) => value?.toLowerCase().includes(needle))))
  const pages = Math.max(1, Math.ceil((shown?.length || 0) / 8))
  const visiblePage = Math.min(page, pages - 1)
  return <>
    <header className={ui.head}><div><h1>Shipments</h1><p>Find an order, continue a draft or review a delivery.</p></div><CreateShipment /></header>
    {orders?.length > 0 && <div className={`${ui.card} ${s.filters}`}>
      <Field label="Search shipments" placeholder="Order ID or tracking reference" type="search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(0) }} />
      <Field label="Shipment status" value={status} options={[[ '', 'All statuses' ], ...states.map((value) => [value, statusLabel(value)])]}
        onChange={(event) => { setStatus(event.target.value); setPage(0) }} />
      <div><Button variant="secondary" onClick={() => {
        setSearch(''); setStatus(''); setPage(0)
        if (params.size) setParams({}, { replace: true })
      }}>Clear filters</Button></div>
    </div>}
    <ResourceStatus resource={resource} loading="Loading your shipments…" />
    {resource.data?.bounded && <Notice>Search and filters use the first 5,100 available shipments.</Notice>}
    {shown && (shown.length ? <>
      <section className={`${ui.card} ${s.panel}`} aria-label="Shipment results"><OrderRows orders={shown.slice(visiblePage * 8, visiblePage * 8 + 8)} /></section>
      <div className={s.pagination}>
        <p role="status">Page {visiblePage + 1} of {pages} · {shown.length} results</p>{pages > 1 && <div className={ui.actions}>
          <Button variant="secondary" disabled={visiblePage === 0} onClick={() => setPage(visiblePage - 1)}>Previous</Button>
          <Button variant="secondary" disabled={visiblePage + 1 >= pages} onClick={() => setPage(visiblePage + 1)}>Next</Button>
        </div>}
      </div>
    </> : <Empty title={orders.length ? 'No matching shipments' : 'No shipments yet'}>{orders.length ? 'Try a different reference or status.' : 'Create a shipment to start a draft.'}</Empty>)}
  </>
}

function ProfileEditor({ profile, user }) {
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const data = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true); setError(''); setSaved(false)
    try { await bookingRequest('/user/create', data); await restoreSession(); setSaved(true) }
    catch (error) { setError(error.message) }
    finally { setBusy(false) }
  }
  return <form className={`${ui.card} ${ui.stack}`} onSubmit={submit}>
    <h2>Profile information</h2>
    <div className={ui.fieldGrid}>
      <Field label="Full name" name="name" defaultValue={profile.name || ''} autoComplete="name" />
      <Field label="Phone number" name="phone" type="tel" defaultValue={profile.phone || ''} autoComplete="tel" />
      <Field label="Email address" value={user.email} readOnly />
      <Field label="Account role" value={roleLabel(user.role)} readOnly />
      <Field label="Street address" name="address" defaultValue={profile.address || ''} autoComplete="street-address" multiline full />
      <Field label="City" name="city" defaultValue={profile.city || ''} autoComplete="address-level2" />
      <Field label="Postal code" name="pincode" inputMode="numeric" pattern="[0-9]{6}" defaultValue={profile.pincode || ''} autoComplete="postal-code" />
      <Field label="State" name="state" defaultValue={profile.state || ''} autoComplete="address-level1" />
    </div>
    <Notice type="error">{error}</Notice>
    {saved && <Notice type="success">Profile saved.</Notice>}
    <div className={ui.actions}><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</Button><Link to="/forgot-password">Reset password</Link></div>
  </form>
}

export function Profile() {
  const { user } = useAuth()
  const load = useCallback(async (signal) => {
    const data = await queryWorkspace('query Account($email:String!) { getUserByEmail(email:$email) { name phone address city pincode state } }', { email: user.email }, signal)
    return data.getUserByEmail || {}
  }, [user.email])
  const resource = useResource(load, user.email)
  return <><header className={ui.head}><div><h1>Account settings</h1><Appearance /><p>Manage profile and contact details.</p></div></header>
    <ResourceStatus resource={resource} loading="Loading profile…" />
    {resource.data && <ProfileEditor key={user.email} user={user} profile={resource.data} />}</>
}

function SavedEditor({ entry, onClose, onSaved }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const address = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true); setError('')
    try { await bookingRequest('/address/saved/update', { addressId: entry.addressId, address }); onSaved() }
    catch (error) { setError(error.message) }
    finally { setBusy(false) }
  }
  return <form className={`${ui.card} ${ui.stack}`} onSubmit={submit}>
    <h2>Edit {entry.kind} address</h2><AddressFields kind={entry.kind} defaults={entry.address} prefix="saved" />
    <Notice type="error">{error}</Notice><div className={ui.actions}><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save address'}</Button><Button variant="secondary" onClick={onClose}>Cancel</Button></div>
  </form>
}

export function Addresses() {
  const [kind, setKind] = useState('pickup')
  const [edit, setEdit] = useState(null)
  const [saved, setSaved] = useState(false)
  const load = useCallback((signal) => loadAddresses(kind, signal), [kind])
  const resource = useResource(load, kind)
  return <>
    <header className={ui.head}><div><h1>Saved addresses</h1><p>Reuse these locations when you book a new shipment.</p></div><CreateShipment /></header>
    <div className={s.addressTab} role="group" aria-label="Address type">
      {['pickup', 'delivery'].map((item) => <Button key={item} variant={kind === item ? undefined : 'secondary'} aria-pressed={kind === item}
        onClick={() => { setKind(item); setEdit(null); setSaved(false) }}>{item === 'pickup' ? 'Pickup addresses' : 'Delivery addresses'}</Button>)}
    </div>
    {saved && <Notice type="success">Saved address updated.</Notice>}
    {edit && <SavedEditor key={edit.addressId} entry={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); setSaved(true); resource.retry() }} />}
    <ResourceStatus resource={resource} loading="Loading saved addresses…" />
    {resource.data?.bounded && <Notice>Displaying the first 5,100 saved addresses.</Notice>}
    {resource.data && (resource.data.records.length ? <div className={s.twoCol}>{resource.data.records.map((entry) => <article className={`${ui.card} ${ui.tight}`} key={entry.addressId}>
      <h2>{entry.address.senderName || entry.address.recipientName || entry.address.city}</h2>
      <p>{addressText(entry.address)}</p>
      <p className={ui.muted}>{entry.address.contact} · {entry.address.addressType}</p>
      <div><Button variant="secondary" onClick={() => { setEdit(entry); setSaved(false) }}>Edit address</Button></div>
    </article>)}</div> : <Empty title={`No saved ${kind} addresses`}>Select “Save to address book” when entering an address in the booking wizard.</Empty>)}
  </>
}
