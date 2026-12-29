import test from 'node:test'
import assert from 'node:assert/strict'
import { toStorageUnits, unitScale } from '../src/pricingUnits.js'
import { addressText, displayedPayment } from '../src/display.js'

test('administrative pricing conversions preserve integer units exactly', () => {
  assert.equal(toStorageUnits('60.09', unitScale('baseMinor')), 6009)
  assert.equal(toStorageUnits('5.001', unitScale('includedMeters')), 5001)
  assert.equal(toStorageUnits('0.5', unitScale('incrementGrams')), 500)
  assert.equal(toStorageUnits('30', unitScale('maxGrams')), 30000)
  for (const input of ['1.005', '-1', 'NaN', 'Infinity', '', '1e2', '9'.repeat(22)]) {
    assert.throws(() => toStorageUnits(input, unitScale('baseMinor')))
  }
})

test('verified addresses and returned payment presentation retain their original data', () => {
  const address = { address: 'Jio World Drive, Mumbai - 400051, MH, India', city: 'Mumbai', state: 'Maharashtra',
    pincode: '400051', mapSelection: 'fixture' }
  assert.equal(addressText(address), address.address)
  assert.equal(addressText({ ...address, mapSelection: undefined, address: 'Main Road, Mumbai 400051' }), 'Main Road, Mumbai 400051, Maharashtra')
  assert.equal(displayedPayment('pending', 'returned'), 'return_uncollected')
  assert.equal(displayedPayment('collected', 'returned'), 'collected')
})
