import mongoose from 'mongoose'

const schema = new mongoose.Schema({
    recipient: { type: String, required: true },
    eventId: { type: String, required: true },
    type: { type: String, required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    orderID: { type: String, required: true },
    reference: { type: String, required: true },
    hub: String,
    assignment: String,
    createdAt: { type: Date, required: true },
    readAt: Date,
    dismissedAt: Date
}, { versionKey: false })
schema.index({ recipient: 1, eventId: 1 }, { unique: true })
schema.index({ recipient: 1, createdAt: -1, _id: -1 })
schema.index({ recipient: 1, dismissedAt: 1, readAt: 1 })

export default mongoose.model('Notification', schema)
