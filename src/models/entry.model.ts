import mongoose, { Document, Schema } from "mongoose";

export interface IEntry extends Document {
    entryNo: string;
    isActive: boolean;
    safeDelete: boolean;
}

const entrySchema = new Schema<IEntry>(
    {
        entryNo: {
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

const Entry = mongoose.models.Entry || mongoose.model<IEntry>("Entry", entrySchema);

export default Entry;
