import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { Button, Notice } from './UI.jsx'
import ui from './UI.module.css'
import { restoreSession, useAuth } from '../auth.js'

export default function ProtectedRoute() {
    const location = useLocation()
    const { status } = useAuth()
    if (status === 'loading') return <main className={ui.narrow}><Notice>Checking session…</Notice></main>
    if (status === 'unavailable') {
        return <main className={ui.narrow}><Notice type="error">Could not check your session.</Notice><div><Button variant="secondary" onClick={restoreSession}>Try again</Button></div></main>
    }
    if (status !== 'authenticated') return <Navigate to="/login" state={{ from: location }} replace />
    return <Outlet />
}
