import { Check, Circle, CircleX } from 'lucide-react'
import { statusLabel } from '../booking.js'
import { Notice, RecordedTime } from './UI.jsx'
import s from '../pages/WorkspacePages.module.css'

const stages = ['confirmed', 'picked', 'intransit', 'delivered']

export default function ShipmentTimeline({ status, shipmentType, events = [] }) {
  if (!events.length) return <Notice>No shipment events are recorded for this order.</Notice>
  if (shipmentType) return <ol className={s.timeline} aria-label="Shipment timeline">
    {events.map((event, index) => <li key={`${event.at}-${event.status}-${event.leg}`} className={index === events.length - 1 ? s.current : s.done}>
      <span className={s.mark} aria-hidden><Check size={16} /></span>
      <div><strong>{statusLabel(event.status)}</strong><small><RecordedTime value={event.at} /></small></div>
    </li>)}
  </ol>
  const recorded = new Map(events.map((event) => [event.status, event]))
  const sequence = status === 'cancelled' ? events.map((event) => event.status)
    : [...new Set([...stages, ...events.map((event) => event.status)])]
  return <ol className={s.timeline} aria-label="Shipment timeline">
    {sequence.map((step) => {
      const event = recorded.get(step)
      const current = step === status
      return <li key={step} className={current ? s.current : event ? s.done : ''} aria-current={current ? 'step' : undefined}>
        <span className={s.mark} aria-hidden>{step === 'cancelled' ? <CircleX size={16} /> : event ? <Check size={16} /> : <Circle size={12} />}</span>
        <div><strong>{statusLabel(step)}</strong>
          {event ? <small>{current ? 'Current · ' : ''}<RecordedTime value={event.at} /></small>
            : <small>{current ? 'Current · Timestamp unavailable'
              : stages.indexOf(step) < stages.indexOf(status) ? 'Timestamp unavailable' : 'Upcoming'}</small>}
        </div>
      </li>
    })}
  </ol>
}
