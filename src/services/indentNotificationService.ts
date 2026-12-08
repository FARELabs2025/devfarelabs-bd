import mongoose from "mongoose";
import notificationModel, {
  BdNotificationType,
} from "../models/notification.model";
import userDetailsModel from "../models/userDetails.model";
import userRolesModel from "../models/userRoles.model";
import logger from "../utils/logger";

const ROLE_ALIASES: Record<string, string[]> = {
  compliance: ["compliance"],
  purchase: ["purchase"],
  management: ["management"],
  manager: ["manager"],
  bd: ["bd"],
};

async function findUserIdsByRoleName(roleKey: string): Promise<string[]> {
  const aliases = ROLE_ALIASES[roleKey.toLowerCase()] || [roleKey.toLowerCase()];
  const roles = await userRolesModel.find({
    safeDelete: { $ne: true },
    isActive: true,
  });

  const matchingRoleIds = roles
    .filter((r) => aliases.includes((r.roleName || "").toLowerCase()))
    .map((r) => r._id);

  if (!matchingRoleIds.length) return [];

  const users = await userDetailsModel.find({
    role: { $in: matchingRoleIds },
    isActive: true,
    safeDelete: { $ne: true },
  }).select("_id");

  return users.map((u) => String(u._id));
}

export async function notifyUsers(params: {
  recipientIds: Array<string | mongoose.Types.ObjectId | undefined | null>;
  type: BdNotificationType;
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
}) {
  const uniqueIds = Array.from(
    new Set(
      params.recipientIds
        .filter(Boolean)
        .map((id) => String(id))
    )
  );

  if (!uniqueIds.length) return;

  try {
    await notificationModel.insertMany(
      uniqueIds.map((recipientId) => ({
        recipientId,
        type: params.type,
        title: params.title,
        message: params.message,
        metadata: params.metadata || {},
        isRead: false,
      }))
    );
  } catch (error) {
    logger.error("Failed to create indent notifications", {
      service: "indentNotificationService",
      error,
      type: params.type,
    });
  }
}

export async function notifyRoleUsers(
  roleKey: string,
  payload: {
    type: BdNotificationType;
    title: string;
    message: string;
    metadata?: Record<string, unknown>;
  }
) {
  const ids = await findUserIdsByRoleName(roleKey);
  await notifyUsers({ recipientIds: ids, ...payload });
}

async function notifyBdAndManager(params: {
  userId?: mongoose.Types.ObjectId | string;
  managerId?: mongoose.Types.ObjectId | string;
  type: BdNotificationType;
  title: string;
  message: string;
  indentId: string;
  indentNumber: string;
  ssfNumber?: string;
  companyName?: string;
  status: string;
  remark?: string;
}) {
  const baseMeta = {
    indentId: params.indentId,
    indentNumber: params.indentNumber,
    ssfNumber: params.ssfNumber,
    companyName: params.companyName,
    status: params.status,
    remark: params.remark,
  };

  if (params.userId) {
    await notifyUsers({
      recipientIds: [params.userId],
      type: params.type,
      title: params.title,
      message: params.message,
      metadata: {
        ...baseMeta,
        deepLink: `/bd/indents/${params.indentId}`,
      },
    });
  }

  if (params.managerId && String(params.managerId) !== String(params.userId)) {
    await notifyUsers({
      recipientIds: [params.managerId],
      type: params.type,
      title: params.title,
      message: params.message,
      metadata: {
        ...baseMeta,
        deepLink: `/manager/indents/${params.indentId}`,
      },
    });
  }
}

export async function notifyIndentSubmitted(indent: {
  _id: mongoose.Types.ObjectId | string;
  indentNumber: string;
  ssfNumber?: string;
  companyName?: string;
}) {
  await notifyRoleUsers("compliance", {
    type: "indent_submitted",
    title: "Indent pending approval",
    message: `Indent ${indent.indentNumber} for ${indent.companyName || "customer"} is awaiting compliance review.`,
    metadata: {
      indentId: String(indent._id),
      indentNumber: indent.indentNumber,
      ssfNumber: indent.ssfNumber,
      companyName: indent.companyName,
      status: "pending_approval",
      deepLink: `/compliance/indents/${indent._id}`,
    },
  });
}

export async function notifyIndentApproved(indent: {
  _id: mongoose.Types.ObjectId | string;
  indentNumber: string;
  ssfNumber?: string;
  companyName?: string;
  userId?: mongoose.Types.ObjectId | string;
  managerId?: mongoose.Types.ObjectId | string;
}) {
  await notifyBdAndManager({
    userId: indent.userId,
    managerId: indent.managerId,
    type: "indent_approved",
    title: "Indent approved",
    message: `Indent ${indent.indentNumber} has been approved by Compliance.`,
    indentId: String(indent._id),
    indentNumber: indent.indentNumber,
    ssfNumber: indent.ssfNumber,
    companyName: indent.companyName,
    status: "po_pending",
  });

  await notifyRoleUsers("purchase", {
    type: "indent_approved",
    title: "Indent ready for PO",
    message: `Indent ${indent.indentNumber} is approved and waiting for purchase order.`,
    metadata: {
      indentId: String(indent._id),
      indentNumber: indent.indentNumber,
      ssfNumber: indent.ssfNumber,
      companyName: indent.companyName,
      status: "po_pending",
      deepLink: `/purchase/indents/${indent._id}`,
    },
  });
}

export async function notifyIndentRejected(indent: {
  _id: mongoose.Types.ObjectId | string;
  indentNumber: string;
  ssfNumber?: string;
  companyName?: string;
  userId?: mongoose.Types.ObjectId | string;
  managerId?: mongoose.Types.ObjectId | string;
  remark?: string;
}) {
  await notifyBdAndManager({
    userId: indent.userId,
    managerId: indent.managerId,
    type: "indent_rejected",
    title: "Indent rejected",
    message: `Indent ${indent.indentNumber} was rejected${indent.remark ? `: ${indent.remark}` : "."}`,
    indentId: String(indent._id),
    indentNumber: indent.indentNumber,
    ssfNumber: indent.ssfNumber,
    companyName: indent.companyName,
    status: "rejected",
    remark: indent.remark,
  });
}

export async function notifyPoIssued(indent: {
  _id: mongoose.Types.ObjectId | string;
  indentNumber: string;
  ssfNumber?: string;
  companyName?: string;
  userId?: mongoose.Types.ObjectId | string;
  managerId?: mongoose.Types.ObjectId | string;
}) {
  await notifyBdAndManager({
    userId: indent.userId,
    managerId: indent.managerId,
    type: "indent_po_issued",
    title: "Purchase order issued",
    message: `PO created for indent ${indent.indentNumber}.`,
    indentId: String(indent._id),
    indentNumber: indent.indentNumber,
    ssfNumber: indent.ssfNumber,
    companyName: indent.companyName,
    status: "po_issued",
  });
}

export async function notifySentToLab(indent: {
  _id: mongoose.Types.ObjectId | string;
  indentNumber: string;
  ssfNumber?: string;
  companyName?: string;
  userId?: mongoose.Types.ObjectId | string;
}) {
  await notifyUsers({
    recipientIds: [indent.userId],
    type: "indent_sent_to_lab",
    title: "Indent sent to 3rd party lab",
    message: `PO for indent ${indent.indentNumber} has been sent to the 3rd party lab.`,
    metadata: {
      indentId: String(indent._id),
      indentNumber: indent.indentNumber,
      ssfNumber: indent.ssfNumber,
      companyName: indent.companyName,
      status: "sent_to_lab",
      deepLink: `/bd/indents/${indent._id}`,
    },
  });
}
