import { Router } from "express";
import authMiddleware from "../../middlewares/auth.middleware";
import roleMiddleware from "../../middlewares/role.middleware";
import validate from "../../middlewares/validate.middleware";
import {
  notificationIdParamValidator,
  notificationQueryValidator,
} from "../../validators/notification.validator";
import * as notificationController from "../../controllers/notification.controller";

const router = Router();

router.use(authMiddleware, roleMiddleware("admin"));

router.get(
  "/",
  notificationQueryValidator,
  validate,
  notificationController.getMyNotifications
);

router.get("/unread-count", notificationController.getUnreadCount);

// Khai báo /read-all trước /:id/read để tránh Express match nhầm "read-all" là :id
router.patch("/read-all", notificationController.markAllAsRead);

router.patch(
  "/:id/read",
  notificationIdParamValidator,
  validate,
  notificationController.markAsRead
);

// Khai báo /clear-read trước /:id để tránh Express match nhầm "clear-read" là :id
router.delete("/clear-read", notificationController.clearRead);

router.delete(
  "/:id",
  notificationIdParamValidator,
  validate,
  notificationController.deleteNotification
);

export default router;
