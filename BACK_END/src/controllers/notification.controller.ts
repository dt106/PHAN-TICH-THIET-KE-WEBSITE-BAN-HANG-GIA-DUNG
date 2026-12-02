import { Request, Response, NextFunction } from "express";
import * as notificationService from "../services/notification.service";

const toPositiveInt = (value: unknown): number | undefined => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
};

const toBoolean = (value: unknown): boolean | undefined => {
  if (value === "true") return true;
  if (value === "false") return false;
  return undefined;
};

export const getMyNotifications = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.userId;
    const result = await notificationService.getUserNotifications(userId, {
      page: toPositiveInt(req.query.page),
      limit: toPositiveInt(req.query.limit),
      isRead: toBoolean(req.query.isRead),
      type:
        typeof req.query.type === "string" ? req.query.type.trim() : undefined,
      search:
        typeof req.query.search === "string"
          ? req.query.search.trim()
          : undefined,
    });

    return res.status(200).json({
      success: true,
      message: "Lấy danh sách thông báo thành công.",
      data: result.notifications,
      pagination: result.pagination,
      unreadCount: result.unreadCount,
    });
  } catch (error) {
    next(error);
  }
};

export const getUnreadCount = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.userId;
    const unreadCount = await notificationService.getUnreadCount(userId);

    return res.status(200).json({
      success: true,
      message: "Lấy số lượng thông báo chưa đọc thành công.",
      data: { unreadCount },
    });
  } catch (error) {
    next(error);
  }
};

export const markAsRead = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.userId;
    const result = await notificationService.markNotificationAsRead(
      userId,
      String(req.params.id)
    );

    return res.status(200).json({
      success: true,
      message: "Đánh dấu thông báo đã đọc thành công.",
      data: result.notification,
      unreadCount: result.unreadCount,
    });
  } catch (error) {
    next(error);
  }
};

export const markAllAsRead = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.userId;
    const result = await notificationService.markAllNotificationsAsRead(userId);

    return res.status(200).json({
      success: true,
      message: "Đánh dấu tất cả thông báo đã đọc thành công.",
      data: { modifiedCount: result.modifiedCount },
      unreadCount: result.unreadCount,
    });
  } catch (error) {
    next(error);
  }
};

export const clearRead = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.userId;
    const result = await notificationService.clearReadNotifications(userId);

    return res.status(200).json({
      success: true,
      message: "Xóa các thông báo đã đọc thành công.",
      data: { deletedCount: result.deletedCount },
      unreadCount: result.unreadCount,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteNotification = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.userId;
    const result = await notificationService.deleteNotification(
      userId,
      String(req.params.id)
    );

    return res.status(200).json({
      success: true,
      message: "Xóa thông báo thành công.",
      data: { id: result.id },
      unreadCount: result.unreadCount,
    });
  } catch (error) {
    next(error);
  }
};
