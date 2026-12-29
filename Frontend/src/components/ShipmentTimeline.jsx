import { eventLabel } from '../logistics.js'
import { Check, Circle, CircleX, RotateCcw, TriangleAlert } from 'lucide-react'
import { statusLabel } from '../booking.js'
import { Notice, RecordedTime } from './UI.jsx'
import s from '../pages/WorkspacePages.module.css'

export default function ShipmentTimeline({ events = [] }) {
  if (!events.length) return <Notice>No shipment events are recorded for this order.</Notice>
  return <ol className={s.timeline} aria-label="Shipment timeline">
    {events.map((event, index) => {
      const failure = event.status === 'delivery_failed'
      const returning = event.status.startsWith('return') || event.leg?.startsWith('return_')
      const current = index === events.length - 1
      const Icon = failure ? TriangleAlert : returning ? RotateCcw : event.status === 'cancelled' ? CircleX :
        event.status === 'delivered' ? Check : Circle
      return <li key={`${event.at}-${event.status}-${event.leg}`}
        className={failure ? s.failedEvent : returning ? s.returnEvent : current ? s.current : event.status === 'delivered' ? s.done : ''}
        aria-current={current ? 'step' : undefined}>
        <span className={s.mark} aria-hidden><Icon size={16} /></span>
        <div><strong>{eventLabel(event, statusLabel)}</strong><small><RecordedTime value={event.at} /></small></div>
      </li>
    })}
  </ol>
}
