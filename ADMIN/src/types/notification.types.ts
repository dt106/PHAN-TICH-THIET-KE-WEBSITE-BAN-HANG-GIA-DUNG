export type NotificationType =
  | 'order'
  | 'payment'
  | 'review'
  | 'chat'
  | 'account'
  | 'stock'
  | 'promotion';

export type NotificationReferenceType =
  | 'order'
  | 'product'
  | 'review'
  | 'conversation'
  | 'coupon'
  | 'account';

export interface AdminNotification {
  id: string;
  userId: string;
  senderId: string | null;
  senderName?: string | null;
  type: NotificationType;
  title: string;
  content: string | null;
  referenceType: string | null;
  referenceId: string | null;
  actionUrl: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Dữ liệu hiển thị thông báo trên giao diện. */
export type NotificationView = AdminNotification;

export interface NotificationQueryParams {
  page?: number;
  limit?: number;
  isRead?: boolean;
  type?: NotificationType;
  search?: string;
}

export interface NotificationPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface NotificationListResponse {
  success: boolean;
  message?: string;
  data: AdminNotification[];
  pagination?: NotificationPagination;
  unreadCount: number;
}

export interface NotificationUnreadCountResponse {
  success: boolean;
  message?: string;
  data: {
    unreadCount: number;
  };
}

export interface NotificationMarkReadResponse {
  success: boolean;
  message?: string;
  data: AdminNotification;
  unreadCount: number;
}

export interface NotificationMarkAllReadResponse {
  success: boolean;
  message?: string;
  data: {
    modifiedCount: number;
  };
  unreadCount: number;
}

export interface NotificationDeleteResponse {
  success: boolean;
  message?: string;
  data: {
    id: string;
  };
  unreadCount: number;
}

export interface NotificationClearReadResponse {
  success: boolean;
  message?: string;
  data: {
    deletedCount: number;
  };
  unreadCount: number;
}

export interface NotificationFormValues {
  userId: string;
  senderId: string | null;
  type: NotificationType;
  title: string;
  content: string;
  referenceType: string | null;
  referenceId: string | null;
  actionUrl: string | null;
}
