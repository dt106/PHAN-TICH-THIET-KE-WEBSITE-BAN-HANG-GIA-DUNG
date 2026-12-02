import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import NotificationList from './components/NotificationList';
import Pagination from '../../components/shared/Pagination';
import { notificationsService } from '../../services/notifications/notifications.service';
import { getSocket } from '../../services/socket/socketClient';
import { useAdminNotifications } from '../../contexts/AdminNotificationContext';
import { useToast } from '../../components/ui/feedback/ToastProvider';

import type {
  AdminNotification,
  NotificationType,
  NotificationView,
} from '../../types/notification.types';

const PAGE_SIZE = 20;

const typeLabels: Record<NotificationType, string> = {
  order: 'Đơn hàng',
  payment: 'Thanh toán',
  review: 'Đánh giá',
  chat: 'Tin nhắn',
  account: 'Tài khoản',
  stock: 'Tồn kho',
  promotion: 'Khuyến mãi',
};

type ReadFilter = 'all' | 'unread' | 'read';
type TypeFilter = 'all' | NotificationType;

function matchesCurrentFilter(
  item: AdminNotification,
  searchKeyword: string,
  readFilter: ReadFilter,
  typeFilter: TypeFilter,
): boolean {
  if (readFilter === 'unread' && item.isRead) return false;
  if (readFilter === 'read' && !item.isRead) return false;
  if (typeFilter !== 'all' && item.type !== typeFilter) return false;

  const keyword = searchKeyword.trim().toLowerCase();
  if (!keyword) return true;

  return (
    item.title.toLowerCase().includes(keyword) ||
    (item.content ?? '').toLowerCase().includes(keyword) ||
    (item.senderName ?? '').toLowerCase().includes(keyword)
  );
}

export default function NotificationsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const {
    unreadCount,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    clearRead,
  } = useAdminNotifications();

  const [notifications, setNotifications] = useState<NotificationView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [readFilter, setReadFilter] = useState<ReadFilter>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [page, setPage] = useState(1);

  const [filteredTotal, setFilteredTotal] = useState(0);
  const [globalTotal, setGlobalTotal] = useState<number | null>(null);

  const requestSeqRef = useRef(0);

  // Debounce từ khóa tìm kiếm để hạn chế spam API.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 250);

    return () => {
      window.clearTimeout(timer);
    };
  }, [search]);

  const isUnfiltered =
    readFilter === 'all' && typeFilter === 'all' && debouncedSearch === '';

  const fetchNotifications = useCallback(
    async (options?: { silent?: boolean; signal?: AbortSignal }) => {
      const requestSeq = ++requestSeqRef.current;

      if (!options?.silent) {
        setLoading(true);
      }

      try {
        const isReadParam =
          readFilter === 'all' ? undefined : readFilter === 'read';

        const listPromise = notificationsService.getNotifications(
          {
            page,
            limit: PAGE_SIZE,
            isRead: isReadParam,
            type: typeFilter === 'all' ? undefined : typeFilter,
            search: debouncedSearch || undefined,
          },
          { signal: options?.signal },
        );

        const globalPromise = isUnfiltered
          ? null
          : notificationsService.getNotifications(
              { page: 1, limit: 1 },
              { signal: options?.signal },
            );

        const [listRes, globalRes] = await Promise.all([
          listPromise,
          globalPromise,
        ]);

        if (
          options?.signal?.aborted ||
          requestSeq !== requestSeqRef.current
        ) {
          return;
        }

        const list = Array.isArray(listRes.data) ? listRes.data : [];
        const totalForQuery = listRes.pagination?.total ?? list.length;

        setNotifications(list);
        setFilteredTotal(totalForQuery);

        if (isUnfiltered) {
          setGlobalTotal(totalForQuery);
        } else if (globalRes) {
          setGlobalTotal(
            globalRes.pagination?.total ?? totalForQuery,
          );
        }

        setError('');
      } catch (err) {
        if (options?.signal?.aborted) {
          return;
        }
        setError(
          err instanceof Error
            ? err.message
            : 'Không thể tải danh sách thông báo.',
        );
      } finally {
        if (
          !options?.signal?.aborted &&
          requestSeq === requestSeqRef.current
        ) {
          setLoading(false);
        }
      }
    },
    [page, readFilter, typeFilter, debouncedSearch, isUnfiltered],
  );

  useEffect(() => {
    const controller = new AbortController();

    const load = async () => {
      await Promise.resolve();
      if (controller.signal.aborted) return;
      await fetchNotifications({ signal: controller.signal });
    };

    void load();

    return () => {
      controller.abort();
    };
  }, [fetchNotifications]);

  // Đồng bộ real-time khi có notification:new qua Socket.IO.
  useEffect(() => {
    const socket = getSocket();

    const handleNewNotification = (incoming: AdminNotification) => {
      if (!incoming || !incoming.id) return;

      setGlobalTotal((prev) => (prev === null ? null : prev + 1));

      if (
        matchesCurrentFilter(
          incoming,
          debouncedSearch,
          readFilter,
          typeFilter,
        )
      ) {
        setFilteredTotal((prev) => prev + 1);

        if (page === 1) {
          setNotifications((current) => {
            if (current.some((item) => item.id === incoming.id)) {
              return current;
            }
            return [incoming, ...current].slice(0, PAGE_SIZE);
          });
        }
      }
    };

    socket.on('notification:new', handleNewNotification);

    return () => {
      socket.off('notification:new', handleNewNotification);
    };
  }, [page, debouncedSearch, readFilter, typeFilter]);

  const stats = useMemo(() => {
    const total = globalTotal ?? filteredTotal;
    const unread = unreadCount;
    const read = Math.max(0, total - unread);

    return { total, unread, read };
  }, [globalTotal, filteredTotal, unreadCount]);

  const handleMarkRead = async (id: string) => {
    if (busyId || bulkBusy) return;
    setBusyId(id);

    try {
      await markAsRead(id);
      const now = new Date().toISOString();

      setNotifications((current) => {
        if (readFilter === 'unread') {
          return current.filter((item) => item.id !== id);
        }

        return current.map((item) =>
          item.id === id
            ? {
                ...item,
                isRead: true,
                readAt: item.readAt ?? now,
                updatedAt: now,
              }
            : item,
        );
      });

      if (readFilter === 'unread') {
        setFilteredTotal((prev) => Math.max(0, prev - 1));
      }
    } catch (err) {
      toast.error(
        'Không thể đánh dấu đã đọc',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (bulkBusy || stats.unread === 0) return;
    setBulkBusy(true);

    try {
      await markAllAsRead();
      const now = new Date().toISOString();

      if (readFilter === 'unread') {
        setNotifications([]);
        setFilteredTotal(0);
      } else {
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
      }

      if (readFilter === 'read') {
        void fetchNotifications({ silent: true });
      }

      toast.success('Đã đánh dấu tất cả thông báo là đã đọc');
    } catch (err) {
      toast.error(
        'Thao tác thất bại',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setBulkBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (busyId || bulkBusy) return;
    setBusyId(id);

    try {
      await deleteNotification(id);
      setNotifications((current) => current.filter((item) => item.id !== id));
      setFilteredTotal((prev) => Math.max(0, prev - 1));
      setGlobalTotal((prev) => (prev === null ? null : Math.max(0, prev - 1)));
    } catch (err) {
      toast.error(
        'Không thể xóa thông báo',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleClearRead = async () => {
    if (bulkBusy || stats.read === 0) return;
    setBulkBusy(true);

    try {
      await clearRead();
      await fetchNotifications({ silent: true });
      toast.success('Đã xóa các thông báo đã đọc');
    } catch (err) {
      toast.error(
        'Không thể xóa thông báo đã đọc',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setBulkBusy(false);
    }
  };

  const handleOpenNotification = async (notification: NotificationView) => {
    if (!notification.isRead) {
      await handleMarkRead(notification.id);
    }

    if (notification.actionUrl) {
      navigate(notification.actionUrl);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 p-4 sm:p-6 xl:p-8">
      {/* Tiêu đề trang */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <div className="flex size-11 items-center justify-center rounded-xl bg-accent-primary/10 text-accent-primary">
              <Bell size={22} />
            </div>

            <div>
              <h1 className="text-2xl font-semibold text-text-primary">
                Thông báo
              </h1>
              <p className="mt-1 text-sm text-text-secondary">
                Theo dõi hoạt động đơn hàng, thanh toán và cảnh báo tồn kho theo thời gian thực.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void fetchNotifications()}
            disabled={loading || bulkBusy}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-border-default bg-bg-surface px-3 py-2 text-sm font-medium text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            Làm mới
          </button>

          <button
            type="button"
            onClick={() => void handleMarkAllRead()}
            disabled={stats.unread === 0 || bulkBusy}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-border-default bg-bg-surface px-3 py-2 text-sm font-medium text-text-primary transition-colors hover:bg-bg-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            <CheckCheck size={16} />
            Đánh dấu tất cả đã đọc
          </button>

          <button
            type="button"
            onClick={() => void handleClearRead()}
            disabled={stats.read === 0 || bulkBusy}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-border-default bg-bg-surface px-3 py-2 text-sm font-medium text-text-secondary transition-colors hover:bg-bg-hover hover:text-status-danger disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 size={16} />
            Xóa đã đọc
          </button>
        </div>
      </div>

      {/* Thống kê */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border-default bg-bg-surface p-4">
          <p className="text-sm text-text-secondary">Tổng thông báo</p>
          <p className="mt-2 text-2xl font-semibold text-text-primary">
            {stats.total}
          </p>
        </div>

        <div className="rounded-xl border border-border-default bg-bg-surface p-4">
          <p className="text-sm text-text-secondary">Chưa đọc</p>
          <p className="mt-2 text-2xl font-semibold text-accent-primary">
            {stats.unread}
          </p>
        </div>

        <div className="rounded-xl border border-border-default bg-bg-surface p-4">
          <p className="text-sm text-text-secondary">Đã đọc</p>
          <p className="mt-2 text-2xl font-semibold text-text-primary">
            {stats.read}
          </p>
        </div>
      </div>

      {/* Bộ lọc */}
      <div className="flex flex-col gap-3 rounded-xl border border-border-default bg-bg-surface p-4 lg:flex-row">
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-border-default bg-bg-app px-3">
          <Search size={17} className="shrink-0 text-text-muted" />

          <input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Tìm tiêu đề hoặc nội dung thông báo..."
            aria-label="Tìm kiếm thông báo"
            className="min-w-0 flex-1 bg-transparent py-2.5 text-sm text-text-primary outline-none placeholder:text-text-muted"
          />
        </div>

        <select
          value={readFilter}
          onChange={(event) => {
            setReadFilter(event.target.value as ReadFilter);
            setPage(1);
          }}
          aria-label="Lọc trạng thái đọc"
          className="rounded-lg border border-border-default bg-bg-app px-3 py-2.5 text-sm text-text-primary outline-none"
        >
          <option value="all">Tất cả trạng thái</option>
          <option value="unread">Chưa đọc</option>
          <option value="read">Đã đọc</option>
        </select>

        <select
          value={typeFilter}
          onChange={(event) => {
            setTypeFilter(event.target.value as TypeFilter);
            setPage(1);
          }}
          aria-label="Lọc loại thông báo"
          className="rounded-lg border border-border-default bg-bg-app px-3 py-2.5 text-sm text-text-primary outline-none"
        >
          <option value="all">Tất cả loại</option>

          {(Object.keys(typeLabels) as NotificationType[]).map((type) => (
            <option key={type} value={type}>
              {typeLabels[type]}
            </option>
          ))}
        </select>
      </div>

      {/* Lỗi tải dữ liệu */}
      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-danger/30 bg-status-danger/10 px-4 py-3 text-sm text-status-danger"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle size={16} />
            <span>{error}</span>
          </div>

          <button
            type="button"
            onClick={() => void fetchNotifications()}
            className="font-medium underline hover:opacity-80"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* Danh sách */}
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold text-text-primary">
          Danh sách thông báo
        </h2>
        <span className="text-sm text-text-muted">
          {filteredTotal} kết quả
        </span>
      </div>

      {loading && notifications.length === 0 ? (
        <div className="space-y-3 rounded-xl border border-border-default bg-bg-surface p-4">
          <div className="h-16 animate-pulse rounded-lg bg-bg-elevated" />
          <div className="h-16 animate-pulse rounded-lg bg-bg-elevated" />
          <div className="h-16 animate-pulse rounded-lg bg-bg-elevated" />
        </div>
      ) : (
        <NotificationList
          notifications={notifications}
          busyId={busyId}
          onMarkRead={(id) => void handleMarkRead(id)}
          onDelete={(id) => void handleDelete(id)}
          onOpen={(item) => void handleOpenNotification(item)}
        />
      )}

      {filteredTotal > PAGE_SIZE && (
        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          total={filteredTotal}
          onPageChange={(nextPage) => setPage(nextPage)}
          pageSizeOptions={[PAGE_SIZE]}
        />
      )}
    </div>
  );
}
