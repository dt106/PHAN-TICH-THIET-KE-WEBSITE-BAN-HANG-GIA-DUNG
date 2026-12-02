import {
  Search,
  Bell,
  Plus,
  LogOut,
  LogIn,
  User as UserIcon,
  Loader2,
  CheckCheck,
  ShoppingBag,
  CreditCard,
  Star,
  MessageCircle,
  Package,
  Tag,
  UserRound,
  ArrowRight,
  type LucideIcon,
} from 'lucide-react';
import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

import { Button } from '../components/ui/buttons/Button';
import { cn } from '../utils/cn';
import { useAuth } from '../contexts/AuthContext';
import { useAdminNotifications } from '../contexts/AdminNotificationContext';
import type {
  AdminNotification,
  NotificationType,
} from '../types/notification.types';

interface HeaderProps {
  title: string;
  subtitle?: string;
}

const DROPDOWN_NOTIFICATION_LIMIT = 8;

const NOTIFICATION_TYPE_CONFIG: Record<
  NotificationType,
  { icon: LucideIcon; color: string }
> = {
  order: {
    icon: ShoppingBag,
    color: 'text-sky-400 bg-sky-400/10',
  },
  payment: {
    icon: CreditCard,
    color: 'text-purple-400 bg-purple-400/10',
  },
  review: {
    icon: Star,
    color: 'text-amber-400 bg-amber-400/10',
  },
  chat: {
    icon: MessageCircle,
    color: 'text-cyan-400 bg-cyan-400/10',
  },
  account: {
    icon: UserRound,
    color: 'text-indigo-400 bg-indigo-400/10',
  },
  stock: {
    icon: Package,
    color: 'text-rose-400 bg-rose-400/10',
  },
  promotion: {
    icon: Tag,
    color: 'text-accent-primary bg-accent-primary/10',
  },
};

function formatNotificationTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const diffMs = Date.now() - date.getTime();
  const diffMinutes = Math.floor(diffMs / 60000);

  if (diffMinutes < 1) return 'Vừa xong';
  if (diffMinutes < 60) return `${diffMinutes} phút trước`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} giờ trước`;

  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export default function Header({ title, subtitle }: HeaderProps) {
  const navigate = useNavigate();

  const { user, isAuthenticated, isLoading, logout } = useAuth();
  const {
    notifications,
    unreadCount,
    isLoading: notificationsLoading,
    markAsRead,
    markAllAsRead,
  } = useAdminNotifications();

  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  // Đóng dropdown khi bấm ra ngoài hoặc nhấn Escape.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        setNotifOpen(false);
      }
    };

    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Lấy thông tin tài khoản từ AuthContext.
  const adminName = user?.name?.trim() || user?.email || 'Admin';
  const adminEmail = user?.email || '';
  const avatarLetter = adminName.charAt(0).toUpperCase() || 'A';

  const recentNotifications = notifications.slice(0, DROPDOWN_NOTIFICATION_LIMIT);
  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

  // Đăng xuất thông qua AuthContext để đồng bộ toàn ứng dụng.
  const handleLogout = async () => {
    if (isLoggingOut) return;

    setIsLoggingOut(true);
    setMenuOpen(false);
    setNotifOpen(false);

    try {
      await logout();
    } finally {
      navigate('/login', { replace: true });
      setIsLoggingOut(false);
    }
  };

  const handleMarkAllRead = async () => {
    if (markingAll || unreadCount === 0) return;

    setMarkingAll(true);
    try {
      await markAllAsRead();
    } catch (error) {
      console.warn('Không thể đánh dấu tất cả thông báo đã đọc:', error);
    } finally {
      setMarkingAll(false);
    }
  };

  const handleNotificationItemClick = async (item: AdminNotification) => {
    setNotifOpen(false);

    if (!item.isRead) {
      try {
        await markAsRead(item.id);
      } catch (error) {
        console.warn('Không thể đánh dấu thông báo đã đọc:', error);
      }
    }

    if (item.actionUrl) {
      navigate(item.actionUrl);
    }
  };

  return (
    <header
      className={cn(
        'min-h-header border-b border-border-default bg-bg-app',
        'flex items-center justify-between px-4 py-3 lg:px-8 gap-4',
      )}
    >
      {/* Tiêu đề trang */}
      <div className="min-w-0">
        <h1 className="truncate text-xl font-semibold text-text-primary">
          {title}
        </h1>

        {subtitle && (
          <p className="mt-0.5 truncate text-xs text-text-muted">
            {subtitle}
          </p>
        )}
      </div>

      {/* Các thao tác bên phải */}
      <div className="flex shrink-0 items-center gap-3">
        {/* Tìm kiếm */}
        <div className="relative hidden md:block">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
          />

          <input
            type="search"
            placeholder="Search..."
            aria-label="Tìm kiếm"
            className={cn(
              'h-10 w-64 rounded-btn pl-10 pr-4',
              'border border-border-strong bg-bg-elevated',
              'text-sm text-text-primary placeholder:text-text-muted',
              'focus:border-accent-primary focus:outline-none focus:ring-1 focus:ring-accent-primary',
              'transition-all duration-app',
            )}
          />
        </div>

        {/* Chuông thông báo + Dropdown */}
        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => {
              setNotifOpen((current) => !current);
              setMenuOpen(false);
            }}
            aria-label={
              unreadCount > 0
                ? `Thông báo (${unreadCount} chưa đọc)`
                : 'Thông báo'
            }
            aria-expanded={notifOpen}
            aria-haspopup="menu"
            data-testid="admin-notification-bell"
            className={cn(
              'relative inline-flex h-10 w-10 items-center justify-center rounded-btn',
              'bg-transparent text-text-secondary',
              'transition-all duration-app hover:bg-bg-hover hover:text-text-primary',
              'active:translate-y-px',
              notifOpen && 'bg-bg-hover text-text-primary',
            )}
          >
            <Bell size={18} />
            {unreadCount > 0 && (
              <span
                data-testid="admin-notification-badge"
                className={cn(
                  'absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center',
                  'rounded-full bg-status-danger px-1 text-[10px] font-bold leading-none text-white',
                  'ring-2 ring-bg-app',
                )}
              >
                {badgeText}
              </span>
            )}
          </button>

          {notifOpen && (
            <div
              role="dialog"
              aria-label="Danh sách thông báo gần đây"
              data-testid="admin-notification-dropdown"
              className={cn(
                'absolute right-0 top-12 z-50 w-80 max-w-[calc(100vw-2rem)] sm:w-96',
                'overflow-hidden rounded-card border border-border-default bg-bg-elevated shadow-2xl',
              )}
            >
              {/* Header popover */}
              <div className="flex items-center justify-between gap-2 border-b border-border-default px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-text-primary">
                    Thông báo
                  </span>
                  {unreadCount > 0 && (
                    <span className="rounded-badge bg-accent-primary/15 px-1.5 py-0.5 text-[11px] font-semibold text-accent-primary">
                      {unreadCount} mới
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => void handleMarkAllRead()}
                  disabled={unreadCount === 0 || markingAll}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-btn px-2 py-1 text-xs font-medium',
                    'text-accent-primary transition-colors hover:bg-bg-hover',
                    'disabled:cursor-not-allowed disabled:opacity-40',
                  )}
                >
                  <CheckCheck size={14} />
                  <span>Đánh dấu tất cả đã đọc</span>
                </button>
              </div>

              {/* Danh sách thông báo gần nhất */}
              <div className="max-h-96 overflow-y-auto divide-y divide-border-default">
                {notificationsLoading && recentNotifications.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 px-4 py-8 text-xs text-text-muted">
                    <Loader2 size={15} className="animate-spin" />
                    <span>Đang tải thông báo...</span>
                  </div>
                ) : recentNotifications.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-4 py-8 text-center">
                    <Bell size={26} className="text-text-muted" />
                    <p className="mt-2 text-sm font-medium text-text-primary">
                      Chưa có thông báo nào
                    </p>
                    <p className="mt-1 text-xs text-text-muted">
                      Thông báo đơn hàng và hệ thống sẽ xuất hiện tại đây.
                    </p>
                  </div>
                ) : (
                  recentNotifications.map((item) => {
                    const typeMeta =
                      NOTIFICATION_TYPE_CONFIG[item.type] ??
                      NOTIFICATION_TYPE_CONFIG.order;
                    const Icon = typeMeta.icon;

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => void handleNotificationItemClick(item)}
                        className={cn(
                          'flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-bg-hover',
                          !item.isRead && 'bg-accent-primary/[0.04]',
                        )}
                      >
                        <div
                          className={cn(
                            'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg',
                            typeMeta.color,
                          )}
                        >
                          <Icon size={16} />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p
                              className={cn(
                                'line-clamp-1 text-sm',
                                item.isRead
                                  ? 'font-medium text-text-primary'
                                  : 'font-semibold text-text-primary',
                              )}
                            >
                              {item.title}
                            </p>

                            {!item.isRead && (
                              <span
                                className="mt-1.5 size-2 shrink-0 rounded-full bg-accent-primary"
                                aria-label="Chưa đọc"
                              />
                            )}
                          </div>

                          {item.content && (
                            <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-text-secondary">
                              {item.content}
                            </p>
                          )}

                          <p className="mt-1 text-[11px] text-text-muted">
                            {formatNotificationTime(item.createdAt)}
                          </p>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Footer popover */}
              <div className="border-t border-border-default bg-bg-surface/60 px-4 py-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen(false);
                    navigate('/notifications');
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-btn py-1.5 text-xs font-semibold text-accent-primary transition-colors hover:bg-bg-hover hover:text-accent-hover"
                >
                  <span>Xem tất cả thông báo</span>
                  <ArrowRight size={13} />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Tạo mới */}
        <Button
          type="button"
          onClick={() => {
            // Gắn hành động tạo mới theo từng trang khi cần.
          }}
        >
          <Plus size={16} />
          <span className="hidden sm:inline">Create</span>
        </Button>

        {/* Đang khôi phục phiên: không hiển thị nhầm nút đăng nhập */}
        {isLoading ? (
          <div
            className="flex h-10 w-10 items-center justify-center"
            aria-label="Đang kiểm tra phiên đăng nhập"
          >
            <Loader2
              size={18}
              className="animate-spin text-text-muted"
            />
          </div>
        ) : !isAuthenticated ? (
          /* Chưa đăng nhập */
          <Button
            type="button"
            variant="secondary"
            onClick={() => navigate('/login')}
          >
            <LogIn size={16} />
            <span className="hidden sm:inline">Đăng nhập</span>
          </Button>
        ) : (
          /* Đã đăng nhập: hiển thị menu tài khoản */
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => {
                setMenuOpen((current) => !current);
                setNotifOpen(false);
              }}
              aria-label="Menu tài khoản Admin"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className={cn(
                'flex h-10 items-center gap-2 rounded-full',
                'border border-border-strong bg-bg-elevated px-1.5 pr-3',
                'text-text-primary transition-all duration-app',
                'hover:border-text-muted',
                'focus:outline-none focus:ring-2 focus:ring-accent-primary focus:ring-offset-2 focus:ring-offset-bg-app',
              )}
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-accent-primary text-sm font-semibold text-black">
                {avatarLetter}
              </span>

              <span className="hidden max-w-28 truncate text-sm font-medium sm:block">
                {adminName}
              </span>
            </button>

            {menuOpen && (
              <div
                role="menu"
                className={cn(
                  'absolute right-0 top-12 z-50 w-60 rounded-btn py-1.5',
                  'border border-border-default bg-bg-elevated shadow-xl',
                )}
              >
                {/* Thông tin Admin */}
                <div className="border-b border-border-default px-3 py-3">
                  <p className="truncate text-sm font-medium text-text-primary">
                    {adminName}
                  </p>

                  <p className="mt-1 truncate text-xs text-text-muted">
                    {adminEmail}
                  </p>

                  <p className="mt-1 text-xs text-text-muted">
                    Quản trị viên
                  </p>
                </div>

                {/* Hồ sơ cá nhân */}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('/profile');
                  }}
                  className={cn(
                    'flex w-full items-center gap-2.5 px-3 py-2.5 text-sm',
                    'text-text-secondary transition-colors',
                    'hover:bg-bg-hover hover:text-text-primary',
                  )}
                >
                  <UserIcon size={16} />
                  Hồ sơ cá nhân
                </button>

                {/* Đăng xuất */}
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleLogout}
                  disabled={isLoggingOut}
                  className={cn(
                    'flex w-full items-center gap-2.5 px-3 py-2.5 text-sm',
                    'text-status-danger transition-colors',
                    'hover:bg-status-danger/10',
                    'disabled:cursor-not-allowed disabled:opacity-60',
                  )}
                >
                  {isLoggingOut ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <LogOut size={16} />
                  )}

                  {isLoggingOut ? 'Đang đăng xuất...' : 'Đăng xuất'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
