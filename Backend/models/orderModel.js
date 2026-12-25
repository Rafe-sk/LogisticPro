import { randomBytes } from 'node:crypto'
import mongoose from 'mongoose'
import { parcelTypes } from './parcelModel.js'

export const shipmentStates = ['draft', 'confirmed', 'picked', 'intransit', 'delivered', 'cancelled']
const embedded = { _id: false }

export const addressSnapshot = new mongoose.Schema({
    senderName: String, recipientName: String, address: { type: String, required: true },
    contact: { type: String, required: true }, city: { type: String, required: true },
    state: { type: String, required: true }, pincode: { type: String, required: true, match: /^[0-9]{6}$/ },
    landmark: String, addressType: String, deliveryInstructions: String
}, embedded)

const parcelSnapshot = new mongoose.Schema({
    parcelType: { type: String, enum: parcelTypes, required: true },
    weight: { type: Number, min: 0.01, max: 30, required: true },
    length: { type: Number, min: 1, max: 200 },
    breadth: { type: Number, min: 1, max: 200 },
    height: { type: Number, min: 1, max: 200 },
    fragile: { type: Boolean, required: true }, description: String
}, embedded)

const payment = new mongoose.Schema({
    method: { type: String, enum: ['COD'], required: true },
    status: { type: String, enum: ['pending', 'collected', 'void'], required: true },
    amountMinor: { type: Number, min: 1, required: true, validate: Number.isSafeInteger },
    currency: { type: String, enum: ['INR'], required: true },
    pricingVersion: { type: String, required: true },
    recordedAt: { type: Date, required: true }, collectedAt: Date
}, embedded)

const event = new mongoose.Schema({
    status: { type: String, enum: shipmentStates, required: true },
    at: { type: Date, required: true },
    actorId: { type: String, required: true },
    actorRole: { type: String, enum: ['customer', 'agent'], required: true }
}, embedded)

const orderSchema = new mongoose.Schema({
    userid: { type: String, required: true },
    orderID: { type: String, required: true, unique: true, default: () => 'ORD' + randomBytes(16).toString('hex') },
    status: { type: String, enum: ['created', ...shipmentStates], required: true },
    workflowVersion: Number,
    openDraft: Boolean,
    requestIds: { type: [String], default: undefined },
    revision: Number,
    trackingReference: String,
    pickup: addressSnapshot,
    delivery: addressSnapshot,
    parcel: parcelSnapshot,
    payment,
    events: { type: [event], default: undefined },
    agentId: String,
    assignedAt: Date,
    totalAmount: Number
}, { timestamps: true })

orderSchema.index({ userid: 1, createdAt: -1, _id: -1 })
orderSchema.index({ userid: 1, openDraft: 1 }, { unique: true, partialFilterExpression: { openDraft: true } })
orderSchema.index({ userid: 1, requestIds: 1 }, { unique: true, partialFilterExpression: { requestIds: { $exists: true } } })
orderSchema.index({ trackingReference: 1 }, { unique: true, sparse: true })
orderSchema.index({ agentId: 1, createdAt: -1, _id: -1 })

export default mongoose.model('Order', orderSchema)
