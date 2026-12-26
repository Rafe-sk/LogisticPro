import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { Button, Notice } from './UI.jsx'
import ui from './UI.module.css'
import { restoreSession, useAuth } from '../auth.js'

import { workspaceHome } from '../logistics.js'

export default function ProtectedRoute({ roles }) {
    const location = useLocation()
    const { status, user } = useAuth()
    if (status === 'loading') return <main className={ui.narrow}><Notice>Checking session…</Notice></main>
    if (status === 'unavailable') {
        return <main className={ui.narrow}><Notice type="error">Could not check your session.</Notice><div><Button variant="secondary" onClick={restoreSession}>Try again</Button></div></main>
    }
    if (status !== 'authenticated') return <Navigate to="/login" state={{ from: location }} replace />
    if (roles && !roles.includes(user.role)) return <Navigate to={workspaceHome(user.role)} replace />
    return <Outlet />
}
