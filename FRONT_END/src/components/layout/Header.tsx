import {
  Bell,
  CheckCheck,
  CreditCard,
  Loader2,
  MessageCircle,
  Package,
  ShoppingBag,
  Star,
  Tag,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import accountIcon from "../../assets/icons/account.svg";
import cartIcon from "../../assets/icons/cart.svg";
import heartIcon from "../../assets/icons/heart.svg";
import searchIcon from "../../assets/icons/search.svg";
import logo from "../../assets/images/logo.png";
import { navLinks, site } from "../../constants/site.ts";
import { useCustomerNotifications } from "../../contexts/CustomerNotificationContext.tsx";
import { useAuth } from "../../contexts/useAuth.ts";
import { useCart } from "../../contexts/useCart.ts";
import type { CustomerNotification, NotificationType } from "../../types/api.ts";
import { cn } from "../common/cn.ts";
import styles from "./Header.module.css";

const DROPDOWN_NOTIFICATION_LIMIT = 10;

const NOTIFICATION_ICONS: Record<NotificationType, LucideIcon> = {
  order: ShoppingBag,
  payment: CreditCard,
  review: Star,
  chat: MessageCircle,
  account: UserRound,
  stock: Package,
  promotion: Tag,
};

function formatNotificationTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const diffMs = Date.now() - date.getTime();
  const diffMinutes = Math.floor(diffMs / 60_000);

  if (diffMinutes < 1) return "Vừa xong";
  if (diffMinutes < 60) return `${diffMinutes} phút trước`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} giờ trước`;

  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function isAlertNotification(item: CustomerNotification): boolean {
  const combined = `${item.title} ${item.content ?? ""}`.toLowerCase();
  return (
    combined.includes("hủy") ||
    combined.includes("thất bại") ||
    combined.includes("chưa thành công") ||
    combined.includes("lỗi")
  );
}

function NotificationBell() {
  const navigate = useNavigate();
  const location = useLocation();
  const { notifications, unreadCount, loading, markAsRead, markAllAsRead } =
    useCustomerNotifications();

  const [open, setOpen] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [seenPath, setSeenPath] = useState(location.pathname);
  const wrapRef = useRef<HTMLDivElement>(null);

  if (seenPath !== location.pathname) {
    setSeenPath(location.pathname);
    if (open) setOpen(false);
  }

  useEffect(() => {
    if (!open) return;

    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (wrapRef.current && !wrapRef.current.contains(target)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const recentNotifications = notifications.slice(0, DROPDOWN_NOTIFICATION_LIMIT);
  const badgeLabel = unreadCount > 99 ? "99+" : String(unreadCount);

  async function handleMarkAllRead() {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    try {
      await markAllAsRead();
    } catch (error) {
      console.warn("Không thể đánh dấu tất cả thông báo đã đọc:", error);
    } finally {
      setMarkingAll(false);
    }
  }

  async function handleItemClick(item: CustomerNotification) {
    setOpen(false);
    if (!item.isRead) {
      try {
        await markAsRead(item.id);
      } catch (error) {
        console.warn("Không thể đánh dấu thông báo đã đọc:", error);
      }
    }

    const targetUrl =
      item.actionUrl ||
      (item.referenceType === "order" && item.referenceId
        ? `/orders/${item.referenceId}`
        : null);

    if (targetUrl) {
      navigate(targetUrl);
    }
  }

  return (
    <div className={styles.notifWrap} ref={wrapRef}>
      <button
        type="button"
        className={cn(styles.iconButton, styles.bellButton, open && styles.bellActive)}
        aria-label="Thông báo"
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid="customer-notification-bell"
        onClick={() => setOpen((prev) => !prev)}
      >
        <Bell size={24} strokeWidth={1.85} aria-hidden="true" />
        {unreadCount > 0 ? (
          <span className={styles.badge} data-testid="customer-notification-badge">
            {badgeLabel}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          className={styles.notifDropdown}
          role="dialog"
          aria-label="Thông báo của bạn"
          data-testid="customer-notification-dropdown"
        >
          <div className={styles.notifHead}>
            <div className={styles.notifTitleGroup}>
              <span className={styles.notifHeading}>Thông báo</span>
              {unreadCount > 0 ? (
                <span className={styles.notifCount}>{unreadCount} mới</span>
              ) : null}
            </div>
            {unreadCount > 0 ? (
              <button
                type="button"
                className={styles.notifMarkAll}
                onClick={() => void handleMarkAllRead()}
                disabled={markingAll}
              >
                <CheckCheck size={14} aria-hidden="true" />
                <span>Đọc tất cả</span>
              </button>
            ) : null}
          </div>

          <div className={styles.notifList}>
            {loading && recentNotifications.length === 0 ? (
              <div className={styles.notifState}>
                <Loader2 size={16} className={styles.spin} aria-hidden="true" />
                <span>Đang tải thông báo...</span>
              </div>
            ) : recentNotifications.length === 0 ? (
              <div className={styles.notifEmpty}>
                <Bell size={24} strokeWidth={1.6} aria-hidden="true" />
                <p>Chưa có thông báo nào</p>
                <span>Cập nhật đơn hàng và thanh toán sẽ hiển thị tại đây.</span>
              </div>
            ) : (
              recentNotifications.map((item) => {
                const Icon = NOTIFICATION_ICONS[item.type] ?? ShoppingBag;
                const isAlert = isAlertNotification(item);

                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid="customer-notification-item"
                    className={cn(styles.notifItem, !item.isRead && styles.notifItemUnread)}
                    onClick={() => void handleItemClick(item)}
                  >
                    <span
                      className={cn(
                        styles.notifItemIcon,
                        isAlert && styles.notifItemIconAlert,
                      )}
                      aria-hidden="true"
                    >
                      <Icon size={16} />
                    </span>

                    <span className={styles.notifItemBody}>
                      <span className={styles.notifItemTop}>
                        <span className={styles.notifItemTitle}>{item.title}</span>
                        {!item.isRead ? (
                          <span className={styles.notifDot} aria-label="Chưa đọc" />
                        ) : null}
                      </span>

                      {item.content ? (
                        <span className={styles.notifItemDesc}>{item.content}</span>
                      ) : null}

                      <span className={styles.notifItemTime}>
                        {formatNotificationTime(item.createdAt)}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <div className={styles.notifFoot}>
            <button
              type="button"
              className={styles.notifFootLink}
              onClick={() => {
                setOpen(false);
                navigate("/orders");
              }}
            >
              Xem đơn hàng của tôi
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function Header({ onOpenCart }: { onOpenCart: () => void }) {
  const { user } = useAuth();
  const { count } = useCart();
  const navigate = useNavigate();
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <button type="button" className={styles.menuButton} aria-label="Mở menu" onClick={() => setMenuOpen(true)}>
          ☰
        </button>
        <Link to="/" className={styles.brand}>
          <span className={styles.mark}>
            <img src={logo} alt="" />
          </span>
          <p className={styles.name}>{site.name}</p>
        </Link>
        <nav className={styles.nav} aria-label="Chính">
          {navLinks.map((link) => (
            <NavLink key={link.to} to={link.to} end={link.end}>
              {link.label}
            </NavLink>
          ))}
        </nav>
        <div className={styles.tools}>
          <Link to="/account" className={styles.iconButton} aria-label="Tài khoản">
            <img src={accountIcon} alt="" />
          </Link>
          {searchOpen ? (
            <form
              className={styles.search}
              onSubmit={(event) => {
                event.preventDefault();
                navigate(query ? `/shop?q=${encodeURIComponent(query)}` : "/shop");
                setSearchOpen(false);
              }}
            >
              <input
                aria-label="Tìm sản phẩm"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Tìm kiếm"
                autoFocus
              />
            </form>
          ) : (
            <button type="button" className={styles.iconButton} aria-label="Tìm kiếm" onClick={() => setSearchOpen(true)}>
              <img src={searchIcon} alt="" />
            </button>
          )}
          <Link to="/wishlist" className={styles.iconButton} aria-label="Yêu thích">
            <img src={heartIcon} alt="" />
          </Link>
          {user ? <NotificationBell /> : null}
          <button type="button" className={styles.iconButton} aria-label="Giỏ hàng" onClick={onOpenCart}>
            <img src={cartIcon} alt="" />
            {count > 0 ? <span className={styles.badge}>{count}</span> : null}
          </button>
        </div>
      </div>
      {menuOpen
        ? createPortal(
            <div className={styles.drawer}>
              <button type="button" className={styles.backdrop} aria-label="Đóng menu" onClick={() => setMenuOpen(false)} />
              <nav className={styles.panel} aria-label="Menu">
                <button type="button" className={styles.close} aria-label="Đóng" onClick={() => setMenuOpen(false)}>×</button>
                {navLinks.map((link) => (
                  <NavLink key={link.to} to={link.to} end={link.end} onClick={() => setMenuOpen(false)}>
                    {link.label}
                  </NavLink>
                ))}
              </nav>
            </div>,
            document.body,
          )
        : null}
    </header>
  );
}
