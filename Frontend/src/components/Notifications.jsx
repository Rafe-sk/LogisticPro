import { Bell, X } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { bookingRequest, orderDetailsPath } from '../booking.js'
import { useResource } from '../useResource.js'
import { Button, ConfirmDialog, Empty, Notice, RecordedTime } from './UI.jsx'
import ResourceStatus from './ResourceStatus.jsx'
import ui from './UI.module.css'
import s from './Notifications.module.css'

const refreshEvent = 'lp:notifications-refresh'

function destination(role, item) {
  const q = new URLSearchParams({ q: item.reference })
  if (role === 'user') return orderDetailsPath(item.orderID)
  if (role === 'delivery agent') return '/agent?' + new URLSearchParams({ shipment: item.orderID })
  if (role === 'hub manager') return '/hub?' + new URLSearchParams({ hub: item.hub || '', q: item.reference,
    tab: item.type === 'hub_receipt_requested' ? 'receive' : 'dispatch' })
  return (item.type === 'delivery_failed' ? '/admin/failed?' : '/admin/returns?') + q
}

function Inbox({ user, close, resource, offset, setOffset, panelId, closeRef, onClear }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [clearBefore, setClearBefore] = useState(null)
  const saveGuardRef = useRef(false)
  async function clear() {
    if (saveGuardRef.current) return
    saveGuardRef.current = true
    const cutoff = clearBefore
    setClearBefore(null)
    closeRef.current?.focus()
    setBusy(true); setError('')
    try {
      const data = await bookingRequest('/notifications/clear-all', { clearBefore: cutoff })
      onClear(data)
    } catch (error) { setError(error.message) }
    finally { saveGuardRef.current = false; setBusy(false) }
  }
  async function mark(path) {
    setBusy(true); setError('')
    try {
      await bookingRequest('/notifications/' + path, {})
      resource.retry()
    } catch (error) { setError(error.message) }
    finally { setBusy(false) }
  }
  return <section className={s.panel} id={panelId} aria-label="Notifications">
    <div className={ui.head}><h2>Notifications</h2>
      <Button buttonRef={closeRef} variant="secondary" aria-label="Close notifications" onClick={close}><X size={17} aria-hidden /></Button>
    </div>
    <div className={ui.actions}><Button variant="secondary" disabled={busy || !resource.data?.unread}
      onClick={() => void mark('read-all')}>Mark all as read</Button>
      <Button variant="secondary" disabled={busy || !resource.data?.clearBefore || (!offset && !resource.data.items.length)}
        onClick={() => setClearBefore(resource.data.clearBefore)}>Clear all</Button>
    </div>
    {clearBefore && <ConfirmDialog title="Clear all notifications?" confirmLabel="Clear all" cancelLabel="Keep notifications"
      onClose={() => setClearBefore(null)} onConfirm={() => void clear()}>
      This dismisses existing notifications from your inbox. New notifications will still appear.
    </ConfirmDialog>}
    {busy && <p role="status" className={ui.muted}>Updating notifications…</p>}
    <ResourceStatus resource={resource} loading="Loading notifications…" />
    <Notice type="error">{error}</Notice>
    {resource.data && (resource.data.items.length ? <ul className={s.items}>{resource.data.items.map((item) =>
      <li key={item._id} className={s.item} data-unread={!item.readAt}>
        <div><strong>{item.title}</strong><span className={s.state}>{item.readAt ? 'Read' : 'Unread'}</span></div>
        <p>{item.message}</p>
        <small className={ui.muted}><RecordedTime value={item.createdAt} /></small>
        <div className={ui.actions}>
          <Link to={destination(user.role, item)} onClick={close}>View shipment</Link>
          {!item.readAt && <Button variant="secondary" disabled={busy} onClick={() => void mark(item._id + '/read')}>Mark as read</Button>}
        </div>
      </li>)}</ul> : <Empty title="You have no notifications." heading="h3">New shipment updates will appear here.</Empty>)}
    {resource.data && (offset > 0 || resource.data.more) && <div className={ui.actions}>
      <Button variant="secondary" disabled={busy || !offset} onClick={() => setOffset(offset - 10)}>Previous</Button>
      <Button variant="secondary" disabled={busy || !resource.data.more} onClick={() => setOffset(offset + 10)}>Next</Button>
    </div>}
  </section>
}

export default function Notifications({ user }) {
  const [open, setOpen] = useState(false)
  const [offset, setOffset] = useState(0)
  const triggerRef = useRef(null)
  const closeButtonRef = useRef(null)
  const rootRef = useRef(null)
  const id = useId()
  const load = useCallback((signal) => bookingRequest(open ? '/notifications?limit=10&offset=' + offset :
    '/notifications/unread', undefined, signal), [open, offset])
  const resource = useResource(load, user.userid, 20000)
  const retry = resource.retry
  const close = useCallback(() => { setOpen(false); triggerRef.current?.focus() }, [])
  useEffect(() => {
    window.addEventListener(refreshEvent, retry)
    return () => window.removeEventListener(refreshEvent, retry)
  }, [retry])
  useEffect(() => {
    if (!open) return
    closeButtonRef.current?.focus()
    function escape(event) { if (event.key === 'Escape' && !event.target.closest?.('dialog[open]')) close() }
    function outside(event) { if (!rootRef.current?.contains(event.target)) setOpen(false) }
    document.addEventListener('keydown', escape)
    document.addEventListener('pointerdown', outside)
    return () => {
      document.removeEventListener('keydown', escape)
      document.removeEventListener('pointerdown', outside)
    }
  }, [open, close])
  const unread = resource.lastData?.unread
  const inbox = resource.acknowledged && !offset ? { ...resource, data: resource.lastData, loading: false } : resource
  function clearedInbox(data) {
    setOffset(0)
    resource.refreshWith(data)
  }
  return <div className={s.root} ref={rootRef}>
    <Button buttonRef={triggerRef} variant="secondary" aria-label={unread === undefined ? 'Notifications' : `Notifications (${unread} unread)`}
      aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => { setOffset(0); setOpen(!open) }}>
      <Bell size={18} aria-hidden />
      {!!unread && <span className={s.count} aria-hidden>{unread > 99 ? '99+' : unread}</span>}
    </Button>
    {open && <Inbox user={user} close={close} resource={inbox} offset={offset} setOffset={setOffset} onClear={clearedInbox} panelId={id} closeRef={closeButtonRef} />}
  </div>
}
