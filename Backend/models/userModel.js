import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
    userid:{
        type: String,
    },
    name: {
        type: String,
        maxlength: 120,
    },
    email: {
        type: String,
        required: true,
        unique: true
    },
    password: {
        type: String,
        select: false
    },
    phone: {
        type: String,
        maxlength: 32,
    },
    role: {
        type: String,
        enum: ['user', 'delivery agent', 'admin', 'hub manager'],
        default: 'user',
    },
    roleAssignedByServer: { type: Boolean, default: false, select: false },
    access: { type: String, enum: ['active', 'inactive', 'suspended'], default: 'active' },
    agent: {
        online: Boolean, areas: [String], vehicle: { type: String, enum: ['bike', 'car', 'van', 'truck'] },
        capacity: Number, idleSince: Date,
        location: { point: { type: [Number], default: undefined }, at: Date }
    },
    managedHubs: [String],
    setupPending: Boolean,
    address:{
        type: String,
        maxlength: 500,
    },
    city:{
        type: String,
        maxlength: 120,
    },
    pincode:{
        type: String,
        match: /^[0-9]{6}$/,
    },
    state:{
        type: String,
        maxlength: 120,
    },
    profilePic:{
        type: String,
        default: 'https://media.istockphoto.com/id/1337144146/vector/default-avatar-profile-icon-vector.jpg?s=612x612&w=0&k=20&c=BIbFwuv7FxTWvh5S3vB6bkT0Qv8Vn8N5Ffseq84ClGI='
    },
    recoveryTokenHash: { type: String, select: false },
    recoveryExpiresAt: { type: Date, select: false },
    sessionVersion: { type: Number, default: 0, select: false }
}, {timestamps: true});

userSchema.index({ recoveryTokenHash: 1 }, { sparse: true });

userSchema.index({ email: 1 }, { name: 'email_lookup_ci', collation: { locale: 'en', strength: 2 } });

const userModel = mongoose.model('user', userSchema);
export default userModel;