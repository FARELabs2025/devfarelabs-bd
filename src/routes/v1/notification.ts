import { Router } from "express";
import type { RequestHandler } from "express";
import { authenticateJWT } from "../../middleware/authMiddleware";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  unreadCount,
} from "../../controller/notification/notificationController";

const router = Router();

router.use(authenticateJWT as unknown as RequestHandler);

router.get("/", listNotifications as unknown as RequestHandler);
router.get("/unread-count", unreadCount as unknown as RequestHandler);
router.patch("/:id/read", markNotificationRead as unknown as RequestHandler);
router.post("/read-all", markAllNotificationsRead as unknown as RequestHandler);

export default router;
