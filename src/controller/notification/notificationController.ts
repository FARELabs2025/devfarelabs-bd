import { Response } from "express";
import notificationModel from "../../models/notification.model";
import { AuthenticatedRequest } from "../../middleware/authMiddleware";
import logger from "../../utils/logger";

export const listNotifications = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ status: false, message: "Unauthorized" });
    }

    const limit = Math.min(Number(req.query.limit) || 30, 100);
    const unreadOnly = String(req.query.unreadOnly || "") === "true";

    const query: Record<string, unknown> = { recipientId: userId };
    if (unreadOnly) query.isRead = false;

    const items = await notificationModel
      .find(query)
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    return res.status(200).json({ status: true, data: items });
  } catch (error) {
    logger.error("listNotifications failed", { error });
    return res.status(500).json({ status: false, message: "Internal server error" });
  }
};

export const unreadCount = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ status: false, message: "Unauthorized" });
    }

    const count = await notificationModel.countDocuments({
      recipientId: userId,
      isRead: false,
    });

    return res.status(200).json({ status: true, data: { count } });
  } catch (error) {
    logger.error("unreadCount failed", { error });
    return res.status(500).json({ status: false, message: "Internal server error" });
  }
};

export const markNotificationRead = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ status: false, message: "Unauthorized" });
    }

    const item = await notificationModel.findOneAndUpdate(
      { _id: req.params.id, recipientId: userId },
      { isRead: true, readAt: new Date() },
      { new: true }
    );

    if (!item) {
      return res.status(404).json({ status: false, message: "Notification not found" });
    }

    return res.status(200).json({ status: true, data: item });
  } catch (error) {
    logger.error("markNotificationRead failed", { error });
    return res.status(500).json({ status: false, message: "Internal server error" });
  }
};

export const markAllNotificationsRead = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ status: false, message: "Unauthorized" });
    }

    const result = await notificationModel.updateMany(
      { recipientId: userId, isRead: false },
      { isRead: true, readAt: new Date() }
    );

    return res.status(200).json({
      status: true,
      message: "All notifications marked as read",
      data: { modifiedCount: result.modifiedCount },
    });
  } catch (error) {
    logger.error("markAllNotificationsRead failed", { error });
    return res.status(500).json({ status: false, message: "Internal server error" });
  }
};
