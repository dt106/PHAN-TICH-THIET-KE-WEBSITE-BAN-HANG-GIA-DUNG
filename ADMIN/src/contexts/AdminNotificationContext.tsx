import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { useAuth } from './AuthContext';
import { useToast } from '../components/ui/feedback/ToastProvider';
import { notificationsService } from '../services/notifications/notifications.service';
import { connectSocket } from '../services/socket/socketClient';
import { playNotificationChime } from '../utils/chatSound';
import type { AdminNotification } from '../types/notification.types';

interface AdminNotificationContextValue {
  notifications: AdminNotification[];
  unreadCount: number;
  isLoading: boolean;
  isSocketConnected: boolean;
  refreshNotifications: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  deleteNotification: (id: string) => Promise<void>;
  clearRead: () => Promise<void>;
}

const AdminNotificationContext = createContext<
  AdminNotificationContextValue | undefined
>(undefined);

const HEADER_NOTIFICATION_LIMIT = 15;

function isWarningNotification(notification: AdminNotification): boolean {
  if (notification.type === 'stock') {
    return true;
  }

  const titleLower = notification.title.toLowerCase();
  return (
    titleLower.includes('hủy') ||
    titleLower.includes('thất bại') ||
    titleLower.includes('lỗi')
  );
}

function mergeNotifications(
  incoming: AdminNotification[],
  existing: AdminNotification[],
): AdminNotification[] {
  const byId = new Map<string, AdminNotification>();

  for (const item of existing) {
    if (item?.id) {
      byId.set(String(item.id), item);
    }
  }

  for (const item of incoming) {
    if (item?.id) {
      byId.set(String(item.id), item);
    }
  }

  return Array.from(byId.values()).sort(
    (a, b) =>
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

export function AdminNotificationProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { isAuthenticated, user } = useAuth();
  const { info: showInfoToast, warning: showWarningToast } = useToast();

  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isSocketConnected, setIsSocketConnected] = useState(false);

  const seenIdsRef = useRef<Set<string>>(new Set());
  const toastRef = useRef({ info: showInfoToast, warning: showWarningToast });

  useEffect(() => {
    toastRef.current = { info: showInfoToast, warning: showWarningToast };
  }, [showInfoToast, showWarningToast]);

  const userKey = user?._id || user?.id || '';

  const refreshNotifications = useCallback(
    async (signal?: AbortSignal) => {
      if (!isAuthenticated) {
        return;
      }

      setIsLoading(true);
      try {
        const response = await notificationsService.getNotifications(
          { limit: HEADER_NOTIFICATION_LIMIT },
          { signal },
        );

        const list = Array.isArray(response.data) ? response.data : [];
        for (const item of list) {
          if (item?.id) {
            seenIdsRef.current.add(String(item.id));
          }
        }

        setNotifications(list);
        if (typeof response.unreadCount === 'number') {
          setUnreadCount(response.unreadCount);
        } else {
          setUnreadCount(list.filter((item) => !item.isRead).length);
        }
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
          return;
        }
        console.warn('Không thể tải thông báo Admin:', error);
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [isAuthenticated],
  );

  useEffect(() => {
    if (!isAuthenticated) {
      seenIdsRef.current.clear();
      queueMicrotask(() => {
        setNotifications([]);
        setUnreadCount(0);
        setIsLoading(false);
        setIsSocketConnected(false);
      });
      return;
    }

    const controller = new AbortController();
    let hasConnectedOnce = false;

    const socket = connectSocket();

    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      setIsSocketConnected(socket.connected);
      void refreshNotifications(controller.signal);
    });

    const handleConnect = () => {
      setIsSocketConnected(true);
      if (hasConnectedOnce) {
        void refreshNotifications(controller.signal);
      }
      hasConnectedOnce = true;
    };

    const handleDisconnect = () => {
      setIsSocketConnected(false);
    };

    const handleNotificationNew = (rawNotification: AdminNotification) => {
      if (!rawNotification || typeof rawNotification !== 'object') {
        return;
      }

      const notifId = String(rawNotification.id || '').trim();
      if (!notifId) {
        return;
      }

      if (seenIdsRef.current.has(notifId)) {
        return;
      }
      seenIdsRef.current.add(notifId);

      const normalizedNotification: AdminNotification = {
        ...rawNotification,
        id: notifId,
      };

      setNotifications((current) =>
        mergeNotifications([normalizedNotification], current).slice(0, 50),
      );

      if (!normalizedNotification.isRead) {
        setUnreadCount((current) => current + 1);
      }

      playNotificationChime();

      if (isWarningNotification(normalizedNotification)) {
        toastRef.current.warning(
          normalizedNotification.title,
          normalizedNotification.content ?? undefined,
        );
      } else {
        toastRef.current.info(
          normalizedNotification.title,
          normalizedNotification.content ?? undefined,
        );
      }
    };

    if (socket.connected) {
      hasConnectedOnce = true;
    }

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('notification:new', handleNotificationNew);

    return () => {
      controller.abort();
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('notification:new', handleNotificationNew);
    };
  }, [isAuthenticated, userKey, refreshNotifications]);

  const markAsRead = useCallback(async (id: string) => {
    const response = await notificationsService.markAsRead(id);
    const updated = response.data;
    const now = new Date().toISOString();

    setNotifications((current) =>
      current.map((item) =>
        item.id === id
          ? {
              ...item,
              ...(updated ?? {}),
              id: item.id,
              isRead: true,
              readAt: updated?.readAt ?? item.readAt ?? now,
              updatedAt: updated?.updatedAt ?? now,
            }
          : item,
      ),
    );

    if (typeof response.unreadCount === 'number') {
      setUnreadCount(response.unreadCount);
    } else {
      setUnreadCount((current) => Math.max(0, current - 1));
    }
  }, []);

  const markAllAsRead = useCallback(async () => {
    const response = await notificationsService.markAllAsRead();
    const now = new Date().toISOString();

    setNotifications((current) =>
      current.map((item) =>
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

    setUnreadCount(
      typeof response.unreadCount === 'number' ? response.unreadCount : 0,
    );
  }, []);

  const deleteNotification = useCallback(async (id: string) => {
    const response = await notificationsService.deleteNotification(id);
    seenIdsRef.current.delete(id);

    setNotifications((current) => current.filter((item) => item.id !== id));

    if (typeof response.unreadCount === 'number') {
      setUnreadCount(response.unreadCount);
    }
  }, []);

  const clearRead = useCallback(async () => {
    const response = await notificationsService.clearRead();

    setNotifications((current) => current.filter((item) => !item.isRead));

    if (typeof response.unreadCount === 'number') {
      setUnreadCount(response.unreadCount);
    }
  }, []);

  const value = useMemo<AdminNotificationContextValue>(
    () => ({
      notifications,
      unreadCount,
      isLoading,
      isSocketConnected,
      refreshNotifications: () => refreshNotifications(),
      markAsRead,
      markAllAsRead,
      deleteNotification,
      clearRead,
    }),
    [
      notifications,
      unreadCount,
      isLoading,
      isSocketConnected,
      refreshNotifications,
      markAsRead,
      markAllAsRead,
      deleteNotification,
      clearRead,
    ],
  );

  return (
    <AdminNotificationContext.Provider value={value}>
      {children}
    </AdminNotificationContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAdminNotifications(): AdminNotificationContextValue {
  const context = useContext(AdminNotificationContext);

  if (!context) {
    throw new Error(
      'useAdminNotifications phải được sử dụng bên trong AdminNotificationProvider.',
    );
  }

  return context;
}
