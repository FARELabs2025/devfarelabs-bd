import mongoose, { Document, Schema } from "mongoose";

export type BdNotificationType =
  | "indent_submitted"
  | "indent_approved"
  | "indent_rejected"
  | "indent_po_issued"
  | "indent_sent_to_lab";

export interface IBdNotification extends Document {
  recipientId: mongoose.Types.ObjectId;
  type: BdNotificationType;
  title: string;
  message: string;
  metadata: Record<string, unknown>;
  isRead: boolean;
  readAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const notificationSchema = new Schema<IBdNotification>(
  {
    recipientId: {
      type: Schema.Types.ObjectId,
      ref: "userDetails",
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: [
        "indent_submitted",
        "indent_approved",
        "indent_rejected",
        "indent_po_issued",
        "indent_sent_to_lab",
      ],
      required: true,
    },
    title: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    metadata: { type: Schema.Types.Mixed, default: {} },
    isRead: { type: Boolean, default: false, index: true },
    readAt: { type: Date },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

notificationSchema.index({ recipientId: 1, isRead: 1, createdAt: -1 });

export default mongoose.model<IBdNotification>("bd_notification", notificationSchema);
