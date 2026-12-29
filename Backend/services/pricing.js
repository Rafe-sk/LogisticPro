import { Settings } from '../models/operationsModel.js'
import { HttpError } from './http.js'
import { operation, record, role } from './operations.js'
import { fields, oneOf, parcelMeasurement } from './validation.js'

const rates = { baseMinor: 6000, includedMeters: 5000, perKmMinor: 300, includedGrams: 1000,
    perKgMinor: 1500, hubMinor: 0, cashMinor: 2500, minimumMinor: 6000 }
export const pricingDefaults = {
    version: 1, divisor: 5000, incrementGrams: 500, maxGrams: 30000, maxCm: 200,
    direct: rates,
    hub: { ...rates, baseMinor: 12000, includedMeters: 20000, perKmMinor: 120, hubMinor: 4000, minimumMinor: 12000 }
}
export const dimensions = ['length', 'breadth', 'height']
export const payerValue = (value = 'receiver') => oneOf(value, ['sender', 'receiver'], 'cash payer')
export const pricingView = (settings) => settings?.pricing || pricingDefaults
export async function readPricing() {
    return pricingView(await Settings.findById('network').select('pricing').lean())
}

function boundedInteger(value, min, max, label) {
    if (!Number.isSafeInteger(value) || value < min || value > max) {
        throw new HttpError(400, `${label} must be a whole number from ${min} to ${max}`)
    }
    return value
}

export async function editPricing(principal, input) {
    role(principal, 'admin')
    fields(input, Object.keys(pricingDefaults))
    return operation(principal, async (session, settings) => {
        const old = pricingView(settings)
        if (input.version !== old.version) throw new HttpError(409, 'Pricing changed. Reload the settings.')
        const next = { ...old, version: old.version + 1 }
        for (const [key, min, max] of [['divisor', 1000, 20000], ['incrementGrams', 100, 5000],
            ['maxGrams', 100, 30000], ['maxCm', 1, 200]]) {
            if (Object.hasOwn(input, key)) next[key] = boundedInteger(input[key], min, max, key)
        }
        for (const type of ['direct', 'hub']) {
            if (!Object.hasOwn(input, type)) continue
            fields(input[type], Object.keys(rates))
            next[type] = { ...old[type] }
            for (const [key, value] of Object.entries(input[type])) {
                const limits = { includedMeters: 5_000_000, includedGrams: 30_000,
                    perKmMinor: 20_000, perKgMinor: 100_000, cashMinor: 50_000 }
                next[type][key] = boundedInteger(value, key === 'minimumMinor' ? 1 : 0, limits[key] ?? 1_000_000, key)
            }
        }
        if (next.direct.hubMinor !== 0) throw new HttpError(400, 'Direct shipments use no hub handling fee')
        await Settings.updateOne({ _id: 'network' }, { $set: { pricing: next } }, { session })
        await record(session, principal, 'pricing.updated', 'network', { version: next.version })
        return next
    })
}

export function parcelMeasurements(input, rules) {
    const weight = parcelMeasurement(input.weight, 'actual weight')
    const grams = Math.round(weight * 1000)
    if (grams < 10 || grams > rules.maxGrams || Math.abs(weight - grams / 1000) > 1e-9) {
        throw new HttpError(400, `Actual weight must be between 0.01 and ${rules.maxGrams / 1000} kg (up to three decimal places)`)
    }
    const result = { weight }
    for (const key of dimensions) {
        if (input[key] == null || input[key] === '') throw new HttpError(400, 'Enter length, width and height for the parcel')
        const value = parcelMeasurement(input[key], key)
        if (value < 1 || value > rules.maxCm || Math.abs(value - Math.round(value * 10) / 10) > 1e-9) {
            throw new HttpError(400, `Each dimension must be between 1 and ${rules.maxCm} cm (up to one decimal place)`)
        }
        result[key] = value
    }
    return result
}

export function pricePlan(parcel, logistics, rules, payer) {
    const measured = parcelMeasurements(parcel, rules)
    const volumeUnits = dimensions.reduce((volume, key) => volume * Math.round(measured[key] * 10), 1)
    const volGrams = volumeUnits / rules.divisor
    const chargeGrams = Math.max(Math.round(measured.weight * 1000), volGrams)
    const billedGrams = Math.ceil(chargeGrams / rules.incrementGrams) * rules.incrementGrams
    const table = rules[logistics.type]
    const distanceMeters = Math.round(logistics.legs.reduce((total, leg) => total + leg.route.distance, 0))
    const distanceMinor = Math.round(Math.max(0, distanceMeters - table.includedMeters) * table.perKmMinor / 1000)
    const weightMinor = Math.round(Math.max(0, billedGrams - table.includedGrams) * table.perKgMinor / 1000)
    const { baseMinor, hubMinor, cashMinor, minimumMinor } = table
    const subtotal = baseMinor + distanceMinor + weightMinor + hubMinor + cashMinor
    const minimumAdjustmentMinor = Math.max(0, minimumMinor - subtotal)
    return {
        currency: 'INR', pricingVersion: 'inr-v' + rules.version + '-hybrid', version: rules.version,
        payer, distanceMeters, measurements: measured, volumetricKg: volGrams / 1000,
        chargeableKg: chargeGrams / 1000, billableKg: billedGrams / 1000,
        breakdown: {
            includedGrams: table.includedGrams, additionalGrams: Math.max(0, billedGrams - table.includedGrams),
            perKgMinor: table.perKgMinor, includedMeters: table.includedMeters,
            additionalMeters: Math.max(0, distanceMeters - table.includedMeters), perKmMinor: table.perKmMinor
        },
        baseMinor, distanceMinor, weightMinor, hubMinor, codMinor: cashMinor, minimumAdjustmentMinor,
        amountMinor: subtotal + minimumAdjustmentMinor
    }
}
