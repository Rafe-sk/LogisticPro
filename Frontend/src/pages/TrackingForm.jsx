import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { trackingPath } from '../booking.js'
import { Button } from '../components/UI.jsx'
import ui from '../components/UI.module.css'
import s from './Home.module.css'

export default function TrackingForm({ initial = '' }) {
  const [reference, setReference] = useState(initial)
  const navigate = useNavigate()
  function submit(event) {
    event.preventDefault()
    if (reference.trim()) navigate(trackingPath(reference.trim()))
  }
  return <form className={s.trackForm} onSubmit={submit}>
    <label htmlFor="tracking-reference">Tracking reference</label>
    <div className={s.trackInputs}>
      <input className={ui.input} id="tracking-reference" value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Tracking reference" maxLength={128} required />
      <Button type="submit" disabled={!reference.trim()}>Track shipment <ArrowRight size={17} aria-hidden /></Button>
    </div>
  </form>
}
