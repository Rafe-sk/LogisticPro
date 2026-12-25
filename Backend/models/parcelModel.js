import mongoose from 'mongoose'

export const parcelTypes = ['document', 'Box', 'Suitcase', 'Backpack', 'Other']

const measurement = {
    type: Number,
    min: [Number.MIN_VALUE, 'Measurement must be positive'],
    max: 10000,
    required() { return this.parcelType !== 'document' }
}

const parcelSchema = new mongoose.Schema({
    orderID: { type: String, required: true },
    parcelType: { type: String, enum: parcelTypes, required: true },
    weight: { ...measurement, required: true },
    length: measurement,
    breadth: measurement,
    height: measurement,
    fragile: { type: Boolean, default: false },
    description: { type: String, maxlength: 500 }
})

parcelSchema.index({ orderID: 1, _id: 1 })
export default mongoose.model('parcel', parcelSchema)
