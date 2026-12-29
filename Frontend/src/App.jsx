import { useEffect } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { restoreSession, useAuth } from './auth.js'
import ProtectedRoute from './components/ProtectedRoute.jsx'
import PublicLayout from './components/Navigation.jsx'
import Workspace from './components/Workspace.jsx'
import BookingStep from './components/BookingStep.jsx'
import { workspaceHome } from './logistics.js'
import { ButtonLink, Empty, Notice } from './components/UI.jsx'
import ui from './components/UI.module.css'
import { ForgotPassword, Login, ProfileSetup, Register, ResetPassword } from './pages/AuthPages.jsx'
import { Pickup, Delivery, Parcel, Payment } from './pages/BookingPages.jsx'
import { Addresses, Dashboard, Orders, Profile } from './pages/CustomerPages.jsx'
import AdminWorkspace from './pages/AdminWorkspace.jsx'
import HubWorkspace from './pages/HubWorkspace.jsx'
import AgentDashboard from './pages/AgentDashboard.jsx'
import OrderDetails from './pages/OrderDetails.jsx'
import Home from './pages/Home.jsx'
import TrackingResults from './pages/TrackingResults.jsx'

function SignedOut() {
  const { status, user, redirect } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <main className={ui.narrow}><Notice>Checking session…</Notice></main>
  if (status !== 'authenticated') return <Outlet />
  return <Navigate to={redirect?.key === location.key ? redirect.to : workspaceHome(user.role)} replace />
}

export default function App() {
  useEffect(() => { void restoreSession() }, [])
  return <BrowserRouter><Routes>
    <Route element={<PublicLayout />}>
      <Route element={<SignedOut />}>
        <Route path="/" element={<Home />} />
        <Route path="/home" element={<Home />} />
      </Route>
      <Route path="/tracking" element={<TrackingResults />} />
      <Route path="*" element={<main id="main-content" tabIndex={-1} className={ui.narrow}><Empty heading="h1" title="Page not found" action={<ButtonLink to="/">Back to home</ButtonLink>} /></main>} />
    </Route>
    <Route element={<SignedOut />}>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
    </Route>
    <Route path="/forgot-password" element={<ForgotPassword />} />
    <Route path="/reset-password" element={<ResetPassword />} />
    <Route element={<ProtectedRoute />}>
      <Route element={<ProtectedRoute roles={['user']} />}>
        <Route path="/profileSetup" element={<ProfileSetup />} />
      </Route>
      <Route element={<Workspace />}>
        <Route path="/profile" element={<Profile />} />
        <Route element={<ProtectedRoute roles={['admin']} />}>
          <Route path="/admin/:section?" element={<AdminWorkspace />} />
        </Route>
        <Route element={<ProtectedRoute roles={['hub manager']} />}>
          <Route path="/hub" element={<HubWorkspace />} />
        </Route>
        <Route element={<ProtectedRoute roles={['delivery agent']} />}>
          <Route path="/agent" element={<AgentDashboard />} />
        </Route>
        <Route element={<ProtectedRoute roles={['user']} />}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/orders/:orderID" element={<OrderDetails />} />
          <Route path="/addresses" element={<Addresses />} />
          <Route path="/pickup" element={<BookingStep step="pickup" component={Pickup} />} />
          <Route path="/delivery" element={<BookingStep step="delivery" component={Delivery} />} />
          <Route path="/parcel" element={<BookingStep step="parcel" component={Parcel} />} />
          <Route path="/payment" element={<BookingStep step="payment" component={Payment} />} />
        </Route>
      </Route>
    </Route>
  </Routes></BrowserRouter>
}
