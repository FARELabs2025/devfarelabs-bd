
import mongoose, { Document, Schema } from "mongoose";

type Status = "pending" | "in-process" | "complete";

export interface IDocument {
  fileName: string;
  url: string;
  type: string; // Po, qutation, samples, payment proof, etc
  uploadedAt: Date;
}

export interface IJobDetails {
  customerName: string;
  accountManagerName: mongoose.Types.ObjectId;
  sampleDetails: Array<{
    sample: string;
    parameter: string;
  }>;
  documents: IDocument[];
}

export interface IPurchaseOrder {
  poNumber: string;
  poDate: Date;
  poAmount: string;
  documents: IDocument[];
  type: 'tp_lab' | 'customer'
}

export interface CustomerPayment {
  quotation: mongoose.Types.ObjectId;
  documents: IDocument[];
  totalAmt: number;
  payment: Array<{
    amt: number;
    creditedAt: Date;
  }>;
  pruchaseOrder: IPurchaseOrder;
}

export interface ITP_details {
  tp_lab: string;
  tp_address?: string;
  indent: mongoose.Types.ObjectId;
  purchase_order: IPurchaseOrder
  note: string;
}

export interface ITPOrder extends Document {
  jobDetails: IJobDetails;
  tp_detail: ITP_details;
  customerPayment: CustomerPayment;
  status: Status;
  margin: number;
  createdBy: mongoose.Types.ObjectId;
  safeDelete: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const documentSchema = new Schema(
  {
    fileName: { type: String, required: true, trim: true },
    url: { type: String, required: true, trim: true },
    type: { type: String, required: true, trim: true },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const sampleDetailsSchema = new Schema(
  {
    sample: { type: String, required: true, trim: true },
    parameter: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const paymentSchema = new Schema(
  {
    amt: { type: Number, required: true },
    creditedAt: { type: Date, required: true },
  },
  { _id: false }
);

const purchaseOrderSchema = new Schema<IPurchaseOrder>(
  {
    poNumber: { type: String, required: true, trim: true },
    poDate: { type: Date, required: true },
    poAmount: { type: String, required: true, trim: true },
    documents: [documentSchema],
    type: {
      type: String,
      enum: ["tp_lab", "customer"],
      required: true,
    },
  },
  { _id: false }
);

const tpDetailsSchema = new Schema<ITP_details>(
  {
    tp_lab: { type: String, required: true, trim: true },
    tp_address: { type: String, trim: true },
    indent: {
      type: Schema.Types.ObjectId,
      ref: "indent",
      required: true,
    },
    purchase_order: { type: purchaseOrderSchema, required: true },
    note: { type: String, trim: true},
  },
  { _id: false }
);

const tpOrderSchema = new Schema<ITPOrder>(
  {
    jobDetails: {
      customerName: { type: String, required: true, trim: true },
      accountManagerName: {
        type: Schema.Types.ObjectId,
        ref: "userDetails",
        required: true,
      },
      sampleDetails: [sampleDetailsSchema],
      documents: [documentSchema],
    },

    tp_detail: { type: tpDetailsSchema, required: true },

    customerPayment: {
      quotation: {
        type: Schema.Types.ObjectId,
        ref: "quotation",
        required: true,
      },
      documents: [documentSchema],
      totalAmt: { type: Number, required: true },
      payment: [paymentSchema],
      pruchaseOrder: { type: purchaseOrderSchema, required: true },
    },

    status: {
      type: String,
      enum: ["pending", "in-process", "complete"],
      default: "pending",
      index: true,
    },

    margin: { type: Number, default: 0 },

    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "userDetails",
      required: true,
    },

    safeDelete: {
      type: Boolean,
      default: false,
    },

    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

tpOrderSchema.index({ status: 1, createdAt: -1 });
tpOrderSchema.index({ createdBy: 1, createdAt: -1 });

export default mongoose.model<ITPOrder>("tp_order", tpOrderSchema);