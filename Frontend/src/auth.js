import { useSyncExternalStore } from 'react'

let session = { status: 'loading', user: null }
let expiryTimer
let generation = 0
const listeners = new Set()

function subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
}

function snapshot() {
    return session
}

function setSession(data, status = data ? 'authenticated' : 'anonymous', redirect) {
    generation += 1
    clearTimeout(expiryTimer)
    session = { status, user: data?.user ?? null, redirect }
    if (data) expiryTimer = setTimeout(() => setSession(null), Math.max(0, Date.parse(data.expiresAt) - Date.now()))
    for (const listener of listeners) listener()
}

export function useAuth() {
    return useSyncExternalStore(subscribe, snapshot)
}

export async function apiFetch(path, options) {
    const version = generation
    let response
    try { response = await fetch(`/api${path}`, { ...options, credentials: 'same-origin' }) }
    catch (error) {
        if (error.name === 'AbortError') throw error
        throw new Error('Cannot reach LogisticPro. Check your connection and try again.', { cause: error })
    }
    if (response.status >= 500) throw new Error('LogisticPro is temporarily unavailable. Try again shortly.')
    if (response.status === 401 && version === generation &&
        !['/user/login', '/user/register'].includes(path)) setSession(null)
    return response
}

export async function restoreSession() {
    const version = generation
    try {
        localStorage.removeItem('lp_token')
    } catch {
        // Browser storage can be disabled.
    }
    try {
        const response = await apiFetch('/user/session', { signal: AbortSignal.timeout(6000) })
        if (response.status === 401) return
        if (!response.ok) throw new Error('Session could not be restored')
        const data = await response.json()
        if (version === generation) setSession(data)
    } catch {
        if (version === generation) setSession(null, 'unavailable')
    }
}

async function authenticate(path, email, password, beforeSession) {
    const response = await apiFetch(path, {
        method: 'POST', signal: AbortSignal.timeout(12000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.message || 'Authentication failed')
    let redirect
    try { redirect = await beforeSession?.(data.user) }
    finally { setSession(data, 'authenticated', redirect) }
    return data
}

export const registerWithEmailAndPassword = (email, password, beforeSession) => authenticate('/user/register', email, password, beforeSession)
export const loginWithEmailAndPassword = (email, password, beforeSession) => authenticate('/user/login', email, password, beforeSession)

export async function logOut() {
    const response = await apiFetch('/user/logout', { method: 'POST' })
    if (!response.ok) throw new Error('Sign out failed. Try again.')
    setSession(null)
}

export function endRecoveredSession() {
    setSession(null)
}
