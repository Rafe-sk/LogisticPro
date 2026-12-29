import mongoose from "mongoose";

const paymentSchema = mongoose.Schema({
    orderID:{
        type:String,
        required: true,
    },
    price:{
        type: Number,
        min: 0,
        required: true
    },
    paymentMethod: {
        type: String,
        enum: ['COD', 'Online'],
        required: true
    },
    paymentStatus: {
        type: String,
        enum: ['Pending', 'Paid'],
        default: 'Pending'
    },
    date: {
        type: Date,
        default: Date.now
    }
}, {timestamps: true});

paymentSchema.index({ orderID: 1, createdAt: -1, _id: -1 });

const paymentModel = mongoose.model('payment', paymentSchema);

export default paymentModel;