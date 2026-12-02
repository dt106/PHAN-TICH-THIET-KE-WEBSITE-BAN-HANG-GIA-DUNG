import { request, toQuery, type Envelope } from "./http.ts";
import type {
  CustomerNotification,
  NotificationListResult,
  NotificationQueryParams,
} from "../types/api.ts";

type NotificationEnvelope<T> = Envelope<T> & {
  unreadCount?: number;
};

async function getNotifications(
  params: NotificationQueryParams = {},
): Promise<NotificationListResult> {
  const response = (await request<CustomerNotification[]>(
    `/api/notifications${toQuery(params)}`,
  )) as NotificationEnvelope<CustomerNotification[]>;

  const notifications = Array.isArray(response.data) ? response.data : [];
  const unreadCount =
    typeof response.unreadCount === "number"
      ? response.unreadCount
      : notifications.filter((item) => !item.isRead).length;

  return {
    notifications,
    pagination: response.pagination ?? {
      page: params.page ?? 1,
      limit: params.limit ?? (notifications.length || 20),
      total: notifications.length,
      totalPages: 1,
    },
    unreadCount,
  };
}

async function getUnreadCount(): Promise<{ unreadCount: number }> {
  const response = await request<{ unreadCount: number }>(
    "/api/notifications/unread-count",
  );
  return {
    unreadCount: Number(response.data?.unreadCount ?? 0),
  };
}

async function markAsRead(
  id: string,
): Promise<{ notification: CustomerNotification; unreadCount: number }> {
  const response = (await request<CustomerNotification>(
    `/api/notifications/${encodeURIComponent(id)}/read`,
    { method: "PATCH" },
  )) as NotificationEnvelope<CustomerNotification>;

  return {
    notification: response.data,
    unreadCount:
      typeof response.unreadCount === "number" ? response.unreadCount : 0,
  };
}

async function markAllAsRead(): Promise<{
  modifiedCount: number;
  unreadCount: number;
}> {
  const response = (await request<{ modifiedCount: number }>(
    "/api/notifications/read-all",
    { method: "PATCH" },
  )) as NotificationEnvelope<{ modifiedCount: number }>;

  return {
    modifiedCount: Number(response.data?.modifiedCount ?? 0),
    unreadCount:
      typeof response.unreadCount === "number" ? response.unreadCount : 0,
  };
}

async function deleteNotification(
  id: string,
): Promise<{ id: string; unreadCount: number }> {
  const response = (await request<{ id: string }>(
    `/api/notifications/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  )) as NotificationEnvelope<{ id: string }>;

  return {
    id: String(response.data?.id ?? id),
    unreadCount:
      typeof response.unreadCount === "number" ? response.unreadCount : 0,
  };
}

async function clearRead(): Promise<{
  deletedCount: number;
  unreadCount: number;
}> {
  const response = (await request<{ deletedCount: number }>(
    "/api/notifications/clear-read",
    { method: "DELETE" },
  )) as NotificationEnvelope<{ deletedCount: number }>;

  return {
    deletedCount: Number(response.data?.deletedCount ?? 0),
    unreadCount:
      typeof response.unreadCount === "number" ? response.unreadCount : 0,
  };
}

export const notificationService = {
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  clearRead,
};

export default notificationService;
