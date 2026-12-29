import { addressText, parcelLabel } from '../display.js'
import { Documents, ParcelWeights, PriceLines } from '../components/ShipmentOperations.jsx'
import { useCallback, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, CheckCircle2, Package, ShieldCheck } from 'lucide-react'
import { bookingPath, bookingRequest, formatINR, orderDetailsPath, trackingPath } from '../booking.js'
import { useResource } from '../useResource.js'
import { useAddressStage } from '../useAddressStage.js'
import PlannedRoute from '../components/PlannedRoute.jsx'
import AddressSearch from '../components/AddressSearch.jsx'
import { assignmentLabel, pendingMessage, roadEstimate, shipmentType, payerText } from '../logistics.js'
import AddressFields from '../components/AddressFields.jsx'
import StepProgress from '../components/StepProgress.jsx'
import SavedAddressPicker from '../components/SavedAddressPicker.jsx'
import { Button, ButtonLink, CopyReference, Field, Notice, ShipmentReference } from '../components/UI.jsx'
import ResourceStatus from '../components/ResourceStatus.jsx'
import ui from '../components/UI.module.css'
import s from './Booking.module.css'

function Wizard({ step, order, title, intro, children }) {
  return <section className={s.wizard} aria-label="Shipment booking">
    <header className={ui.head}><div><p className={ui.eyebrow}>Shipment booking</p><h1>{title}</h1><p>{intro}</p></div></header>
    <StepProgress step={step} orderID={order.orderID} />
    <div className={s.columns}>
      {children}
      <aside className={`${ui.card} ${ui.stack} ${s.summary}`}>
        <div className={ui.tight}><Package size={22} aria-hidden /><h2>Shipment summary</h2></div>
        <dl className={ui.rows}>
          <div><dt>Order ID</dt><dd><ShipmentReference value={order.orderID} /></dd></div>
          <div><dt>Pickup</dt><dd>{order.pickup ? `${order.pickup.city} ${order.pickup.pincode}` : 'Not added'}</dd></div>
          <div><dt>Delivery</dt><dd>{order.delivery ? `${order.delivery.city} ${order.delivery.pincode}` : 'Not added'}</dd></div>
          <div><dt>Parcel</dt><dd>{order.parcel ? `${parcelLabel(order.parcel.parcelType)} · ${order.parcel.weight} kg` : 'Not added'}</dd></div>
        </dl>
        <p className={ui.muted}>Each step is saved when you continue. Resume this draft from Shipments.</p>
      </aside>
    </div>
  </section>
}
function Actions({ back, submitId, children, disabled }) {
  return <div className={s.footer}>
    <ButtonLink to={back} variant="secondary">Back</ButtonLink>
    <Button id={submitId} type="submit" disabled={disabled}>{children}<ArrowRight size={16} aria-hidden /></Button>
  </div>
}
const addressDefaults = {
  pickup: { senderName: '', address: '', landmark: '', contact: '', city: '', pincode: '', state: '', addressType: 'home' },
  delivery: { recipientName: '', address: '', landmark: '', contact: '', city: '', pincode: '', state: '', addressType: 'home', deliveryInstructions: '' }
}
function AddressStage({ order, kind }) {
  const { form, setForm, saving, error, handleChange, handleSubmit } = useAddressStage(order, kind, addressDefaults[kind])
  const pickup = kind === 'pickup'
  return <Wizard step={kind} order={order} title={pickup ? 'Pickup address' : 'Delivery address'}
    intro={pickup ? 'Tell us where the parcel should be collected.' : 'Tell us where the parcel should arrive.'}>
    <form className={`${ui.card} ${ui.stack}`} onSubmit={(event) => { event.preventDefault(); if (!saving) void handleSubmit() }}>
      <h2>{pickup ? 'Collection details' : 'Recipient details'}</h2>
      <SavedAddressPicker kind={kind} form={form} onApply={(address) => setForm((value) => ({ ...value, mapSelection: undefined, ...address, saveAddress: false }))} />
      {order.mapsAvailable && <AddressSearch onApply={(address) => setForm((value) => ({ ...value, ...address }))} />}
      <AddressFields kind={kind} value={form} onChange={handleChange} />
      <label className={ui.check} htmlFor={`${kind}-save`}><input type="checkbox" id={`${kind}-save`} name="saveAddress" checked={form.saveAddress} onChange={handleChange} />Save to address book</label>
      <Notice type="error">{error}</Notice>
      <Actions back={pickup ? '/orders' : bookingPath('pickup', order.orderID)} submitId={`${kind}-next-btn`} disabled={saving}>
        {saving ? 'Saving…' : pickup ? 'Continue to delivery' : 'Continue to parcel'}
      </Actions>
    </form>
  </Wizard>
}
export function Pickup({ order }) { return <AddressStage order={order} kind="pickup" /> }
export function Delivery({ order }) { return <AddressStage order={order} kind="delivery" /> }

const parcelTypes = [[ 'document', 'Document' ], [ 'Box', 'Box' ], [ 'Suitcase', 'Suitcase' ], [ 'Backpack', 'Backpack' ], [ 'Other', 'Other' ]]
export function Parcel({ order }) {
  const navigate = useNavigate()
  const [type, setType] = useState(order.parcel?.parcelType || 'document')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const document = type === 'document'
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const data = Object.fromEntries(new FormData(event.currentTarget))
    data.fragile = data.fragile === 'on'
    setBusy(true); setError('')
    try {
      await bookingRequest('/parcel/createParcel', { ...data, orderID: order.orderID, revision: order.revision })
      navigate(bookingPath('payment', order.orderID))
    } catch (error) { setError(error.message) }
    finally { setBusy(false) }
  }
  return <Wizard step="parcel" order={order} title="Parcel details" intro="Add the information we use to price and handle the shipment.">
    <form className={`${ui.card} ${ui.stack}`} onSubmit={submit}>
      <h2>Package and measurements</h2>
      <div className={ui.fieldGrid}>
        <Field label="Parcel type" name="parcelType" options={parcelTypes} value={type} onChange={(event) => setType(event.target.value)} />
        <Field label="Weight (kg)" name="weight" id="parcel-weight" type="number" min=".01" max={document && !order.mapsAvailable ? 2 : 30} step=".001" defaultValue={order.parcel?.weight} required />
        {(!document || order.mapsAvailable) && [['length', 'Length'], ['breadth', 'Width'], ['height', 'Height']].map(([key, label]) =>
          <Field key={key} label={`${label} (cm)`} name={key} id={`parcel-${key}`} type="number" min="1" max="200" step=".1" defaultValue={order.parcel?.[key]} required />)}
        <Field label="Parcel description (optional)" name="description" id="parcel-description" defaultValue={order.parcel?.description} maxLength={500} multiline full />
      </div>
      <label className={ui.check} htmlFor="parcel-fragile"><input type="checkbox" id="parcel-fragile" name="fragile" defaultChecked={order.parcel?.fragile} />This parcel is fragile</label>
      <Notice type="error">{error}</Notice>
      <Actions back={bookingPath('delivery', order.orderID)} submitId="parcel-next-btn" disabled={busy}>{busy ? 'Saving…' : 'Review shipment'}</Actions>
    </form>
  </Wizard>
}
function ReviewDetails({ order }) {
  return <section className={ui.tight} aria-label="Booking details">
    <h2>Booking details</h2>
    {['pickup', 'delivery'].map((step) => {
      const address = order[step]
      if (!address) return null
      return <div key={step} className={ui.tight}>
        <div className={ui.head}>
          <h3>{step === 'pickup' ? 'Pickup' : 'Delivery'}</h3>
          <ButtonLink variant="secondary" to={bookingPath(step, order.orderID)}>Edit {step}</ButtonLink>
        </div>
        <p>{address.senderName || address.recipientName}{(address.senderName || address.recipientName) && ' · '}{address.contact}</p>
        <p>{addressText(address)}</p>
        {address.landmark && <p>Landmark: {address.landmark}</p>}
        {address.deliveryInstructions && <p>{address.deliveryInstructions}</p>}
      </div>
    })}
    {order.parcel && <div className={ui.tight}>
      <div className={ui.head}><h3>Parcel</h3><ButtonLink variant="secondary" to={bookingPath('parcel', order.orderID)}>Edit parcel</ButtonLink></div>
      <p>{parcelLabel(order.parcel.parcelType)} · {order.parcel.weight} kg{order.parcel.fragile && ' · Fragile'}</p>
      {order.parcel.length && <p>{order.parcel.length} × {order.parcel.breadth} × {order.parcel.height} cm</p>}
      {order.parcel.description && <p>{order.parcel.description}</p>}
    </div>}
  </section>
}

function BookingConfirmation({ confirmed }) {
  const load = useCallback((signal) => confirmed.logistics?.type === 'direct'
    ? bookingRequest('/order/details', { orderID: confirmed.orderID }, signal)
    : Promise.resolve(confirmed), [confirmed])
  const resource = useResource(load, confirmed.orderID, confirmed.logistics?.type === 'direct' ? 6000 : 0)
  const logistics = resource.data?.logistics || confirmed.logistics
  return <section className={`${ui.card} ${ui.stack} ${s.receipt}`} aria-labelledby="booking-confirmed">
    <span className={s.receiptIcon}><CheckCircle2 size={30} aria-hidden /></span><h1 id="booking-confirmed">Shipment booked</h1>
    <p>{formatINR(confirmed.payment.amountMinor)} · {payerText(confirmed.payment.payer)}</p>
    {logistics && <div className={ui.tight}><strong>{shipmentType(logistics.type)}</strong>
      <p>{assignmentLabel(logistics.assignmentState, logistics.activeLeg)}</p></div>}
    {logistics?.type === 'direct' && logistics.assignmentState === 'pending' && <Notice>{pendingMessage}</Notice>}
    <Documents orderID={confirmed.orderID} documents={confirmed.documents} />
    <CopyReference value={confirmed.trackingReference} to={trackingPath(confirmed.trackingReference)} />
    <div className={ui.actions}><ButtonLink to={orderDetailsPath(confirmed.orderID)}>View order details</ButtonLink><ButtonLink variant="secondary" to="/orders">My shipments</ButtonLink></div>
  </section>
}

export function Payment({ order }) {
  const { orderID, revision } = order
  const [payer, setPayer] = useState('receiver')
  const load = useCallback(async (signal) => {
    const quote = await bookingRequest('/order/quote', { orderID, ...(order.mapsAvailable ? { payer } : {}) }, signal)
    if (quote.revision !== revision) throw new Error('This draft changed. Reload the page to review the updated shipment.')
    return quote
  }, [orderID, revision, order.mapsAvailable, payer])
  const quote = useResource(load, `${orderID}:${revision}:${payer}`)
  const [confirmed, setConfirmed] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submissionRef = useRef(false)
  async function confirm(event) {
    event.preventDefault()
    if (!quote.data || submissionRef.current) return
    submissionRef.current = true; setBusy(true); setError('')
    try {
      const result = await bookingRequest('/payment/createPayment', { orderID, paymentMethod: 'COD', revision: quote.data.revision, planReference: quote.data.planReference, ...(order.mapsAvailable ? { payer } : {}) })
      setConfirmed(result.order)
    } catch (error) {
      setError(error.message)
      if (error.message.toLowerCase().includes('price') || error.message.includes('delivery plan changed') || error.message.includes('service network changed')) quote.retry()
    }
    finally { submissionRef.current = false; setBusy(false) }
  }
  if (confirmed) return <BookingConfirmation confirmed={confirmed} />
  return <Wizard step="payment" order={order} title="Review and confirm" intro="Check the shipment details and server-calculated quote before booking.">
    <form className={`${ui.card} ${ui.stack}`} onSubmit={confirm}>
      <ReviewDetails order={order} />
      <h2>Shipment quote</h2>
      <ResourceStatus resource={quote} loading="Calculating quote…" />
      {quote.data?.logistics && <div className={ui.tight}>
        <strong>{shipmentType(quote.data.logistics.type)}</strong>
        {quote.data.logistics.originName && <p>{quote.data.logistics.originName} → {quote.data.logistics.destinationName}</p>}
        <p>{quote.data.logistics.provider === 'demo' ? 'Synthetic estimated driving time' : 'Estimated driving time'} · {roadEstimate(quote.data.logistics.roadSeconds)}</p>
      </div>}
      {quote.data?.logistics && <PlannedRoute logistics={quote.data.logistics} />}
      {order.mapsAvailable && <Field name="payer" label="Who pays the shipping charge?"
        value={payer} options={['sender', 'receiver'].map((value) => [value, payerText(value)])}
        onChange={(event) => { setPayer(event.target.value); setError('') }} />}
      <ParcelWeights price={quote.data} />
      {quote.data && <PriceLines price={quote.data} />}
      <div className={`${ui.notice} ${ui.tight}`}><div className={ui.actions}><ShieldCheck size={19} aria-hidden /><strong>Simulated cash collection</strong></div></div>
      <Notice type="error">{error}</Notice>
      <Actions back={bookingPath('parcel', orderID)} submitId="submit-payment-btn" disabled={busy || !quote.data}>{busy ? 'Confirming…' : 'Confirm cash booking'}</Actions>
    </form>
  </Wizard>
}
