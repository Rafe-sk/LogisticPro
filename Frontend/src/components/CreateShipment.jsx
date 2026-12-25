import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth.js'
import { startOrder } from '../booking.js'
import { Button, Notice } from './UI.jsx'

export default function CreateShipment({ id }) {
  const { status } = useAuth()
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  async function open() {
    if (status !== 'authenticated') return navigate('/login', { state: { createOrder: true } })
    setOpening(true)
    setError('')
    try { navigate(await startOrder()) }
    catch (error) { setError(error.message) }
    finally { setOpening(false) }
  }
  return <><Button id={id} disabled={status === 'loading' || opening} onClick={open}>{opening ? 'Opening draft…' : 'Create shipment'} <ArrowRight size={17} aria-hidden /></Button><Notice type="error">{error}</Notice></>
}
