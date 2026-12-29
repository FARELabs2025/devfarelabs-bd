import mongoose, { Document, Schema } from "mongoose";

export interface IExecutive extends Document {
    fullName: string;
    isActive: boolean;
    safeDelete: boolean;
}

const executiveSchema = new Schema<IExecutive>(
    {
        fullName: {
            type: String,
            required: true,
            trim: true,
        },
        isActive: {
            type: Boolean,
            default: true,
        },
        safeDelete: {
            type: Boolean,
            default: false,
        },
    },
    {
        timestamps: true,
        versionKey: false,
        strict: false,
    }
);

const Executive = mongoose.models.Executive || mongoose.model<IExecutive>("Executive", executiveSchema);

export default Executive;
