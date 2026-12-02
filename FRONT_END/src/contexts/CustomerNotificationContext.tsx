import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { showToast } from "../components/common/index.ts";
import { notificationService } from "../services/notification.service.ts";
import { readToken } from "../services/session.ts";
import { connectSocket, getSocket } from "../services/socket/socketClient.ts";
import type { CustomerNotification } from "../types/api.ts";
import { useAuth } from "./useAuth.ts";

export type CustomerNotificationContextValue = {
  notifications: CustomerNotification[];
  unreadCount: number;
  loading: boolean;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  deleteNotification: (id: string) => Promise<void>;
  refresh: () => Promise<void>;
};

const CustomerNotificationContext =
  createContext<CustomerNotificationContextValue | null>(null);

const RECENT_NOTIFICATION_LIMIT = 15;
const MAX_STORED_NOTIFICATIONS = 50;

function getNotificationToastVariant(
  notification: CustomerNotification,
): "success" | "warning" {
  const combined = `${notification.title} ${notification.content ?? ""}`.toLowerCase();
  if (
    combined.includes("hủy") ||
    combined.includes("thất bại") ||
    combined.includes("chưa thành công") ||
    combined.includes("lỗi")
  ) {
    return "warning";
  }
  return "success";
}

function normalizeIncomingNotification(
  raw: CustomerNotification & { _id?: string },
): CustomerNotification | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const id = String(raw.id || raw._id || "").trim();
  if (!id) {
    return null;
  }
  return {
    ...raw,
    id,
  };
}

export function CustomerNotificationProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const [notifications, setNotifications] = useState<CustomerNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);

  const seenIdsRef = useRef<Set<string>>(new Set());
  const activeUserIdRef = useRef<string | null>(userId);

  useEffect(() => {
    activeUserIdRef.current = userId;
  }, [userId]);

  const refresh = useCallback(async () => {
    const token = readToken();
    if (!userId || !token) {
      return;
    }

    setLoading(true);
    try {
      const result = await notificationService.getNotifications({
        limit: RECENT_NOTIFICATION_LIMIT,
      });

      if (activeUserIdRef.current !== userId || !readToken()) {
        return;
      }

      const nextList = result.notifications;
      for (const item of nextList) {
        if (item.id) {
          seenIdsRef.current.add(item.id);
        }
      }

      setNotifications(nextList);
      setUnreadCount(result.unreadCount);
    } catch (error) {
      console.warn("Không thể tải thông báo khách hàng:", error);
    } finally {
      if (activeUserIdRef.current === userId) {
        setLoading(false);
      }
    }
  }, [userId]);

  useEffect(() => {
    const token = readToken();
    if (!userId || !token) {
      seenIdsRef.current.clear();
      queueMicrotask(() => {
        setNotifications([]);
        setUnreadCount(0);
        setLoading(false);
      });
      return;
    }

    let cancelled = false;
    let hasConnectedOnce = false;

    connectSocket();
    const socket = getSocket();

    if (socket.connected) {
      hasConnectedOnce = true;
    }

    queueMicrotask(() => {
      if (!cancelled) {
        void refresh();
      }
    });

    const handleConnect = () => {
      if (hasConnectedOnce && !cancelled) {
        void refresh();
      }
      hasConnectedOnce = true;
    };

    const handleNotificationNew = (
      rawNotification: CustomerNotification & { _id?: string },
    ) => {
      if (cancelled) return;
      const normalized = normalizeIncomingNotification(rawNotification);
      if (!normalized) return;

      if (seenIdsRef.current.has(normalized.id)) {
        return;
      }
      seenIdsRef.current.add(normalized.id);

      setNotifications((prev) => {
        if (prev.some((item) => item.id === normalized.id)) {
          return prev;
        }
        return [normalized, ...prev].slice(0, MAX_STORED_NOTIFICATIONS);
      });

      if (!normalized.isRead) {
        setUnreadCount((prev) => prev + 1);
      }

      showToast(normalized.title, getNotificationToastVariant(normalized));
    };

    socket.on("connect", handleConnect);
    socket.on("notification:new", handleNotificationNew);

    return () => {
      cancelled = true;
      socket.off("connect", handleConnect);
      socket.off("notification:new", handleNotificationNew);
    };
  }, [userId, refresh]);

  const markAsRead = useCallback(async (id: string) => {
    const result = await notificationService.markAsRead(id);
    const now = new Date().toISOString();

    setNotifications((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              ...(result.notification ?? {}),
              id: item.id,
              isRead: true,
              readAt: result.notification?.readAt ?? item.readAt ?? now,
              updatedAt: result.notification?.updatedAt ?? now,
            }
          : item,
      ),
    );
    setUnreadCount(result.unreadCount);
  }, []);

  const markAllAsRead = useCallback(async () => {
    const result = await notificationService.markAllAsRead();
    const now = new Date().toISOString();

    setNotifications((prev) =>
      prev.map((item) =>
        item.isRead
          ? item
          : {
              ...item,
              isRead: true,
              readAt: item.readAt ?? now,
              updatedAt: now,
            },
      ),
    );
    setUnreadCount(result.unreadCount);
  }, []);

  const deleteNotification = useCallback(async (id: string) => {
    const result = await notificationService.deleteNotification(id);
    seenIdsRef.current.delete(id);
    setNotifications((prev) => prev.filter((item) => item.id !== id));
    setUnreadCount(result.unreadCount);
  }, []);

  const value = useMemo<CustomerNotificationContextValue>(
    () => ({
      notifications,
      unreadCount,
      loading,
      markAsRead,
      markAllAsRead,
      deleteNotification,
      refresh,
    }),
    [
      notifications,
      unreadCount,
      loading,
      markAsRead,
      markAllAsRead,
      deleteNotification,
      refresh,
    ],
  );

  return (
    <CustomerNotificationContext.Provider value={value}>
      {children}
    </CustomerNotificationContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useCustomerNotifications(): CustomerNotificationContextValue {
  const value = useContext(CustomerNotificationContext);
  if (!value) {
    throw new Error(
      "useCustomerNotifications must be used inside CustomerNotificationProvider",
    );
  }
  return value;
}
