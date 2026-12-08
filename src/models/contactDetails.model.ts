import mongoose, { Document, Schema } from "mongoose";

export interface IContactDetails extends Document {
    name: string;
    email?: string;
    mobile: string;
    designation?: string;
    createdAt?: Date;
    updatedAt?: Date;
}

const contactDetailsSchema: Schema<IContactDetails> = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
        },
        email: {
            type: String,
            lowercase: true,
        },
        mobile: {
            type: String,
            required: true,
        },
        designation: {
            type: String,
        },
        createdAt: {
            type: Date,
            default: Date.now()
        },
        updatedAt: {
            type: Date,
            default: Date.now()
        },
    },
    { timestamps: true }
);


export default mongoose.model<IContactDetails>('contactdetails', contactDetailsSchema)
