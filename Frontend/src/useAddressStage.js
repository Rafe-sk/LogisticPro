import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { bookingPath, bookingRequest } from './booking.js'

export function useAddressStage(order, kind, defaults) {
    const navigate = useNavigate()
    const [form, setForm] = useState(() => ({ ...defaults, ...order[kind], saveAddress: false }))
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')

    function handleChange({ target: { name, type, value, checked } }) {
        setForm((current) => ({
            ...current, [name]: type === 'checkbox' ? checked : value,
            ...(['address', 'city', 'state', 'pincode'].includes(name) && value !== current[name] ? { mapSelection: undefined } : {})
        }))
    }

    async function handleSubmit() {
        setSaving(true)
        setError('')
        try {
            const route = kind === 'pickup' ? 'createPickupAddress' : 'createDeliveryAddress'
            await bookingRequest(`/address/${route}`, { ...form, orderID: order.orderID, revision: order.revision })
            navigate(bookingPath(kind === 'pickup' ? 'delivery' : 'parcel', order.orderID))
        } catch (error) {
            setError(error.message)
        } finally {
            setSaving(false)
        }
    }

    return { form, setForm, saving, error, handleChange, handleSubmit, navigate }
}
