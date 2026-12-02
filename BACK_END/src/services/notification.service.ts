import { Types } from "mongoose";
import Notification, {
  NotificationReferenceType,
  NotificationType,
} from "../models/Notification.model";
import User from "../models/User.model";
import { emitNotificationToUser } from "../socket/socketEmitter";
import AppError from "../utils/appError";

export interface NotificationDTO {
  id: string;
  userId: string;
  senderId: string | null;
  senderName: string | null;
  type: NotificationType;
  title: string;
  content: string | null;
  referenceType: NotificationReferenceType | null;
  referenceId: string | null;
  actionUrl: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotifyUserInput {
  userId: string;
  senderId?: string | null;
  type: NotificationType;
  title: string;
  content?: string | null;
  referenceType?: NotificationReferenceType | null;
  referenceId?: string | null;
  actionUrl?: string | null;
}

export interface NotificationQueryInput {
  page?: number;
  limit?: number;
  isRead?: boolean;
  type?: NotificationType | string;
  search?: string;
}

export interface NotificationPaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const formatCurrencyVnd = (amount: number): string =>
  `${new Intl.NumberFormat("vi-VN").format(amount)}đ`;

/**
 * Thực thi tác vụ Notification/Socket non-blocking: mọi lỗi chỉ ghi cảnh báo,
 * tuyệt đối không làm gián đoạn luồng DB chính.
 */
export const runNotificationSafely = async (
  context: string,
  task: () => Promise<unknown> | unknown
): Promise<void> => {
  try {
    await task();
  } catch (err) {
    console.warn(`[Notification/Socket] ${context}:`, err);
  }
};

const toObjectId = (value: string, fieldName: string): Types.ObjectId => {
  if (!Types.ObjectId.isValid(value)) {
    throw new AppError(400, `${fieldName} không hợp lệ.`);
  }
  return new Types.ObjectId(value);
};

const toIsoStringOrNull = (value: unknown): string | null => {
  if (!value) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

/**
 * Chuẩn hóa document Notification (Mongoose Document hoặc lean object) sang NotificationDTO camelCase.
 */
export const formatNotificationDTO = (
  doc: any,
  senderNameOverride?: string | null
): NotificationDTO => {
  const rawSender = doc?.senderId;
  let senderId: string | null = null;
  let senderName: string | null = null;

  if (rawSender == null) {
    senderId = null;
    senderName =
      senderNameOverride !== undefined ? senderNameOverride : "Hệ thống";
  } else if (
    typeof rawSender === "object" &&
    !(rawSender instanceof Types.ObjectId) &&
    ("_id" in rawSender || "id" in rawSender)
  ) {
    senderId = String(rawSender._id ?? rawSender.id);
    senderName =
      senderNameOverride !== undefined
        ? senderNameOverride
        : typeof rawSender.name === "string"
        ? rawSender.name
        : null;
  } else {
    senderId = String(rawSender);
    senderName =
      senderNameOverride !== undefined ? senderNameOverride : null;
  }

  const rawUserId = doc?.userId;
  const userId =
    rawUserId &&
    typeof rawUserId === "object" &&
    !(rawUserId instanceof Types.ObjectId) &&
    ("_id" in rawUserId || "id" in rawUserId)
      ? String(rawUserId._id ?? rawUserId.id)
      : String(rawUserId);

  const nowIso = new Date().toISOString();

  return {
    id: String(doc?._id ?? doc?.id),
    userId,
    senderId,
    senderName,
    type: doc.type,
    title: String(doc.title),
    content: doc.content ?? null,
    referenceType: doc.referenceType ?? null,
    referenceId: doc.referenceId ? String(doc.referenceId) : null,
    actionUrl: doc.actionUrl ?? null,
    isRead: Boolean(doc.isRead),
    readAt: toIsoStringOrNull(doc.readAt),
    createdAt: toIsoStringOrNull(doc.createdAt) ?? nowIso,
    updatedAt: toIsoStringOrNull(doc.updatedAt) ?? nowIso,
  };
};

/**
 * Tạo thông báo cho 1 người dùng (DB-First) và phát Socket notification:new tới room user:{userId}.
 */
export const notifyUser = async (
  input: NotifyUserInput
): Promise<NotificationDTO> => {
  const userObjectId = toObjectId(input.userId, "userId");
  const senderObjectId = input.senderId
    ? toObjectId(input.senderId, "senderId")
    : null;
  const referenceObjectId = input.referenceId
    ? toObjectId(input.referenceId, "referenceId")
    : null;

  const created = await Notification.create({
    userId: userObjectId,
    senderId: senderObjectId,
    type: input.type,
    title: input.title,
    content: input.content ?? null,
    referenceType: input.referenceType ?? null,
    referenceId: referenceObjectId,
    actionUrl: input.actionUrl ?? null,
  });

  await created.populate("senderId", "name");

  const dto = formatNotificationDTO(created);
  emitNotificationToUser(userObjectId.toString(), dto);

  return dto;
};

/**
 * Tạo bản ghi Notification độc lập cho từng Admin đang active (DB-First)
 * và phát Socket notification:new tới từng room user:{adminId}.
 */
export const notifyAdmins = async (
  input: Omit<NotifyUserInput, "userId">
): Promise<NotificationDTO[]> => {
  const admins = await User.find({ role: "admin", status: "active" })
    .select("_id")
    .lean();

  if (admins.length === 0) {
    return [];
  }

  const senderObjectId = input.senderId
    ? toObjectId(input.senderId, "senderId")
    : null;
  const referenceObjectId = input.referenceId
    ? toObjectId(input.referenceId, "referenceId")
    : null;

  let resolvedSenderName: string | null = "Hệ thống";
  if (senderObjectId) {
    const sender = await User.findById(senderObjectId).select("name").lean();
    resolvedSenderName = sender?.name ? String(sender.name) : null;
  }

  const docsPayload = admins.map((admin) => ({
    userId: admin._id,
    senderId: senderObjectId,
    type: input.type,
    title: input.title,
    content: input.content ?? null,
    referenceType: input.referenceType ?? null,
    referenceId: referenceObjectId,
    actionUrl: input.actionUrl ?? null,
  }));

  const createdDocs = await Notification.insertMany(docsPayload);

  const dtos: NotificationDTO[] = [];
  for (const doc of createdDocs) {
    const dto = formatNotificationDTO(doc, resolvedSenderName);
    emitNotificationToUser(doc.userId.toString(), dto);
    dtos.push(dto);
  }

  return dtos;
};

/**
 * Đếm số thông báo chưa đọc của người dùng.
 */
export const getUnreadCount = async (userId: string): Promise<number> => {
  const userObjectId = toObjectId(userId, "userId");
  return Notification.countDocuments({ userId: userObjectId, isRead: false });
};

/**
 * Lấy danh sách thông báo của người dùng kèm phân trang và unreadCount.
 */
export const getUserNotifications = async (
  userId: string,
  query: NotificationQueryInput = {}
): Promise<{
  notifications: NotificationDTO[];
  pagination: NotificationPaginationMeta;
  unreadCount: number;
}> => {
  const userObjectId = toObjectId(userId, "userId");
  const page = query.page && query.page > 0 ? query.page : 1;
  const limit =
    query.limit && query.limit > 0 ? Math.min(query.limit, 100) : 20;

  const filter: Record<string, unknown> = {
    userId: userObjectId,
  };

  if (typeof query.isRead === "boolean") {
    filter.isRead = query.isRead;
  }

  if (query.type) {
    filter.type = query.type;
  }

  const trimmedSearch = query.search?.trim();
  if (trimmedSearch) {
    const regex = new RegExp(escapeRegex(trimmedSearch), "i");
    filter.$or = [{ title: regex }, { content: regex }];
  }

  const [docs, total, unreadCount] = await Promise.all([
    Notification.find(filter)
      .populate("senderId", "name")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ userId: userObjectId, isRead: false }),
  ]);

  return {
    notifications: docs.map((doc) => formatNotificationDTO(doc)),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
    unreadCount,
  };
};

/**
 * Đánh dấu 1 thông báo thuộc sở hữu của userId là đã đọc.
 */
export const markNotificationAsRead = async (
  userId: string,
  notificationId: string
): Promise<{ notification: NotificationDTO; unreadCount: number }> => {
  const userObjectId = toObjectId(userId, "userId");
  const notifObjectId = toObjectId(notificationId, "notificationId");

  const doc = await Notification.findOne({
    _id: notifObjectId,
    userId: userObjectId,
  });

  if (!doc) {
    throw new AppError(404, "Thông báo không tồn tại hoặc không thuộc về bạn.");
  }

  if (!doc.isRead || !doc.readAt) {
    doc.isRead = true;
    doc.readAt = doc.readAt ?? new Date();
    await doc.save();
  }

  await doc.populate("senderId", "name");

  const unreadCount = await getUnreadCount(userId);
  return {
    notification: formatNotificationDTO(doc),
    unreadCount,
  };
};

/**
 * Đánh dấu tất cả thông báo chưa đọc của userId là đã đọc.
 */
export const markAllNotificationsAsRead = async (
  userId: string
): Promise<{ modifiedCount: number; unreadCount: number }> => {
  const userObjectId = toObjectId(userId, "userId");

  const result = await Notification.updateMany(
    { userId: userObjectId, isRead: false },
    { $set: { isRead: true, readAt: new Date() } }
  );

  return {
    modifiedCount: result.modifiedCount ?? 0,
    unreadCount: 0,
  };
};

/**
 * Xóa tất cả thông báo đã đọc của userId.
 */
export const clearReadNotifications = async (
  userId: string
): Promise<{ deletedCount: number; unreadCount: number }> => {
  const userObjectId = toObjectId(userId, "userId");

  const result = await Notification.deleteMany({
    userId: userObjectId,
    isRead: true,
  });

  const unreadCount = await getUnreadCount(userId);
  return {
    deletedCount: result.deletedCount ?? 0,
    unreadCount,
  };
};

/**
 * Xóa 1 thông báo thuộc sở hữu của userId.
 */
export const deleteNotification = async (
  userId: string,
  notificationId: string
): Promise<{ id: string; unreadCount: number }> => {
  const userObjectId = toObjectId(userId, "userId");
  const notifObjectId = toObjectId(notificationId, "notificationId");

  const deleted = await Notification.findOneAndDelete({
    _id: notifObjectId,
    userId: userObjectId,
  });

  if (!deleted) {
    throw new AppError(404, "Thông báo không tồn tại hoặc không thuộc về bạn.");
  }

  const unreadCount = await getUnreadCount(userId);
  return {
    id: deleted._id.toString(),
    unreadCount,
  };
};
