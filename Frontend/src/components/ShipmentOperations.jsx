import { failureLabels } from '../logistics.js'
import { useState } from 'react'
import { bookingRequest, formatINR } from '../booking.js'
import { Button, Notice, RecordedTime } from './UI.jsx'
import ui from './UI.module.css'

const documentLabels = { label: 'Shipping label', booking: 'Booking receipt', cash: 'Cash receipt',
  delivery: 'Proof of delivery', return: 'Proof of return' }
export function Documents({ orderID, documents }) {
  if (!documents?.length) return null
  return <div className={ui.actions} aria-label="Shipment documents">
    {documents.map((type) => <a className={`${ui.button} ${ui.secondary}`} key={type}
      href={`/api/order/documents/${encodeURIComponent(orderID)}/${type}`}>{documentLabels[type]} (PDF)</a>)}
  </div>
}

export function PriceLines({ price }) {
  const detail = price.breakdown
  const lines = [
    ['Base shipment', price.baseMinor], [detail ? `Additional distance (${detail.additionalMeters / 1000} km × ${formatINR(detail.perKmMinor)}/km)` : 'Additional road distance', price.distanceMinor],
    [detail ? `Additional weight (${detail.additionalGrams / 1000} kg × ${formatINR(detail.perKgMinor)}/kg)` : 'Additional weight', price.weightMinor], ['Hub handling', price.hubMinor],
    ['Cash handling', price.codMinor], ['Minimum charge adjustment', price.minimumAdjustmentMinor]
  ]
  return <dl className={ui.rows}>
    {detail && <><div><dt>Included weight</dt><dd>{detail.includedGrams / 1000} kg</dd></div>
      <div><dt>Included road distance</dt><dd>{detail.includedMeters / 1000} km</dd></div></>}
    {lines.filter(([, amount]) => amount !== undefined && amount > 0).map(([label, amount]) =>
      <div key={label}><dt>{label}</dt><dd>{formatINR(amount)}</dd></div>)}
    <div><dt>Total shipping charge</dt><dd><strong>{formatINR(price.amountMinor)}</strong></dd></div>
  </dl>
}

export function ParcelWeights({ price }) {
  if (!price?.measurements) return null
  return <dl className={ui.rows}>
    <div><dt>Actual weight</dt><dd>{price.measurements.weight} kg</dd></div>
    <div><dt>Dimensions</dt><dd>{price.measurements.length} × {price.measurements.breadth} × {price.measurements.height} cm</dd></div>
    <div><dt>Volumetric weight</dt><dd>{price.volumetricKg.toFixed(3)} kg</dd></div>
    <div><dt>Chargeable weight</dt><dd>{price.chargeableKg.toFixed(3)} kg</dd></div>
    <div><dt>Billed weight</dt><dd>{price.billableKg} kg</dd></div>
  </dl>
}

export function FailureHistory({ failures = [] }) {
  if (!failures.length) return null
  return <ol>{failures.map((failure) => <li key={failure.at}>
    Attempt {failure.attempt} · {failureLabels[failure.reason]} · <RecordedTime value={failure.at} />
    {failure.notes && <p>{failure.notes}</p>}
  </li>)}</ol>
}

export function HandoverCode({ orderID, purpose, attempt }) {
  const [code, setCode] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return <section className={`${ui.card} ${ui.tight}`}>
    <h2>{purpose === 'return' ? 'Return handover code' : 'Delivery handover code'}</h2>
    <p>{purpose === 'return' ? 'Share this code with the sender for the return handover.' :
      `Attempt ${attempt}. Share this code privately with the intended recipient.`}</p>
    {code && <p role="status"><strong>{code.code}</strong> · Expires <RecordedTime value={code.expiresAt} /></p>}
    <Notice type="error">{error}</Notice>
    <div><Button disabled={busy} onClick={async () => {
      setBusy(true); setError('')
      try { setCode(await bookingRequest('/order/handover-code', { orderID })) }
      catch (error) { setError(error.message) }
      finally { setBusy(false) }
    }}>{busy ? 'Issuing…' : code ? 'Issue a new code' : 'Get handover code'}</Button></div>
  </section>
}
