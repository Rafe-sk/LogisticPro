import { randomBytes } from 'node:crypto'
import mongoose from 'mongoose'
import { parcelTypes } from './parcelModel.js'

export const shipmentStates = ['draft', 'confirmed', 'picked', 'intransit', 'at_origin', 'dispatched', 'intercity', 'at_destination', 'out_for_delivery', 'delivery_failed', 'reattempt_authorized', 'return_requested', 'return_in_progress', 'return_in_transit', 'returning_to_sender', 'returned', 'delivered', 'cancelled']
const embedded = { _id: false }

export const addressSnapshot = new mongoose.Schema({
    senderName: String, recipientName: String, address: { type: String, required: true },
    contact: { type: String, required: true }, city: { type: String, required: true },
    state: { type: String, required: true }, pincode: { type: String, required: true, match: /^[0-9]{6}$/ },
    landmark: String, addressType: String, deliveryInstructions: String, mapSelection: String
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
    recordedAt: { type: Date, required: true }, collectedAt: Date,
    collectionPoint: { type: String, enum: ['pickup', 'delivery'] }, collectedBy: String, payer: { type: String, enum: ['sender', 'receiver'] }, collectionAssignment: String, collectedAmountMinor: Number
}, embedded)

const event = new mongoose.Schema({
    status: { type: String, required: true },
    at: { type: Date, required: true },
    actorId: { type: String, required: true },
    actorRole: { type: String, enum: ['customer', 'agent', 'admin', 'hub manager', 'system'], required: true },
    hub: String, leg: String
}, embedded)

const leg = new mongoose.Schema({
    kind: { type: String, enum: ['direct', 'pickup', 'intercity', 'last_mile', 'return_direct', 'return_pickup', 'return_intercity', 'return_last_mile'] },
    state: { type: String, enum: ['waiting', 'pending', 'assigned', 'in_progress', 'complete', 'cancelled'] },
    milestone: String, agent: String, areaIds: [String], fromHub: String, toHub: String, lane: String,
    fromPoint: { type: [Number], default: undefined }, toPoint: { type: [Number], default: undefined },
    route: { distance: Number, seconds: Number, lines: { type: [[[Number]]], default: undefined } }
}, embedded)
const assignment = new mongoose.Schema({
    id: String, leg: String, agent: String, mode: { type: String, enum: ['automatic', 'manual'] },
    actor: String, at: Date, endedAt: Date, outcome: String
}, embedded)
const logistics = new mongoose.Schema({
    type: { type: String, enum: ['direct', 'hub'] }, provider: String, lane: String,
    originArea: String, destinationArea: String, originHub: String, destinationHub: String,
    originName: String, destinationName: String, activeLeg: Number, coordinationVersion: Number,
    custody: { type: String, enum: ['sender', 'agent', 'hub', 'recipient'] },
    assignmentState: { type: String, enum: ['pending', 'assigned', 'finished', 'cancelled'] },
    legs: [leg], assignments: [assignment]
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
    logistics,
    price: mongoose.Schema.Types.Mixed,
    handoverCode: { type: mongoose.Schema.Types.Mixed, select: false },
    fulfillment: {
        type: new mongoose.Schema({
            attempt: Number,
            failures: { type: [new mongoose.Schema({
                attempt: Number, reason: String, notes: String, rider: String, assignment: String,
                leg: String, custody: String, point: [Number], at: Date
            }, embedded)], default: [] },
            returnException: String,
            transfer: { type: new mongoose.Schema({
                id: String, from: String, to: String, approvedBy: String, requestedAt: Date, releasedAt: Date
            }, embedded), default: undefined },
            deliveryProof: { at: Date, actor: String, assignment: String, attempt: Number, method: String },
            returnProof: { at: Date, actor: String, assignment: String, attempt: Number, method: String }
        }, embedded), default: undefined
    },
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

orderSchema.index({ 'logistics.type': 1, 'logistics.assignmentState': 1, _id: 1 })
orderSchema.index({ 'fulfillment.transfer.to': 1 }, { sparse: true })
orderSchema.index({ 'logistics.assignments.agent': 1, createdAt: -1 })
orderSchema.index({ status: 1, agentId: 1 })
orderSchema.index({ 'logistics.originHub': 1, status: 1 })
orderSchema.index({ 'logistics.destinationHub': 1, status: 1 })

export default mongoose.model('Order', orderSchema)
