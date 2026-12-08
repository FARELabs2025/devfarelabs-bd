import mongoose, { Document, Schema } from "mongoose";

export interface IUserDetails extends Document {
    userName: string;
    email: string;
    password: string;
    fullName: string;
    role: mongoose.Types.ObjectId;
    department: string;
    labId?: mongoose.Types.ObjectId;
    designation: string;
    mobile: string;
    signature?: string; // URL or path to signature file
    creditManager?: string; // Credit Manager name (for BD Managers)
    isActive: boolean;
    safeDelete: boolean;
    createdAt: Date;
    updatedAt: Date;
    createdBy: mongoose.Types.ObjectId;
    token: string;
}

const userDetails: Schema = new Schema({
    userName: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    email: {
        type: String,
        required: true,
        lowercase: true,
        trim: true
    },
    password: {
        type: String,
        required: true
    },
    fullName: {
        type: String,
        required: true,
        trim: true
    },
    role: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'UserRole',
        required: true
    },
    department: {
        type: String,
        required: false,
        trim: true
    },
    labId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Lab',
    }, 
    designation: {
        type: String,
        required: false,
        trim: true
    },
    mobile: {
        type: String,
        required: true,
        trim: true
    },
    isActive: {
        type: Boolean,
        default: true
    },
    safeDelete: {
        type: Boolean,
        default: false
    },
    createdBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'userDetails',
        required: true
    },
    createdAt:{
        type: Date,
        default: Date.now()
    },
    updatedAt: {
        type: Date,
        default: Date.now()
    },
    token: {
        type: String,
        required: false
    },
    signature: {
        type: String,
        required: false,
        trim: true
    },
    creditManager: {
        type: String,
        required: false,
        trim: true
    }
}, {
    timestamps: true,
    versionKey: false
});

export default mongoose.model<IUserDetails>('userDetails', userDetails);
