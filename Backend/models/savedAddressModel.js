import mongoose from 'mongoose'
import { addressSnapshot } from './orderModel.js'

const schema = new mongoose.Schema({
    userid: { type: String, required: true },
    kind: { type: String, enum: ['pickup', 'delivery'], required: true },
    fingerprint: { type: String, required: true },
    address: { type: addressSnapshot, required: true }
}, { timestamps: true })

schema.index({ userid: 1, kind: 1, fingerprint: 1 }, { unique: true })
schema.index({ userid: 1, kind: 1, updatedAt: -1, _id: -1 })

export default mongoose.model('SavedAddress', schema)
