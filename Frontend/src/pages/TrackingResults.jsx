import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { bookingRequest } from '../booking.js'
import { useResource } from '../useResource.js'
import { ButtonLink, CopyReference, Empty, RecordedTime, StatusBadge } from '../components/UI.jsx'
import { assignmentLabel, shipmentType } from '../logistics.js'
import ShipmentTimeline from '../components/ShipmentTimeline.jsx'
import TrackingForm from './TrackingForm.jsx'
import ResourceStatus from '../components/ResourceStatus.jsx'
import ui from '../components/UI.module.css'

function Tracking({ reference }) {
  const load = useCallback((signal) => bookingRequest('/order/getByOrderID', { orderID: reference }, signal), [reference])
  const resource = useResource(load, reference)
  if (!resource.data) return <ResourceStatus resource={resource} loading="Loading shipment updates…" />
  const shipment = resource.data
  return <>
    <section className={`${ui.card} ${ui.stack}`} aria-label="Tracking reference and status">
      <div className={ui.head}><h2>Shipment status</h2><StatusBadge status={shipment.status} /></div>
      <CopyReference value={shipment.orderID} />
      {shipment.createdAt && <p className={ui.muted}>Created <RecordedTime value={shipment.createdAt} /></p>}
    </section>
    <section className={`${ui.card} ${ui.stack}`}>
      <div><h2>Shipment history</h2><p className={ui.muted}>Shipment events are shown as they are recorded.</p></div>
      {shipment.shipmentType && <p>{shipmentType(shipment.shipmentType)}{shipment.assignmentState === 'pending' &&
        shipment.shipmentType === 'direct' ? ` · ${assignmentLabel('pending')}` : ''}</p>}
      <ShipmentTimeline shipmentType={shipment.shipmentType} status={shipment.status} events={shipment.events} />
    </section>
  </>
}

export default function TrackingResults() {
  const [params] = useSearchParams()
  const reference = params.get('id')
  return <main className={ui.narrow} id="main-content" tabIndex={-1}>
    <header className={ui.head}><div><h1>Shipment tracking</h1><p>Look up a shipment using the reference from your booking confirmation.</p></div><ButtonLink variant="secondary" to="/">Back to home</ButtonLink></header>
    <div className={ui.card}><TrackingForm key={reference || ''} initial={reference || ''} /></div>
    {reference ? <Tracking key={reference} reference={reference} /> : <Empty title="Enter a tracking reference">A reference begins with TRK.</Empty>}
  </main>
}
