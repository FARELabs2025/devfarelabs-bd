import mongoose, { Document, Schema } from "mongoose";

export interface ICustomerDetails extends Document {
  company_name: string;
  addresses: {
    fullAddress: string;
    state: string;
    district: string;
    pincode: string;
    country: string;
  }[];
  contact_details: {
    name: string;
    email: string;
    mobile: string;
    designation: string;
  }[];
  gst_number: string;
  managerId: mongoose.Types.ObjectId;
  createdBy: mongoose.Types.ObjectId;
  isActive: boolean;
  safeDelete: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

const AddressSchema = new Schema(
  {
    fullAddress: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    district: { type: String, required: true, trim: true },
    pincode: { type: String, required: true, trim: true },
    country: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const ContactDetailsSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
    },
    mobile: {
      type: String,
      required: true,
    },
    designation: { type: String, trim: true },
  },
  { _id: false }
);

const CustomerDetailsSchema = new Schema<ICustomerDetails>(
  {
    company_name: { type: String, required: true, trim: true },
    addresses: { type: [AddressSchema], required: true, default: [] },
    contact_details: { type: [ContactDetailsSchema], required: true, default: [] },
    gst_number: { 
      type: String, 
      trim: true, 
      unique: true, 
      sparse: true,
      set: (value: string | null | undefined) => {
        // Normalize empty strings to null for consistent handling
        if (!value || (typeof value === 'string' && value.trim() === '')) {
          return null;
        }
        return value.trim();
      }
    },
    managerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'userDetails',
      required: true
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'userDetails',
      required: true
    },
    isActive: { type: Boolean, default: true },
    safeDelete: {
      type: Boolean,
      default: false
    }
  },
  { timestamps: true }
);


export const CustomerDetails = mongoose.model<ICustomerDetails>(
  "customer_details",
  CustomerDetailsSchema
);