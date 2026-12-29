export function unitScale(key) {
  if (/Minor$/.test(key)) return 100
  if (/(Meters|Grams)$/.test(key)) return 1000
  return 1
}

export function toStorageUnits(value, scale) {
  const places = String(scale).length - 1
  const pattern = places ? new RegExp(`^\\d+(?:\\.\\d{1,${places}})?$`) : /^\d+$/
  if (typeof value !== 'string' || !pattern.test(value)) throw new Error('Enter a non-negative number with the supported precision.')
  const [whole, fraction = ''] = value.split('.')
  const result = Number(whole + fraction.padEnd(places, '0'))
  if (!Number.isSafeInteger(result)) throw new Error('The value exceeds the supported range.')
  return result
}
