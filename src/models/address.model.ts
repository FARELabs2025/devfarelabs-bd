import mongoose, { Document, Schema } from "mongoose";

export type AddressType =
  | "company"
  | "sample"
  | "reporting"
  | "courier"
  | "other";

export interface IAddress extends Document {
  fullAddress: string;
  state: string;
  district: string;
  pincode: string;
  country: string;
  addressType: AddressType;
  isDefault: boolean;
  latitude?: number;
  longitude?: number;
}

const address: Schema = new Schema(
  {
    fullAddress: {
      type: String,
      required: true,
      trim: true,
    },
    state: {
      type: String,
      required: true,
      trim: true,
    },
    district: {
      type: String,
      // required: true,
      trim: true,
    },
    pincode: {
      type: String,
      required: true,
      trim: true,
    },
    country: {
      type: String,
      // required: true,
      trim: true,
    },
    addressType: {
      type: String,
      required: true,
      enum: ["sample", "reporting", "courier", "invoice"],
    },
    latitude: {
      type: Number,
    },
    longitude: {
      type: Number,
    },
    createdAt: {
      type: Date,
      default: Date.now(),
    },
    updatedAt: {
      type: Date,
      default: Date.now(),
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

export default mongoose.model<IAddress>("addresses", address);
