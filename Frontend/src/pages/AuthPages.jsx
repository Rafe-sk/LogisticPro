import Appearance from '../components/Appearance.jsx'
import { workspaceHome } from '../logistics.js'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import Logo from '../components/Logo.jsx'
import { Button, ButtonLink, Field, Notice, PasswordField } from '../components/UI.jsx'
import { endRecoveredSession, loginWithEmailAndPassword, registerWithEmailAndPassword, restoreSession, useAuth } from '../auth.js'
import { bookingRequest, startOrder } from '../booking.js'
import s from './Auth.module.css'
import ui from '../components/UI.module.css'

function AuthLayout({ title, intro, wide, children }) {
  return <div className={s.shell}>
    <aside className={s.side}><Logo /><div><h2>Manage shipments in one place.</h2><p>Book parcel pickups, manage your drafts and follow delivery updates.</p></div>
      <img className={s.photo} src="/logistics-depot.webp" alt="" width="1440" height="960" />
    </aside>
    <main className={s.panel} id="main-content" tabIndex={-1}><div className={`${s.content} ${wide ? s.wide : ''}`}>
      <div className={s.mobileLogo}><Logo /></div>
      <Link className={s.back} to="/"><ArrowLeft size={16} aria-hidden /> Back to home</Link>
      <header><div className={ui.head}><h1>{title}</h1><Appearance compact /></div>{intro && <p>{intro}</p>}</header>
      {children}
    </div></main>
  </div>
}

function useSubmission() {
  const submissionRef = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event, action) {
    event.preventDefault()
    if (submissionRef.current) return
    const data = new FormData(event.currentTarget)
    submissionRef.current = true
    setBusy(true)
    setError('')
    try { await action(data) }
    catch (error) { setError(error.message) }
    finally { submissionRef.current = false; setBusy(false) }
  }
  return { busy, error, submit }
}

export function Login() {
  const location = useLocation()
  const { busy, error, submit } = useSubmission()
  async function signIn(data) {
    await loginWithEmailAndPassword(data.get('email'), data.get('password'), async (user) => {
      const from = location.state?.from
      let to = workspaceHome(user.role)
      if (user.role === 'user' && (location.state?.createOrder || new URLSearchParams(location.search).get('redirect') === 'order')) {
        to = await startOrder()
      } else if (from?.pathname?.startsWith('/') && !from.pathname.startsWith('//')) to = from
      return { key: location.key, to }
    })
  }
  return <AuthLayout title="Welcome back" intro="Sign in to manage your shipments.">
    <form className={s.form} onSubmit={(event) => submit(event, signIn)}>
      <Field label="Email address" id="login-email" name="email" type="email" autoComplete="email" required />
      <PasswordField id="login-password" name="password" autoComplete="current-password" />
      <Notice type="error">{error}</Notice>
      <Button id="login-btn" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign In'}<ArrowRight size={16} aria-hidden /></Button>
    </form>
    <div className={s.meta}><Link to="/forgot-password">Forgot password?</Link><Link to="/register">Create an account</Link></div>
  </AuthLayout>
}

export function Register() {
  const location = useLocation()
  const { busy, error, submit } = useSubmission()
  return <AuthLayout title="Create account" intro="Create a LogisticPro account to book and manage shipments.">
    <form className={s.form} onSubmit={(event) => submit(event, async (data) => {
      await registerWithEmailAndPassword(data.get('email'), data.get('password'), () => ({ key: location.key, to: '/profileSetup' }))
    })}>
      <Field label="Email address" name="email" type="email" autoComplete="email" required />
      <PasswordField name="password" autoComplete="new-password" minLength={8} hint="Use at least 8 characters." />
      <Notice type="error">{error}</Notice>
      <Button type="submit" id="register-btn" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</Button>
    </form>
    <div className={s.meta}><Link to="/login">Already have an account? Sign in</Link></div>
  </AuthLayout>
}

export function ProfileSetup() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { busy, error, submit } = useSubmission()
  return <AuthLayout title="Complete your profile" intro="Add your contact information for your workspace." wide>
    <form className={s.form} onSubmit={(event) => submit(event, async (data) => {
      await bookingRequest('/user/create', Object.fromEntries(data))
      await restoreSession()
      navigate('/dashboard')
    })}>
      <div className={ui.fieldGrid}>
        <Field label="Full name" id="profile-name" name="name" autoComplete="name" required />
        <Field label="Phone number" id="profile-phone" name="phone" type="tel" autoComplete="tel" required />
        <Field label="Email address" value={user.email} readOnly />
        <Field label="Account role" id="profile-role" value="User / Customer" readOnly />
        <Field label="Street address" name="address" multiline autoComplete="street-address" full />
        <Field label="City" name="city" autoComplete="address-level2" />
        <Field label="Postal code" name="pincode" pattern="[0-9]{6}" inputMode="numeric" autoComplete="postal-code" />
        <Field label="State" name="state" autoComplete="address-level1" />
      </div>
      <Notice type="error">{error}</Notice>
      <div className={ui.actions}><Button id="profile-submit" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save and continue'}</Button>
        {!busy && <ButtonLink variant="secondary" to="/dashboard">Skip for now</ButtonLink>}</div>
    </form>
  </AuthLayout>
}

export function ForgotPassword() {
  const [sent, setSent] = useState(false)
  const { busy, error, submit } = useSubmission()
  return <AuthLayout title={sent ? 'Check your email' : 'Reset your password'} intro={sent
    ? 'If an account exists and email recovery is enabled, a reset link will arrive in its inbox. Some demo environments have recovery disabled.'
    : 'Request a password reset link for your account. Email delivery depends on this environment’s configuration.'}>
    {!sent && <form className={s.form} onSubmit={(event) => submit(event, async (data) => {
      await bookingRequest('/user/requestReset', { email: data.get('email') })
      setSent(true)
    })}>
      <Field label="Email address" id="recovery-email" name="email" type="email" autoComplete="email" required />
      <Notice type="error">{error}</Notice>
      <Button type="submit" disabled={busy}>{busy ? 'Requesting link…' : 'Send Reset Link'}</Button>
    </form>}
    <Link className={s.back} to="/login"><ArrowLeft size={16} aria-hidden /> Back to sign in</Link>
  </AuthLayout>
}

export function ResetPassword() {
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token'))
  const [success, setSuccess] = useState(false)
  const { busy, error, submit } = useSubmission()
  useEffect(() => {
    if (window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
  }, [])
  if (!token) return <AuthLayout title="Reset link required" intro="Open the link from your recovery email or request a new one."><ButtonLink to="/forgot-password">Request reset link</ButtonLink></AuthLayout>
  if (success) return <AuthLayout title="Password reset successfully" intro="You can now sign in with your new password."><ButtonLink to="/login" id="reset-sign-in" replace>Sign in</ButtonLink></AuthLayout>
  return <AuthLayout title="Choose a new password" intro="Choose a password you haven’t used before.">
    <form className={s.form} onSubmit={(event) => submit(event, async (data) => {
      const newPassword = data.get('newPassword')
      if (newPassword !== data.get('confirmation')) throw new Error('Passwords do not match.')
      await bookingRequest('/user/resetPassword', { token, newPassword })
      endRecoveredSession()
      setSuccess(true)
    })}>
      <PasswordField label="New password" id="new-password" name="newPassword" autoComplete="new-password" minLength={8} hint="Use at least 8 characters." />
      <PasswordField label="Confirm new password" id="confirm-password" name="confirmation" autoComplete="new-password" minLength={8} />
      <Notice type="error">{error}</Notice>
      <Button type="submit" disabled={busy}>{busy ? 'Resetting password…' : 'Reset Password'}</Button>
    </form>
  </AuthLayout>
}
