import mongoose from 'mongoose'

const { Schema } = mongoose
const options = { timestamps: true }
export const defaults = Object.freeze({
    directEnabled: true, directKm: 30, directKg: 8, directCm: 60, cutoffHour: 20, riderCapacity: 1
})
export const Settings = mongoose.model('OperationsSettings', new Schema({
    _id: String, sequence: { type: Number, default: 0 }, networkVersion: { type: Number, default: 0 },
    directEnabled: Boolean, directKm: Number, directKg: Number, directCm: Number,
    cutoffHour: Number, riderCapacity: Number, pricing: Schema.Types.Mixed
}, options))

export const Hub = mongoose.model('Hub', new Schema({
    name: String, address: String, city: String, state: String, pincode: String,
    point: [Number], active: Boolean, demo: Boolean
}, options))

const area = new Schema({
    name: String, state: String, city: String, pins: [String],
    hub: { type: Schema.Types.ObjectId, ref: 'Hub' }, active: Boolean, direct: Boolean, demo: Boolean
}, options)
area.index({ pins: 1 }, { unique: true, partialFilterExpression: { active: true } })
export const Area = mongoose.model('ServiceArea', area)

const lane = new Schema({
    origin: { type: Schema.Types.ObjectId, ref: 'Hub' },
    destination: { type: Schema.Types.ObjectId, ref: 'Hub' }, active: Boolean, demo: Boolean
}, options)
lane.index({ origin: 1, destination: 1 }, { unique: true })
export const Lane = mongoose.model('TransportLane', lane)

const audit = new Schema({
    actor: String, role: String, action: String, target: String,
    metadata: { type: Schema.Types.Mixed, default: undefined }
}, { timestamps: { createdAt: true, updatedAt: false } })
audit.index({ createdAt: -1, _id: -1 })
audit.index({ target: 1, createdAt: -1 })
export const Audit = mongoose.model('OperationalAudit', audit)
