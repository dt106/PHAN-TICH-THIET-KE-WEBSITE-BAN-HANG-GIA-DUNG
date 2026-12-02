/**
 * FILE: ADMIN/src/services/notifications/notifications.service.ts
 */

import { httpClient } from '../api/httpClient';
import { API_ENDPOINTS } from '../api/endpoints';
import type { QueryParams, RequestOptions } from '../api/api.types';
import type {
  NotificationClearReadResponse,
  NotificationDeleteResponse,
  NotificationListResponse,
  NotificationMarkAllReadResponse,
  NotificationMarkReadResponse,
  NotificationQueryParams,
  NotificationUnreadCountResponse,
} from '../../types/notification.types';

export const notificationsService = {
  getNotifications(
    params?: NotificationQueryParams,
    options?: Pick<RequestOptions, 'signal'>,
  ) {
    const queryParams: QueryParams | undefined = params
      ? {
          page: params.page,
          limit: params.limit,
          isRead: params.isRead,
          type: params.type,
          search: params.search,
        }
      : undefined;

    return httpClient.get<NotificationListResponse>(
      API_ENDPOINTS.notifications.base,
      {
        params: queryParams,
        signal: options?.signal,
      },
    );
  },

  getUnreadCount(options?: Pick<RequestOptions, 'signal'>) {
    return httpClient.get<NotificationUnreadCountResponse>(
      `${API_ENDPOINTS.notifications.base}/unread-count`,
      { signal: options?.signal },
    );
  },

  markAsRead(id: string) {
    return httpClient.patch<NotificationMarkReadResponse>(
      `${API_ENDPOINTS.notifications.base}/${encodeURIComponent(id)}/read`,
    );
  },

  markAllAsRead() {
    return httpClient.patch<NotificationMarkAllReadResponse>(
      `${API_ENDPOINTS.notifications.base}/read-all`,
    );
  },

  deleteNotification(id: string) {
    return httpClient.delete<NotificationDeleteResponse>(
      `${API_ENDPOINTS.notifications.base}/${encodeURIComponent(id)}`,
    );
  },

  clearRead() {
    return httpClient.delete<NotificationClearReadResponse>(
      `${API_ENDPOINTS.notifications.base}/clear-read`,
    );
  },
};
