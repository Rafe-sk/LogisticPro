import { Fragment, useId, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Copy, Eye, EyeOff, PackageOpen } from 'lucide-react'
import { statusLabel } from '../booking.js'
import s from './UI.module.css'

export function Button({ variant, className = '', children, buttonRef, ...props }) {
  return <button ref={buttonRef} type="button" className={`${s.button} ${s[variant] || ''} ${className}`} {...props}>{children}</button>
}
export function ButtonLink({ variant, className = '', children, ...props }) {
  return <Link className={`${s.button} ${s[variant] || ''} ${className}`} {...props}>{children}</Link>
}
export function Field({ label, id: requested, hint, multiline, options, full, ...props }) {
  const generatedId = useId()
  const id = requested || generatedId
  const shared = { id, className: s.input, 'aria-describedby': hint ? `${id}-hint` : undefined, ...props }
  return <div className={`${s.field} ${full ? s.full : ''}`}>
    <label htmlFor={id}>{label}{props.required ? ' *' : ''}</label>
    {options ? <select {...shared}>{options.map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select>
      : multiline ? <textarea rows={3} {...shared} /> : <input {...shared} />}
    {hint && <small id={`${id}-hint`}>{hint}</small>}
  </div>
}
export function PasswordField({ label = 'Password', id: requested, hint, ...props }) {
  const generatedId = useId()
  const id = requested || generatedId
  const [visible, setVisible] = useState(false)
  return <div className={s.field}>
    <label htmlFor={id}>{label}</label>
    <div className={s.password}>
      <input id={id} className={s.input} type={visible ? 'text' : 'password'} required aria-describedby={hint ? `${id}-hint` : undefined} {...props} />
      <button type="button" onClick={() => setVisible(!visible)} aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`} aria-pressed={visible}>
        {visible ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
      </button>
    </div>
    {hint && <small id={`${id}-hint`}>{hint}</small>}
  </div>
}
export function Notice({ type, children }) {
  if (!children) return null
  return <div className={`${s.notice} ${s[type] || ''}`} role={type === 'error' ? 'alert' : 'status'}>{children}</div>
}
const tone = { pickup_travelling: 'Blue', pickup_arrived: 'Blue', origin_travelling: 'Blue',
  hub_arrived: 'Blue', hub_receipt_requested: 'Amber', hub_dispatch_ready: 'Amber', delivery_arrived: 'Blue',
  return_hub_travelling: 'Return', sender_arrived: 'Return', draft: 'Amber', created: '', pending: 'Amber', confirmed: 'Blue', picked: 'Blue', intransit: 'Blue', at_origin: 'Blue', dispatched: 'Blue', intercity: 'Blue', at_destination: 'Blue', out_for_delivery: 'Blue', delivered: 'Green', collected: 'Green', delivery_failed: 'Red', reattempt_authorized: 'Amber',
  return_requested: 'Return', return_in_progress: 'Return', return_in_transit: 'Return',
  returning_to_sender: 'Return', returned: 'Return', return_uncollected: 'Return' }
export function StatusBadge({ status }) {
  return <span className={`${s.badge} ${s['badge' + (tone[status] || '')] || ''}`}>{status ? statusLabel(status) : '—'}</span>
}
const eventTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
export function RecordedTime({ value }) {
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) return 'Timestamp unavailable'
  return <time dateTime={value}>{eventTime.format(timestamp)}</time>
}
export function ShipmentReference({ value, to }) {
  const text = Array.from(value.matchAll(/[\s\S]{1,8}/gu), ({ 0: part, index: offset }) =>
    <Fragment key={offset}>{offset > 0 && <wbr />}<span className={s.refGroup}>{part}</span></Fragment>)
  return to
    ? <Link className={s.ref} to={to} aria-label={value}>{text}</Link>
    : <code className={s.ref}>{text}</code>
}

export function CopyReference({ value, to }) {
  const [message, setMessage] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setMessage('Tracking reference copied.')
    } catch {
      setMessage('Select the tracking reference to copy it manually.')
    }
  }
  return <div className={s.copyLine}>
    <ShipmentReference value={value} to={to} />
    <Button variant="secondary" onClick={copy}>{message.startsWith('Tracking') ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />} Copy reference</Button>
    {message && <span role="status" className={s.feedback}>{message}</span>}
  </div>
}
export function Empty({ title, children, action, heading: Heading = 'h2' }) {
  return <div className={`${s.card} ${s.empty}`}><PackageOpen size={30} aria-hidden /><Heading>{title}</Heading>{children && <p>{children}</p>}{action}</div>
}
export function Metric({ icon: Icon, label, value }) {
  return <div className={`${s.card} ${s.metric}`}><span className={s.metricIcon}><Icon size={20} aria-hidden /></span><div><div className={s.metricNum}>{value}</div><div className={s.metricLabel}>{label}</div></div></div>
}
export function ConfirmDialog({ title, children, onClose, onConfirm, confirmLabel, cancelLabel = 'Keep shipment' }) {
  const ref = useRef(null)
  const id = useId()
  useEffect(() => {
    const dialog = ref.current
    const previous = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (previous?.isConnected) previous.focus()
    }
  }, [])
  return <dialog ref={ref} className={`${s.card} ${s.dialog}`} aria-labelledby={id}
    onCancel={(event) => { event.preventDefault(); onClose() }}>
    <div className={s.stack}>
      <h2 id={id}>{title}</h2><p>{children}</p>
      <div className={s.actions}>
        <Button variant="secondary" onClick={onClose}>{cancelLabel}</Button>
        <Button variant="danger" onClick={onConfirm}>{confirmLabel}</Button>
      </div>
    </div>
  </dialog>
}
