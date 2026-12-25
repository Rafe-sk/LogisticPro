import { Link } from 'react-router-dom'
import { Check } from 'lucide-react'
import { bookingPath } from '../booking.js'
import s from '../pages/Booking.module.css'

const stages = [['pickup', 'Pickup'], ['delivery', 'Delivery'], ['parcel', 'Parcel'], ['payment', 'Review']]

export default function StepProgress({ step, orderID }) {
  const active = stages.findIndex(([name]) => name === step)
  return <ol className={s.steps} aria-label="Booking progress">
    {stages.map(([name, label], index) => {
      const content = <><span className={s.marker} aria-hidden>{index < active ? <Check size={14} /> : index + 1}</span><span>{label}</span></>
      return <li key={name} aria-current={index === active ? 'step' : undefined}>
        {index < active ? <Link to={bookingPath(name, orderID)} aria-label={`Edit ${label} step`}>{content}</Link> : content}
      </li>
    })}
  </ol>
}
