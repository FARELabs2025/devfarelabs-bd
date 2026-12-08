import mongoose, { Document, Schema } from "mongoose";

export interface Address {
    full_address: string;
    pin_code: number;
}

export interface CustomerDetails {
    company_name: string;
    gst_no: string;
    mobile_no: string;
    email: string;
    others?: string;
    address: Address[];
}

export interface IProducts {
    item_description: string;
    hsn_sac?: string;
    qty: number;
    rate: number;
    discount: number;
    igst: {
        percentage: number;
        amt: number;
    };
    total_amount: number;
}

export interface IQuotation extends Document {
    quotation_no: string;
    quotation_date: Date;
    place_of_supply: string;
    sales_person: string;
    contact_number: string;
    bill_to: CustomerDetails;
    ship_to: CustomerDetails;
    subject: string;
    products: IProducts[];
    note?: string;
    createdBy: mongoose.Types.ObjectId;
    isActive: boolean;
    safeDelete: boolean;
    createdAt: Date;
    updatedAt: Date;
}

const addressSchema = new Schema<Address>(
    {
        full_address: { type: String, required: true, trim: true },
        pin_code: { type: Number, required: true, min: 100000, max: 999999 },
    },
    { _id: false }
);

const customerDetailsSchema = new Schema<CustomerDetails>(
    {
        company_name: { type: String, required: true, trim: true },
        gst_no: { type: String, required: true, trim: true, uppercase: true },
        mobile_no: { type: String, required: true, trim: true },
        email: { type: String, required: true, trim: true, lowercase: true },
        others: { type: String, trim: true },
        address: {
            type: [addressSchema],
            required: true,
            validate: {
                validator: (addresses: Address[]) =>
                    Array.isArray(addresses) && addresses.length > 0,
                message: "At least one address is required",
            },
        },
    },
    { _id: false }
);

const productSchema = new Schema<IProducts>(
    {
        item_description: { type: String, required: true, trim: true },
        qty: { type: Number, required: true, min: 0 },
        rate: { type: Number, required: true, min: 0 },
        discount: { type: Number, required: true, min: 0, default: 0 },
        igst: {
            percentage: { type: Number, required: true, min: 0, default: 0 },
            amt: { type: Number, required: true, min: 0, default: 0 },
        },
        total_amount: { type: Number, required: true, min: 0 },
    },
    { _id: false }
);

const quotationSchema = new Schema<IQuotation>(
    {
        quotation_no: {
            type: String,
            required: true,
            trim: true,
            unique: true,
            index: true,
        },
        quotation_date: { type: Date, required: true, default: Date.now },
        place_of_supply: { type: String, required: true, trim: true },
        sales_person: { type: String, required: true, trim: true },
        contact_number: { type: String, required: true, trim: true },
        bill_to: { type: customerDetailsSchema, required: true },
        ship_to: { type: customerDetailsSchema, required: true },
        subject: { type: String, required: true, trim: true },
        products: {
            type: [productSchema],
            required: true,
            validate: {
                validator: (products: IProducts[]) =>
                    Array.isArray(products) && products.length > 0,
                message: "At least one product is required in the quotation",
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

quotationSchema.index({ createdBy: 1, createdAt: -1 });

export default mongoose.model<IQuotation>("quotation", quotationSchema);
