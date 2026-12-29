document.documentElement.dataset.theme = 'light'
try {
  const preference = localStorage.getItem('logisticpro-appearance')
  if (preference === 'dark') document.documentElement.dataset.theme = 'dark'
  else if (preference === 'system') localStorage.setItem('logisticpro-appearance', 'light')
} catch {
  // Light remains available when browser storage is disabled.
}
