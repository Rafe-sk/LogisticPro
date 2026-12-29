import { useSyncExternalStore } from 'react'

const event = 'logisticpro-appearance-change'
const preference = () => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'

function subscribe(listener) {
  window.addEventListener(event, listener)
  return () => window.removeEventListener(event, listener)
}

export function setAppearance(value) {
  document.documentElement.dataset.theme = value === 'dark' ? 'dark' : 'light'
  try { localStorage.setItem('logisticpro-appearance', preference()) } catch { /* Keep the current page preference. */ }
  window.dispatchEvent(new Event(event))
}

export const useAppearance = () => useSyncExternalStore(subscribe, preference)
export const useDark = () => useAppearance() === 'dark'
