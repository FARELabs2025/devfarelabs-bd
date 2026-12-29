import mongoose, { Document, Schema } from "mongoose";

export interface IRaised {
    name?: string;
    contact_no: string;
    email: string;
    full_address: string;
}

export interface IProduct {
    item_description: string;
    hsn_sac?: string;
    qty: number;
    rate: number;
    c_gst?: number;
    s_gst?: number;
    amount: number;
}

export interface IIndent extends Document {
    indent_no: string;
    indent_date: Date;
    place_of_supply: string;
    department_name: string;
    contact_no: string;
    indent_raised_to: IRaised;
    indent_raised_by: IRaised;
    subject: string;
    indent_product: IProduct[];
    note?: string;
    status: 'pending' | 'approved';
    createdBy: mongoose.Types.ObjectId;
    isActive: boolean;
    safeDelete: boolean;
    createdAt: Date;
    updatedAt: Date;
}

const raisedSchema = new Schema<IRaised>(
    {
        name: { type: String, trim: true },
        contact_no: { type: String, required: true, trim: true },
        email: { type: String, required: true, trim: true, lowercase: true },
        full_address: { type: String, required: true, trim: true },
    },
    { _id: false }
);

const productSchema = new Schema<IProduct>(
    {
        item_description: { type: String, required: true, trim: true },
        hsn_sac: { type: String, required: true, trim: true },
        qty: { type: Number, required: true, min: 0 },
        rate: { type: Number, required: true, min: 0 },
        c_gst: { type: Number, required: true, min: 0, default: 0 },
        s_gst: { type: Number, required: true, min: 0, default: 0 },
        amount: { type: Number, required: true, min: 0 },
    },
    { _id: false }
);

const indentSchema = new Schema<IIndent>(
    {
        indent_no: {
            type: String,
            required: true,
            trim: true,
            unique: true,
            index: true,
        },
        indent_date: { type: Date, required: true, default: Date.now },
        place_of_supply: { type: String, required: true, trim: true },
        department_name: { type: String, required: true, trim: true },
        contact_no: { type: String, required: true, trim: true },
        indent_raised_to: { type: raisedSchema, required: true },
        indent_raised_by: { type: raisedSchema, required: true },
        subject: { type: String, required: true, trim: true },
        indent_product: {
            type: [productSchema],
            required: true,
            validate: {
                validator: (products: IProduct[]) =>
                    Array.isArray(products) && products.length > 0,
                message: "At least one product is required in the indent",
            },
        },
        note: { type: String, trim: true },
        createdBy: {
            type: Schema.Types.ObjectId,
            ref: "userDetails",
            required: true,
        },
        isActive: { type: Boolean, default: true },
        safeDelete: { type: Boolean, default: false },
    },
    {
        timestamps: true,
        versionKey: false,
    }
);

indentSchema.index({ createdBy: 1, createdAt: -1 });
export default mongoose.model<IIndent>("indent", indentSchema);
