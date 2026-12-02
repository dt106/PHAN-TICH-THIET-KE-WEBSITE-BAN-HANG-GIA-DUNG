# BÁO CÁO RÀ SOÁT HIỆN TRẠNG ADMIN, ĐƠN HÀNG, CLIENT & KIẾN TRÚC NOTIFICATION ĐƠN HÀNG

> **Dự án:** Phân tích & Thiết kế Website Bán Hàng Gia Dụng  
> **Tài liệu gốc đối chiếu:** [BAO_CAO_RA_SOAT_VA_LUONG_NOTIFICATION.md](./BAO_CAO_RA_SOAT_VA_LUONG_NOTIFICATION.md)  
> **Phạm vi rà soát thực tế:** Mã nguồn hiện tại tại `BACK_END`, `ADMIN`, `FRONT_END`  
> **Trọng tâm:** Hệ thống thông báo (Notification) hai chiều cho **Đơn hàng (Order)** liên kết giữa **Client (`FRONT_END`) ⇄ `BACK_END` ⇄ Admin (`ADMIN`)**  
> **Ngày rà soát:** 02/12/2026

---

## MỤC LỤC

1. [Tổng quan đối chiếu với tài liệu gốc](#1-tổng-quan-đối-chiếu-với-tài-liệu-gốc)
2. [Rà soát chi tiết phân hệ Đơn hàng & Thanh toán (`BACK_END`)](#2-rà-soát-chi-tiết-phân-hệ-đơn-hàng--thanh-toán-back_end)
3. [Rà soát chi tiết phân hệ Quản trị (`ADMIN`)](#3-rà-soát-chi-tiết-phân-hệ-quản-trị-admin)
4. [Rà soát chi tiết phân hệ Khách hàng (`FRONT_END`)](#4-rà-soát-chi-tiết-phân-hệ-khách-hàng-front_end)
5. [Phát hiện chênh lệch kỹ thuật & Lỗi cần khắc phục trước khi code](#5-phát-hiện-chênh-lệch-kỹ-thuật--lỗi-cần-khắc-phục-trước-khi-code)
6. [Đặc tả luồng Notification Đơn hàng 2 chiều (Client ⇄ Admin)](#6-đặc-tả-luồng-notification-đơn-hàng-2-chiều-client--admin)
7. [Đề xuất kiến trúc & Lộ trình triển khai cụ thể](#7-đề-xuất-kiến-trúc--lộ-trình-triển-khai-cụ-thể)

---

## 1. TỔNG QUAN ĐỐI CHIẾU VỚI TÀI LIỆU GỐC

So với thời điểm lập [BAO_CAO_RA_SOAT_VA_LUONG_NOTIFICATION.md](./BAO_CAO_RA_SOAT_VA_LUONG_NOTIFICATION.md), mã nguồn hiện tại **đã có bước tiến quan trọng về hạ tầng Real-time (`socket.io`)** thông qua phân hệ Chat CSKH, nhưng **riêng mảng Notification & Order Notification vẫn giữ nguyên trạng thái chưa triển khai**.

### 1.1. Bảng cập nhật thay đổi so với Tài liệu gốc

| Hạng mục trong tài liệu gốc | Ghi nhận ở tài liệu gốc | Thực tế trong source code hiện tại | Đánh giá tác động tới Notification Đơn hàng |
| :--- | :--- | :--- | :--- |
| **Hạ tầng `socket.io` (`BACK_END`)** | Ghi là *"chưa cài đặt `socket.io`"* | ✅ **Đã cài đặt & khởi chạy** tại [server.ts](../BACK_END/server.ts#L45-L46), [socket/index.ts](../BACK_END/src/socket/index.ts) và [socketEmitter.ts](../BACK_END/src/socket/socketEmitter.ts). | **Thuận lợi lớn:** Không cần dựng lại từ đầu; chỉ cần mở rộng `socketEmitter.ts` cho sự kiện Notification/Order. |
| **Room Socket cho Admin** | Tài liệu gốc ghi tên room là `admins` | Thực tế trong [socket/index.ts](../BACK_END/src/socket/index.ts#L151-L155) là **`admin_channel`** (và mỗi user tự vào **`user:${user.userId}`**). | **Cần đồng bộ:** Mọi emitter báo Admin phải emit vào `admin_channel` để dùng chung hạ tầng hiện có. |
| **Live Chat CSKH (`ADMIN` & `FRONT_END`)** | Ghi là *"ConversationsPage dùng mock, Client chưa có Widget Chat"* | ✅ **Đã triển khai:** [ConversationsPage.tsx](../ADMIN/src/pages/conversations/ConversationsPage.tsx) dùng API + [useAdminChatSocket.ts](../ADMIN/src/hooks/useAdminChatSocket.ts); Client có [CustomerChatWidget.tsx](../FRONT_END/src/components/chat/CustomerChatWidget.tsx). | Đã có sẵn `socketClient.ts` ở cả `ADMIN` và `FRONT_END` để tái sử dụng. |
| **Notification Engine (`BACK_END`)** | Chỉ mới có `Notification.model.ts` | 🔴 **Không đổi:** Vẫn chỉ có Model ([Notification.model.ts](../BACK_END/src/models/Notification.model.ts)). Chưa có Service, Controller, Route, Validator, Trigger trong Order/Checkout/Payment. | Là phần trọng tâm cần xây dựng mới. |
| **Notification UI (`ADMIN` & `FRONT_END`)** | Admin dùng mock; Client 0% UI | 🔴 **Không đổi:** Admin [NotificationsPage.tsx](../ADMIN/src/pages/notifications/NotificationsPage.tsx) vẫn dùng `notificationsMock`; Client chưa có Chuông, Dropdown, Service hay Listener cho đơn hàng. | Cần nối API thật, bổ sung Chuông + Toast + Auto-reload trang Đơn hàng. |

---

## 2. RÀ SOÁT CHI TIẾT PHÂN HỆ ĐƠN HÀNG & THANH TOÁN (`BACK_END`)

### 2.1. Các luồng nghiệp vụ Đơn hàng hiện có

Toàn bộ API đơn hàng, đặt hàng và thanh toán đã hoàn chỉnh về mặt dữ liệu và nghiệp vụ cốt lõi:

1. **Đặt hàng (`POST /api/checkout`):**
   - Controller: [checkout.controller.ts](../BACK_END/src/controllers/checkout.controller.ts#L18-L30) (`submitCheckout`).
   - Service: `placeOrder(userId, payload)` trong [checkout.service.ts](../BACK_END/src/services/checkout.service.ts#L240-L328).
   - Hành vi hiện tại: Validate user & địa chỉ → tính giá & coupon → tạo `Order` (`status: "pending"`, `paymentStatus: "pending"`) → `OrderItem.insertMany` → trừ tồn kho `ProductVariant.stockQuantity` → cập nhật `Coupon.usedCount` & `CouponUsage` → xóa các item đã đặt trong `Cart`.
   - **Khoảng trống Notification:** Chưa sinh `Notification` cho Admin (đơn mới cần xử lý), chưa sinh `Notification` xác nhận đặt hàng cho Khách hàng, chưa kiểm tra cảnh báo tồn kho thấp sau khi trừ kho, và chưa emit Socket.IO.
   - **Lưu ý kỹ thuật:** Trong `placeOrder`, vòng lặp trừ kho (dòng 294–307) chạy *sau* khi `Order.create` (không bọc Mongo Transaction). Nếu bắn Notification, bắt buộc đặt trigger ở **cuối hàm `placeOrder`** (sau dòng 325) để đảm bảo đơn và tồn kho đều hợp lệ trước khi thông báo.

2. **Quản lý & Chuyển trạng thái Đơn hàng phía Admin (`PUT /api/admin/orders/:id/status`):**
   - Route: [admin.order.routes.ts](../BACK_END/src/routes/admin/admin.order.routes.ts#L20-L25) (có `authMiddleware`, `roleMiddleware("admin")`).
   - Controller: `updateOrderStatusAdmin` trong [order.controller.ts](../BACK_END/src/controllers/order.controller.ts#L113-L127).
   - Service: `updateOrderStatusAdmin(orderId, nextStatus)` trong [order.service.ts](../BACK_END/src/services/order.service.ts#L228-L301).
   - State Machine `ORDER_STATUS_TRANSITIONS` ([order.service.ts](../BACK_END/src/services/order.service.ts#L10-L19)):
     - `pending` ➔ `confirmed` | `cancelled`
     - `confirmed` ➔ `processing` | `cancelled`
     - `processing` ➔ `shipping` | `cancelled`
     - `shipping` ➔ `delivered` | `completed` | `cancelled`
     - `delivered` ➔ `completed` | `returned`
     - `completed` ➔ `returned`
     - `cancelled`, `returned` ➔ `[]`
   - Tự động nghiệp vụ kèm theo:
     - Ghi nhận mốc thời gian (`confirmedAt`, `shippedAt`, `deliveredAt`, `completedAt`, `cancelledAt`).
     - Với đơn `COD` chuyển sang `delivered` hoặc `completed`: tự động gọi `recordCodPayment(order)` tạo bản ghi `Payment` (`status: "paid"`) và cập nhật `order.paymentStatus = "paid"`.
     - Khi chuyển sang `cancelled` hoặc `returned`: tự động `restockOrderItems`, `rollbackCouponUsage`, và nếu `paymentStatus === "paid"` thì tự gọi `refundPaidPaymentForOrder` đổi thành `refunded`.
   - **Khoảng trống Notification & Tham số:**
     - Hàm `updateOrderStatusAdmin` hiện chỉ nhận `(orderId, nextStatus)`, **chưa nhận `adminId`** (`req.user!.userId`) từ `order.controller.ts`, nên chưa ghi được `senderId` của Admin thực hiện thao tác.
     - Chưa tạo `Notification` cho `order.userId` và chưa phát Socket tới `user:${order.userId}` (và `admin_channel` để đồng bộ đa tab).
     - Cần guard `if (order.userId)` vì trên Schema [Order.model.ts](../BACK_END/src/models/Order.model.ts#L62-L67), `userId` cho phép `null`.

3. **Thao tác Đơn hàng phía Khách hàng:**
   - **Khách hủy đơn (`PUT /api/orders/:id/cancel`):** Hàm `cancelMyOrder(userId, orderId)` ([order.service.ts](../BACK_END/src/services/order.service.ts#L130-L158)). Chỉ cho phép khi `status` là `pending` hoặc `confirmed` và `paymentStatus !== "paid"`. Tự động hoàn kho + hoàn coupon. **Chưa báo Admin**.
   - **Khách xác nhận đã nhận hàng (`PUT /api/orders/:id/confirm-delivery`):** Hàm `confirmDeliveryByCustomer(userId, orderId)` ([order.service.ts](../BACK_END/src/services/order.service.ts#L108-L128)). Chỉ cho phép khi `status === "delivered"`, chuyển sang `completed` và gán `completedAt`. **Chưa báo Admin**.

4. **Thanh toán & Hoàn tiền ([payment.service.ts](../BACK_END/src/services/payment.service.ts)):**
   - `applyGatewayResult` (dòng 306–366): Dùng chung cho `vnpayReturn`, `vnpayIpn`, `momoReturn`, `momoIpn`, `zalopayCallback` và `mockComplete`. Khi `alreadyProcessed === false`, cập nhật `Payment.status` (`paid`/`failed`) và `Order.paymentStatus`. **Chưa tạo `Notification`** cho Khách và Admin.
   - `refundPaymentAdmin` (dòng 533–556): Admin hoàn tiền thủ công tại `/api/admin/payments/:id/refund`. **Chưa truyền `adminId` và chưa báo `Notification`** (`type: "payment"`) về cho Khách hàng.

### 2.2. Hiện trạng hạ tầng Notification & Socket tại `BACK_END`

- **Models đã có sẵn trong [models/index.ts](../BACK_END/src/models/index.ts):**
  - [Notification.model.ts](../BACK_END/src/models/Notification.model.ts): Đầy đủ trường `userId`, `senderId`, `type` (`"order" | "payment" | "review" | "chat" | "account" | "stock" | "promotion"`), `title`, `content`, `referenceType` (`"order" | "product" | "review" | "conversation" | "coupon" | "account"`), `referenceId`, `actionUrl`, `isRead`, `readAt`, cùng các index tối ưu badge và phân trang.
  - [Announcement.model.ts](../BACK_END/src/models/Announcement.model.ts), [AnnouncementTarget.model.ts](../BACK_END/src/models/AnnouncementTarget.model.ts), [AnnouncementRead.model.ts](../BACK_END/src/models/AnnouncementRead.model.ts).
- **Thành phần chưa có:**
  - Chưa có `notification.service.ts`, `notification.controller.ts`, `notification.routes.ts`, `notification.validator.ts`.
  - Chưa có `announcement.service.ts`, `announcement.controller.ts`, `announcement.routes.ts`.
  - [app.ts](../BACK_END/app.ts) chưa khai báo `/api/notifications`, `/api/admin/notifications`, `/api/announcements`, `/api/admin/announcements`.
  - [socketEmitter.ts](../BACK_END/src/socket/socketEmitter.ts) chưa có hàm emit sự kiện thông báo (`notification:new`, `order:status_updated`, `order:created` / `admin:order_updated`...).

---

## 3. RÀ SOÁT CHI TIẾT PHÂN HỆ QUẢN TRỊ (`ADMIN`)

### 3.1. Các tính năng liên quan đến Đơn hàng

| Thành phần | File nguồn | Hiện trạng thực tế | Vấn đề / Khoảng trống phát hiện |
| :--- | :--- | :--- | :--- |
| **Danh sách Đơn hàng** | [OrdersPage.tsx](../ADMIN/src/pages/orders/OrdersPage.tsx) | Đã nối API thật `GET /api/admin/orders`, lọc từ khóa, trạng thái đơn, trạng thái thanh toán, phương thức, phân trang 7 dòng/trang. | 1. **Chưa tự động cập nhật real-time** khi có đơn mới hoặc khi khách hủy/xác nhận nhận hàng.<br>2. Lưu ý: 3 thẻ `StatCard` ("Chờ xác nhận", "Đang giao", "Doanh thu hoàn thành") hiện tính trên `orders` của **trang hiện tại**, không phải toàn hệ thống. |
| **Chi tiết & Xử lý Đơn hàng** | [OrderDetailPage.tsx](../ADMIN/src/pages/orders/OrderDetailPage.tsx) | Đã nối API thật `GET /api/admin/orders/:id`, `GET /api/admin/order-items`, và đổi trạng thái qua `PUT /api/admin/orders/:id/status` theo `ALLOWED_TRANSITIONS`. | 1. **Bug cập nhật UI cục bộ (dòng 300–303):** Khi `updateOrderStatus` thành công, code chỉ set `{ ...currentOrder, status: selectedStatus, updatedAt: now }` mà **không lấy object `order` từ `response.data`**. Hệ quả: [OrderStatusTimeline.tsx](../ADMIN/src/pages/orders/components/OrderStatusTimeline.tsx) không hiện mốc giờ mới (`confirmedAt`, `shippedAt`, `deliveredAt`...) và badge `paymentStatus` không tự đổi (COD `paid` khi `delivered`, hoặc `refunded` khi hủy/hoàn) cho tới khi F5.<br>2. Không lắng nghe socket khi khách tự hủy/xác nhận nhận hàng ngay lúc Admin đang mở đơn đó. |
| **Router Đơn hàng** | [routes/index.tsx](../ADMIN/src/routes/index.tsx#L193-L208) | Đã khai báo `/orders` và `/orders/:id`. | Route `path: 'orders'` bị **khai báo trùng 2 lần** (dòng 194 và dòng 202). |
| **Quản lý Thanh toán** | [PaymentsPage.tsx](../ADMIN/src/pages/payments/PaymentsPage.tsx) | Đã nối API thật `/api/admin/payments`, hỗ trợ lọc và hoàn tiền (`refund`). | Hoàn tiền xong chưa có phản hồi thông báo gửi sang Client. |

### 3.2. Các tính năng liên quan đến Thông báo, Header & Real-time bên `ADMIN`

1. **Header & Chuông thông báo không xuất hiện ở các trang nghiệp vụ:**
   - [AdminLayout.tsx](../ADMIN/src/layouts/AdminLayout.tsx) chỉ render `<Sidebar />` và `<Outlet />` — **không render `<Header />`**.
   - [Header.tsx](../ADMIN/src/layouts/Header.tsx) (nơi chứa nút Chuông `<Bell />` có chấm đỏ tĩnh tại dòng 115–127) hiện **chỉ được import và render ở duy nhất [DashboardPage.tsx](../ADMIN/src/pages/dashboard/DashboardPage.tsx#L15)**.
   - Vì vậy, khi Admin làm việc ở `/orders`, `/orders/:id`, `/payments`, `/products`, `/customers`..., Admin **không thấy Header và không thấy Chuông thông báo**. Nút Chuông trên `Header.tsx` cũng chưa có `onClick`, chưa có dropdown, chưa có số lượng chưa đọc (`unreadCount`).

2. **Socket.IO bên `ADMIN` chưa chạy toàn cục:**
   - [socketClient.ts](../ADMIN/src/services/socket/socketClient.ts) đã cấu hình singleton + JWT `authToken.get()`.
   - Tuy nhiên, hiện tại chỉ có [useAdminChatSocket.ts](../ADMIN/src/hooks/useAdminChatSocket.ts) gọi `connectSocket()`, và hook này **chỉ mount khi vào `/conversations`**. Nếu Admin đang ở `/dashboard` hoặc `/orders`, Socket.IO **không kết nối**, nên sẽ bỏ lỡ toàn bộ sự kiện đơn hàng mới theo thời gian thực.
   - [AuthContext.tsx](../ADMIN/src/contexts/AuthContext.tsx#L237-L243) khi `logout` chưa gọi `disconnectSocket()`.

3. **Hệ thống Toast bên `ADMIN` chưa được kích hoạt ở Root:**
   - File [ToastProvider.tsx](../ADMIN/src/components/ui/feedback/ToastProvider.tsx) đã viết sẵn (`useToast()`), nhưng [ADMIN/src/main.tsx](../ADMIN/src/main.tsx) **chưa bọc `<ToastProvider>`** quanh `<RouterProvider />`. Do đó hiện chưa thể hiển thị toast popup khi có đơn hàng mới.

4. **Trang Thông báo (`/notifications`) & Dịch vụ API đang dùng Mock + Lệch Schema:**
   - [NotificationsPage.tsx](../ADMIN/src/pages/notifications/NotificationsPage.tsx) đang khởi tạo state trực tiếp từ `notificationsMock` ([notifications.mock.ts](../ADMIN/src/mocks/notifications.mock.ts)), chưa gọi API.
   - [notifications.service.ts](../ADMIN/src/services/notifications/notifications.service.ts) gọi endpoint `/admin/notifications`, mới có 3 hàm (`getNotifications`, `markAsRead`, `markAllAsRead`), **thiếu `deleteNotification` và `clearRead`** (dù UI `NotificationsPage.tsx` có nút xóa từng cái và nút **"Xóa đã đọc"**).
   - **Lệch kiểu dữ liệu nghiêm trọng** giữa [ADMIN/src/types/notification.types.ts](../ADMIN/src/types/notification.types.ts) và [BACK_END/src/models/Notification.model.ts](../BACK_END/src/models/Notification.model.ts) (chi tiết ở Mục 5).

5. **Các lỗi tồn đọng khác trong `ADMIN` (đã đối chiếu với tài liệu gốc):**
   - **Route `/announcements` vẫn lỗi:** [ADMIN/src/routes/index.tsx](../ADMIN/src/routes/index.tsx#L50) vẫn import `AnnouncementsPage` nhầm từ `AnnouncementFormModal` và truyền `open={false}` (dòng 223–228); [AnnouncementsPage.tsx](../ADMIN/src/pages/announcements/AnnouncementsPage.tsx) vẫn dùng `announcementsMock` (và dòng 270 có câu confirm chưa chuẩn hóa ngôn ngữ: `"Mày có chắc muốn xóa..."`).
   - **Trang Tồn kho `/inventory`:** [InventoryPage.tsx](../ADMIN/src/pages/inventory/InventoryPage.tsx) vẫn 0 byte và chưa có trong router, dù [navigation.ts](../ADMIN/src/constants/navigation.ts#L204-L214) có menu `/inventory`. (Thông báo `stock` trong tài liệu gốc đề xuất trỏ về `/product-variants` hoặc hoàn thiện trang `/inventory`).
   - **Cấu hình fallback Port Socket:** [ADMIN/src/services/socket/socketClient.ts](../ADMIN/src/services/socket/socketClient.ts#L48) fallback `http://localhost:5000`, khớp với `vite.config.ts` proxy `http://localhost:5000`, nhưng [BACK_END/server.ts](../BACK_END/server.ts#L9) fallback `5001` nếu thiếu `PORT` trong `.env`.

---

## 4. RÀ SOÁT CHI TIẾT PHÂN HỆ KHÁCH HÀNG (`FRONT_END`)

### 4.1. Các tính năng liên quan đến Đặt hàng, Thanh toán & Đơn hàng

| Thành phần | File nguồn | Hiện trạng thực tế | Vấn đề / Khoảng trống phát hiện |
| :--- | :--- | :--- | :--- |
| **Thanh toán / Đặt hàng** | [CheckoutPage.tsx](../FRONT_END/src/pages/checkout/CheckoutPage.tsx) | Đã nối API `previewCheckout` & `placeOrder`. Hỗ trợ chọn địa chỉ, áp coupon, ghi chú, chọn `COD` hoặc `MOMO`. | - Chỉ mới hiển thị 2 phương thức `COD` và `MOMO` trên UI (dù type `PaymentMethod` có `BANK`, `VNPAY`, `ZALOPAY`).<br>- Đặt `COD` xong điều hướng tới `/payment/result?order=...&status=placed&id=...`. Đặt `MOMO` chuyển qua `/payment/momo` (mock) hoặc link MoMo thật. |
| **Thanh toán MoMo Mock & Kết quả** | [MomoCheckoutPage.tsx](../FRONT_END/src/pages/payment/MomoCheckoutPage.tsx), [PaymentResultPage.tsx](../FRONT_END/src/pages/payment/PaymentResultPage.tsx) | Đã nối API `/api/payments/mock/complete` và hiển thị kết quả thanh toán, có nút xem chi tiết đơn `/orders/:id`. | Chưa nhận được thông báo xác nhận thanh toán lưu trong hộp thông báo. |
| **Danh sách Đơn hàng** | [OrdersPage.tsx](../FRONT_END/src/pages/orders/OrdersPage.tsx) | Gọi `GET /api/orders/my-orders`, lọc 8 trạng thái (`pending`..`returned`), phân trang. | **Không tự cập nhật real-time:** Khi Admin chuyển trạng thái, khách phải tự F5 hoặc chuyển tab lọc mới thấy trạng thái mới. |
| **Chi tiết Đơn hàng** | [OrderDetailPage.tsx](../FRONT_END/src/pages/orders/OrderDetailPage.tsx) | Gọi `GET /api/orders/:id` & `/items`. Hiển thị stepper tiến trình, nút **"Thanh toán MoMo"** (nếu chưa trả), nút **"Hủy đơn"** (`pending`/`confirmed` & chưa `paid`), nút **"Đã nhận hàng"** (`status === "delivered"`). | 1. **Không tự cập nhật real-time:** Khi Admin đổi trạng thái (VD: `processing` làm ẩn nút Hủy đơn, hoặc `delivered` làm hiện nút Đã nhận hàng), UI không tự `reload()` nếu khách đang mở sẵn trang.<br>2. Chưa render `order.bankTransferInfo` nếu đơn dùng `BANK`.<br>3. Chưa có UI gửi đánh giá sản phẩm sau khi `completed` (như tài liệu gốc đã nêu). |
| **Tài khoản & Lịch sử thanh toán** | [AccountPage.tsx](../FRONT_END/src/pages/account/AccountPage.tsx) | Đã nối API thống kê (`totalOrders`, `totalSpent`), địa chỉ, hồ sơ, danh sách giao dịch thanh toán (`/api/payments/my-payments`). | Khi đơn hàng chuyển sang `completed` qua socket hoặc được hoàn tiền, số liệu tổng quan chưa tự refresh nếu đang mở trang. |

### 4.2. Các tính năng liên quan đến Thông báo & Socket bên `FRONT_END`

1. **Header chưa có Chuông thông báo:**
   - [FRONT_END/src/components/layout/Header.tsx](../FRONT_END/src/components/layout/Header.tsx#L39-L72) trong `.tools` chỉ có 4 icon: `Tài khoản` (`/account`), `Tìm kiếm`, `Yêu thích` (`/wishlist`), `Giỏ hàng` (`Cart` + badge).
   - **Chưa có icon Chuông thông báo (`NotificationBell`)**, chưa có badge số chưa đọc, chưa có Dropdown/Drawer danh sách thông báo, và chưa có trang `/notifications` (nếu cần xem tất cả).

2. **Chưa có Notification Service & Socket Listener toàn cục:**
   - Thư mục `FRONT_END/src/services/` hiện **chưa có `notification.service.ts`**.
   - [FRONT_END/src/services/socket/socketClient.ts](../FRONT_END/src/services/socket/socketClient.ts) đã kết nối JWT token của khách hàng (nhờ đó Backend tự join room `user:${userId}`), nhưng hiện **chỉ được gọi bên trong [CustomerChatWidget.tsx](../FRONT_END/src/components/chat/CustomerChatWidget.tsx#L125)** và chỉ lắng nghe sự kiện chat (`new_message`, `conversation_status_changed`, `user_typing`).
   - [AuthProvider.tsx](../FRONT_END/src/contexts/AuthProvider.tsx#L33-L41) khi `logout` chưa gọi `disconnectSocket()`.
   - **Điểm thuận lợi:** [FRONT_END/src/main.tsx](../FRONT_END/src/main.tsx#L17) đã mount sẵn `<ToastProvider />` (`react-hot-toast`) và có hàm `showToast()` ([common/index.ts](../FRONT_END/src/components/common/index.ts)), có thể dùng ngay để hiện popup thông báo khi nhận event từ Socket.IO.

---

## 5. PHÁT HIỆN CHÊNH LỆCH KỸ THUẬT & LỖI CẦN KHẮC PHỤC TRƯỚC KHI CODE

Khi rà soát sâu giữa `BACK_END`, `ADMIN` và `FRONT_END`, có **6 điểm chênh lệch quan trọng** cần thống nhất ngay để tránh lỗi runtime hoặc lệch dữ liệu khi triển khai Notification Đơn hàng:

### 5.1. Lệch tên Room Socket Admin giữa Tài liệu gốc và Code thực tế
- **Tài liệu gốc:** Gọi room admin là `admins`.
- **Code thực tế ([BACK_END/src/socket/index.ts](../BACK_END/src/socket/index.ts#L152-L155)):** Dùng room **`admin_channel`**.
- **Quyết định cần chốt:** Dùng **`admin_channel`** cho mọi emitter gửi Admin (`emitNotificationToAdmins`, `emitOrderCreatedToAdmins`, `emitOrderUpdatedToAdmins`) để thống nhất với hệ thống CSKH đang chạy.

### 5.2. Lệch hoàn toàn Schema giữa `ADMIN/src/types/notification.types.ts` và `BACK_END/src/models/Notification.model.ts`

| Thuộc tính | `BACK_END` (`Notification.model.ts` + `toJSON`) | `ADMIN` (`notification.types.ts` & `notifications.mock.ts`) | Rủi ro nếu không chuẩn hóa |
| :--- | :--- | :--- | :--- |
| Kiểu ID | `id: string` (Mongo ObjectId), `userId: string`, `senderId: string \| null`, `referenceId: string \| null` | `id: number`, `user_id: number`, `sender_id: number \| null`, `reference_id: number \| null` | `ADMIN` gọi `handleMarkRead(id: number)` sẽ hỏng với Mongo ObjectId string. |
| Quy ước đặt tên | `camelCase`: `isRead`, `readAt`, `actionUrl`, `referenceType`, `createdAt`, `updatedAt` | `snake_case`: `is_read`, `read_at`, `action_url`, `reference_type`, `created_at`, `updated_at` | UI Admin đọc `notification.is_read` / `action_url` sẽ luôn `undefined`. |
| Enum `referenceType` | Chỉ cho phép: `"order" \| "product" \| "review" \| "conversation" \| "coupon" \| "account"` | Mock đang dùng thêm `'announcement'`, `'payment'`, `'user'` | Lưu DB với `'payment'` hay `'announcement'` sẽ bị Mongoose ValidationError! (Thông báo thanh toán phải dùng `referenceType: "order"`, `type: "payment"`). |
| Trường `senderName` | Không có trên Schema `Notification` (chỉ có `senderId` ref `User`) | UI `NotificationList.tsx` hiển thị `notification.sender_name` | Backend cần `.populate("senderId", "name avatar")` hoặc trả kèm `senderName` trong DTO response & socket payload. |

### 5.3. Lệch `actionUrl` theo từng đối tượng nhận (Admin vs Client)
- Trong bảng `Notification`, mỗi bản ghi thuộc về **1 `userId` cụ thể** (hoặc của Admin, hoặc của Khách hàng):
  - Với bản ghi tạo cho **Admin**: `actionUrl` phải là `/orders/${order._id}` (khớp route [ADMIN/src/routes/index.tsx](../ADMIN/src/routes/index.tsx#L206)). *(Lưu ý: `notifications.mock.ts` hiện trỏ `/orders` chung chung).*
  - Với bản ghi tạo cho **Client**: `actionUrl` phải là `/orders/${order._id}` (khớp route [FRONT_END/src/routes/router.tsx](../FRONT_END/src/routes/router.tsx#L43)).
  - Với thông báo tồn kho (`type: "stock"`): `ADMIN` chưa có trang `/inventory` (file rỗng), nên `actionUrl` của Admin nên trỏ về `/product-variants` (hoặc `/products/${productId}`) cho tới khi trang `/inventory` được xây dựng.

### 5.4. Bug không cập nhật đầy đủ `Order` trong `ADMIN/OrderDetailPage.tsx`
- Tại [OrderDetailPage.tsx](../ADMIN/src/pages/orders/OrderDetailPage.tsx#L300-L303), sau khi gọi `ordersService.updateOrderStatus()`, component chỉ ghi đè `status` và `updatedAt` thay vì lấy object `Order` mới nhất từ `response.data`.
- Cần sửa thành cập nhật từ `response.data` (sau khi normalize `_id || id`) để Timeline và Trạng thái thanh toán (`paid`/`refunded`) hiển thị đúng tức thì.

### 5.5. Thiếu `disconnectSocket()` khi đăng xuất ở cả `ADMIN` và `FRONT_END`
- Cả [ADMIN AuthContext](../ADMIN/src/contexts/AuthContext.tsx) lẫn [FRONT_END AuthProvider](../FRONT_END/src/contexts/AuthProvider.tsx) đều chưa gọi `disconnectSocket()` khi `logout()`. Nếu đổi tài khoản trên cùng trình duyệt mà không reload trang, socket cũ vẫn ở room `user:${oldUserId}` và nhận nhầm thông báo của tài khoản trước.

### 5.6. Môi trường Socket Port & Proxy
- `ADMIN/vite.config.ts` (port `5173`) và `FRONT_END/vite.config.ts` (port `3000`) đều proxy `/api` và `/socket.io` về `http://localhost:5000`.
- Tuy nhiên [BACK_END/server.ts](../BACK_END/server.ts#L9) fallback `PORT = process.env.PORT || 5001`. Cần đảm bảo `.env` backend luôn đặt `PORT=5000` (như `.env.example`) hoặc đồng bộ biến `VITE_SOCKET_URL`.

---

## 6. ĐẶC TẢ LUỒNG NOTIFICATION ĐƠN HÀNG 2 CHIỀU (CLIENT ⇄ ADMIN)

Dựa trên kiến trúc của `Notification.model.ts` và nghiệp vụ đơn hàng hiện hữu, toàn bộ vòng đời đơn hàng cần bắn thông báo **Lưu DB (`Notification`) + Đẩy Real-time (`Socket.IO`)** theo ma trận sau:

### 6.1. Luồng từ Client / Payment Gateway ➔ Đẩy về Admin (`room: admin_channel`)

> **Cơ chế lưu DB:** Truy vấn tất cả user `{ role: "admin", status: "active" }` (hỗ trợ đa nhân viên quản trị) và `Notification.insertMany(...)` — mỗi Admin có 1 bản ghi riêng để trạng thái `isRead` / `delete` độc lập nhau, đồng thời emit socket tới `admin_channel` (hoặc emit riêng từng `user:${adminId}` kèm `notification` có `id` thật của admin đó để bấm "đánh dấu đã đọc" chính xác).

| STT | Sự kiện kích hoạt | Vị trí gắn Trigger (`BACK_END`) | `type` | `referenceType` | Nội dung thông báo gửi Admin | `actionUrl` (Admin) |
| :-: | :--- | :--- | :---: | :---: | :--- | :--- |
| **1** | **Khách đặt đơn hàng mới** | `placeOrder` ([checkout.service.ts](../BACK_END/src/services/checkout.service.ts#L326)) | `order` | `order` | **Title:** `Đơn hàng mới #${order.orderNumber}`<br>**Content:** `${order.customerName} vừa đặt đơn ${formatMoney(order.totalAmount)} (${order.paymentMethod}). Cần xác nhận xử lý.` | `/orders/${order._id}` |
| **2** | **Khách thanh toán Online thành công / thất bại** | `applyGatewayResult` ([payment.service.ts](../BACK_END/src/services/payment.service.ts#L364)) khi `!alreadyProcessed` | `payment` | `order` | - Thành công: `Đơn #${order.orderNumber} đã thanh toán ${gateway}`<br>- Thất bại: `Thanh toán ${gateway} cho đơn #${order.orderNumber} thất bại` | `/orders/${order._id}` |
| **3** | **Khách tự hủy đơn hàng** | `cancelMyOrder` ([order.service.ts](../BACK_END/src/services/order.service.ts#L156)) | `order` | `order` | **Title:** `Khách đã hủy đơn #${order.orderNumber}`<br>**Content:** `${order.customerName} đã tự hủy đơn hàng. Tồn kho và mã giảm giá (nếu có) đã được hoàn lại.` | `/orders/${order._id}` |
| **4** | **Khách xác nhận đã nhận hàng** | `confirmDeliveryByCustomer` ([order.service.ts](../BACK_END/src/services/order.service.ts#L126)) | `order` | `order` | **Title:** `Đơn #${order.orderNumber} đã hoàn tất`<br>**Content:** `Khách hàng ${order.customerName} đã xác nhận nhận hàng thành công.` | `/orders/${order._id}` |
| **5** | **Cảnh báo tồn kho thấp sau khi đặt đơn** *(khuyến nghị)* | `placeOrder` ([checkout.service.ts](../BACK_END/src/services/checkout.service.ts#L306)) khi biến thể còn `<= 5` | `stock` | `product` | **Title:** `Sản phẩm sắp hết hàng (${variant.sku})`<br>**Content:** `${productName} (${variant.sku}) chỉ còn ${stockQuantity} sản phẩm trong kho.` | `/product-variants` |

> **Lưu ý:** Ở sự kiện (1) `placeOrder`, nếu đơn dùng `MOMO`/`VNPAY`, Admin vẫn nên nhận thông báo đơn mới ngay khi `placeOrder` (trạng thái thanh toán `pending`), và khi khách thanh toán xong ở sự kiện (2) sẽ nhận thêm thông báo thanh toán thành công để tiến hành xác nhận đơn.

### 6.2. Luồng từ Admin / Hệ thống ➔ Đẩy về Client (`room: user:${order.userId}`)

| STT | Sự kiện kích hoạt | Vị trí gắn Trigger (`BACK_END`) | `type` | `referenceType` | Nội dung thông báo gửi Khách hàng | `actionUrl` (Client) |
| :-: | :--- | :--- | :---: | :---: | :--- | :--- |
| **1** | **Khách đặt đơn thành công (xác nhận hệ thống)** | `placeOrder` ([checkout.service.ts](../BACK_END/src/services/checkout.service.ts#L326)) | `order` | `order` | **Title:** `Đặt hàng thành công #${order.orderNumber}`<br>**Content:** `Đơn hàng của bạn đang chờ cửa hàng xác nhận.` | `/orders/${order._id}` |
| **2** | **Admin ➔ `confirmed`** | `updateOrderStatusAdmin` ([order.service.ts](../BACK_END/src/services/order.service.ts#L299)) | `order` | `order` | **Title:** `Đơn hàng #${order.orderNumber} đã được xác nhận`<br>**Content:** `Cửa hàng đã xác nhận đơn và đang chuẩn bị hàng cho bạn.` | `/orders/${order._id}` |
| **3** | **Admin ➔ `processing`** | `updateOrderStatusAdmin` | `order` | `order` | **Title:** `Đơn hàng #${order.orderNumber} đang được đóng gói`<br>**Content:** `Đơn hàng đang trong quá trình đóng gói để bàn giao vận chuyển.` | `/orders/${order._id}` |
| **4** | **Admin ➔ `shipping`** | `updateOrderStatusAdmin` | `order` | `order` | **Title:** `Đơn hàng #${order.orderNumber} đang được giao`<br>**Content:** `Đơn hàng đã giao cho đơn vị vận chuyển. Vui lòng chú ý điện thoại.` | `/orders/${order._id}` |
| **5** | **Admin ➔ `delivered`** | `updateOrderStatusAdmin` | `order` | `order` | **Title:** `Đơn hàng #${order.orderNumber} đã giao thành công`<br>**Content:** `Vui lòng kiểm tra sản phẩm và bấm "Đã nhận hàng" để hoàn tất đơn.` | `/orders/${order._id}` |
| **6** | **Admin ➔ `completed`** *(nếu Admin chốt trực tiếp từ `shipping`/`delivered`)* | `updateOrderStatusAdmin` | `order` | `order` | **Title:** `Đơn hàng #${order.orderNumber} đã hoàn tất`<br>**Content:** `Cảm ơn bạn đã mua sắm! Đơn hàng #${order.orderNumber} đã hoàn thành.` | `/orders/${order._id}` |
| **7** | **Admin ➔ `cancelled`** | `updateOrderStatusAdmin` ([order.service.ts](../BACK_END/src/services/order.service.ts#L283)) | `order` | `order` | **Title:** `Đơn hàng #${order.orderNumber} đã bị hủy`<br>**Content:** `Đơn hàng đã bị hủy bởi cửa hàng.` *(Nếu đã hoàn tiền: cộng thêm thông báo `type: "payment"` bên dưới)* | `/orders/${order._id}` |
| **8** | **Admin ➔ `returned`** | `updateOrderStatusAdmin` ([order.service.ts](../BACK_END/src/services/order.service.ts#L296)) | `order` | `order` | **Title:** `Xác nhận hoàn trả đơn #${order.orderNumber}`<br>**Content:** `Yêu cầu hoàn trả cho đơn hàng #${order.orderNumber} đã được xử lý.` | `/orders/${order._id}` |
| **9** | **Thanh toán Online thành công / thất bại** | `applyGatewayResult` ([payment.service.ts](../BACK_END/src/services/payment.service.ts#L364)) | `payment` | `order` | - Thành công: `Thanh toán đơn #${order.orderNumber} thành công`<br>- Thất bại: `Thanh toán đơn #${order.orderNumber} chưa thành công` | `/orders/${order._id}` |
| **10** | **Hoàn tiền (tự động khi hủy/trả hoặc Admin hoàn thủ công)** | `refundPaymentAdmin` & nhánh `cancelled`/`returned` | `payment` | `order` | **Title:** `Đã hoàn tiền đơn hàng #${order.orderNumber}`<br>**Content:** `Khoản thanh toán ${formatMoney(amount)} cho đơn #${order.orderNumber} đã được hoàn lại.` | `/orders/${order._id}` |

### 6.3. Sự kiện Socket.IO cần bổ sung (tách biệt Event Thông báo & Event Đồng bộ dữ liệu Đơn hàng)

Để UI không chỉ hiện Chuông/Toast mà còn **tự cập nhật danh sách & chi tiết đơn hàng không cần F5**, nên dùng 2 nhóm sự kiện song song:

1. **`notification:new`** (gửi tới `user:${userId}`):
   - Payload: Object `Notification` chuẩn hóa `camelCase` (`id`, `userId`, `senderId`, `senderName`, `type`, `title`, `content`, `referenceType`, `referenceId`, `actionUrl`, `isRead`, `readAt`, `createdAt`).
   - *Lưu ý thiết kế quan trọng cho Admin:* Khi có nhiều tài khoản Admin, mỗi Admin có `Notification._id` khác nhau trong DB. Vì vậy thay vì emit 1 payload chung vào `admin_channel` (dùng chung 1 `_id` sẽ khiến Admin B đánh dấu đã đọc nhầm vào ID của Admin A), backend nên loop qua từng notification đã `insertMany` và **emit `notification:new` tới từng `user:${notif.userId}`**! Còn room `admin_channel` dùng để emit sự kiện đồng bộ danh sách đơn hàng (`order:created`, `order:updated`).
2. **`order:created`** (gửi tới `admin_channel`):
   - Payload: `{ orderId, orderNumber, status, paymentStatus, paymentMethod, totalAmount, customerName, createdAt }`.
   - Tác dụng: Trang `OrdersPage` và `DashboardPage` bên `ADMIN` tự reload danh sách đơn hàng ngay lập tức.
3. **`order:status_updated`** (gửi tới `user:${order.userId}` **và** `admin_channel`):
   - Payload: `{ orderId, orderNumber, status, previousStatus, paymentStatus, updatedAt, actorRole: 'admin' | 'customer' | 'system' }`.
   - Tác dụng:
     - `FRONT_END` (`OrdersPage`, `OrderDetailPage`) tự `reload()` nếu đang mở danh sách đơn hoặc đúng `id` đơn hàng đó (hiện/ẩn nút "Hủy đơn", "Đã nhận hàng", cập nhật stepper).
     - `ADMIN` (`OrdersPage`, `OrderDetailPage`) tự reload khi khách hàng bấm "Hủy đơn" hoặc "Đã nhận hàng".

---

## 7. ĐỀ XUẤT KIẾN TRÚC & LỘ TRÌNH TRIỂN KHAI CỤ THỂ

Để triển khai sạch, ít rủi ro và giữ nguyên các luồng đang chạy ổn định (Auth, Order, Checkout, Payment, Chat CSKH), đề xuất chia làm **4 bước**:

### Bước 1 — Chuẩn hóa Backend Notification Engine & Socket Emitter
1. Tạo `BACK_END/src/services/notification.service.ts`:
   - `formatNotificationDTO(doc)` chuẩn `camelCase` (`id`, `userId`, `senderId`, `senderName`, `type`, `title`, `content`, `referenceType`, `referenceId`, `actionUrl`, `isRead`, `readAt`, `createdAt`, `updatedAt`).
   - `notifyUser(payload)`: Tạo 1 bản ghi `Notification` + gọi `emitNotificationToUser(userId, dto)`.
   - `notifyAdmins(payload)`: Tìm các `User` có `{ role: "admin", status: "active" }`, `Notification.insertMany(...)`, và emit `notification:new` tới từng `user:${adminId}` với đúng `id` bản ghi của admin đó.
   - Các hàm CRUD: `getUserNotifications`, `getUnreadCount`, `markNotificationAsRead`, `markAllNotificationsAsRead`, `deleteNotification`, `clearReadNotifications` (luôn kiểm tra `userId` sở hữu).
2. Mở rộng `BACK_END/src/socket/socketEmitter.ts`:
   - Thêm `emitNotificationToUser(userId, notification)`.
   - Thêm `emitOrderCreatedToAdmins(orderSummary)`.
   - Thêm `emitOrderStatusUpdated(userId, payload)` (emit vào `user:${userId}` và `admin_channel`).
3. Tạo Controller, Validator & Routes:
   - Mount `/api/notifications` (dùng `authMiddleware` — phục vụ cả Customer và Admin đang đăng nhập) và/hoặc alias `/api/admin/notifications` (dùng `authMiddleware` + `roleMiddleware("admin")`) trong `BACK_END/app.ts`.
   - Endpoints tối thiểu:
     - `GET /` (lọc `isRead`, `type`, `search`, phân trang `page`, `limit`, trả kèm `unreadCount`)
     - `GET /unread-count`
     - `PATCH /:id/read`
     - `PATCH /read-all`
     - `DELETE /clear-read` *(đặt trước `/:id` để tránh xung đột route param)*
     - `DELETE /:id`

### Bước 2 — Gắn Trigger vào nghiệp vụ Đơn hàng, Checkout & Payment (`BACK_END`)
1. Cập nhật [order.controller.ts](../BACK_END/src/controllers/order.controller.ts#L113-L127) truyền `req.user!.userId` làm `adminId` vào `orderService.updateOrderStatusAdmin(orderId, nextStatus, adminId)` (và tương tự cho `refundPaymentAdmin` trong `payment.controller.ts`).
2. Gắn trigger không chặn luồng chính (`try/catch` log warning để lỗi notification không làm rollback/hỏng đơn hàng đã lưu) tại:
   - `checkout.service.ts` ➔ `placeOrder` (báo Admin đơn mới + báo Khách đặt đơn thành công + cảnh báo tồn kho `<= 5`).
   - `order.service.ts` ➔ `updateOrderStatusAdmin` (báo Khách theo bảng ánh xạ 7 trạng thái + báo hoàn tiền nếu `paid -> refunded` + emit `order:status_updated`).
   - `order.service.ts` ➔ `cancelMyOrder` & `confirmDeliveryByCustomer` (báo Admin + emit `order:status_updated`).
   - `payment.service.ts` ➔ `applyGatewayResult` & `refundPaymentAdmin` (báo Khách & Admin).

### Bước 3 — Hoàn thiện Chuông thông báo, Toast & Real-time bên `ADMIN`
1. **Sửa nền tảng Layout & Toast:**
   - Bọc `<ToastProvider>` trong [ADMIN/src/main.tsx](../ADMIN/src/main.tsx).
   - Đưa `<Header />` vào [AdminLayout.tsx](../ADMIN/src/layouts/AdminLayout.tsx) (truyền `title` động theo route từ cấu hình, gỡ `<Header />` trùng lặp ở `DashboardPage.tsx`) để Chuông thông báo hiển thị ở **mọi trang quản trị**.
   - Gọi `disconnectSocket()` trong `logout` của [ADMIN AuthContext](../ADMIN/src/contexts/AuthContext.tsx).
2. **Global Admin Notification Context / Hook:**
   - Tạo `AdminNotificationProvider` (hoặc hook gắn trong `AdminLayout`) luôn kết nối Socket.IO khi `isAuthenticated === true`.
   - Khi nhận `notification:new`: tăng `unreadCount`, thêm vào danh sách thông báo gần nhất, phát âm thanh nhẹ (`playNotificationChime`), và bật `toast.info(notif.title, notif.content)` với nút click nhảy thẳng tới `notif.actionUrl` (VD: `/orders/:id`).
3. **Nâng cấp UI Chuông Header & Trang `/notifications`:**
   - Chuẩn hóa [ADMIN/src/types/notification.types.ts](../ADMIN/src/types/notification.types.ts) sang `camelCase` + `id: string` khớp Backend.
   - Bổ sung `deleteNotification` và `clearRead` vào [notifications.service.ts](../ADMIN/src/services/notifications/notifications.service.ts).
   - Gắn Dropdown danh sách thông báo gần nhất + badge số chưa đọc thật lên nút `<Bell />` của [Header.tsx](../ADMIN/src/layouts/Header.tsx).
   - Thay thế `notificationsMock` trong [NotificationsPage.tsx](../ADMIN/src/pages/notifications/NotificationsPage.tsx) bằng `notificationsService` + đồng bộ real-time.
4. **Đồng bộ real-time & sửa lỗi trang Đơn hàng:**
   - Sửa [OrderDetailPage.tsx](../ADMIN/src/pages/orders/OrderDetailPage.tsx#L300-L303) cập nhật state `order` từ `response.data`.
   - Lắng nghe `order:created` và `order:status_updated` trong `OrdersPage.tsx` và `OrderDetailPage.tsx` để tự refresh.
   - Xóa route `orders` bị khai báo trùng trong [ADMIN/src/routes/index.tsx](../ADMIN/src/routes/index.tsx#L202-L204) (và sửa route `/announcements` nếu triển khai song song).

### Bước 4 — Hoàn thiện Chuông thông báo, Toast & Real-time bên `FRONT_END`
1. Tạo `FRONT_END/src/services/notification.service.ts` gọi `/api/notifications` (`getNotifications`, `getUnreadCount`, `markAsRead`, `markAllAsRead`, `deleteNotification`).
2. Tạo `NotificationContext` / `useCustomerNotifications` gắn trong `StoreLayout.tsx` (hoặc `App`):
   - Khi `user` đã đăng nhập: gọi `connectSocket()` toàn cục (không phụ thuộc vào `CustomerChatWidget`), nạp `unreadCount` + danh sách gần nhất.
   - Khi `logout` trong [AuthProvider.tsx](../FRONT_END/src/contexts/AuthProvider.tsx): gọi `disconnectSocket()`.
   - Khi nhận `notification:new`: cập nhật state + badge chuông và gọi `showToast(notif.title, "info")`.
3. Nâng cấp [FRONT_END/src/components/layout/Header.tsx](../FRONT_END/src/components/layout/Header.tsx):
   - Thêm icon Chuông thông báo (`NotificationBell`) kèm badge số chưa đọc ngay cạnh icon Yêu thích / Giỏ hàng (chỉ hiển thị khi đã đăng nhập).
   - Bấm vào Chuông mở Popover/Dropdown hiển thị các thông báo mới nhất (đơn hàng, thanh toán, khuyến mãi), nút "Đọc tất cả", bấm từng item gọi `markAsRead(id)` và `navigate(notif.actionUrl)` tới `/orders/:id`.
4. Nâng cấp [OrdersPage.tsx](../FRONT_END/src/pages/orders/OrdersPage.tsx) & [OrderDetailPage.tsx](../FRONT_END/src/pages/orders/OrderDetailPage.tsx):
   - Lắng nghe sự kiện Socket `order:status_updated`:
     - Ở `OrdersPage`: tự gọi `reload()` để danh sách đơn nhảy trạng thái ngay lập tức.
     - Ở `OrderDetailPage`: nếu `payload.orderId === id`, tự gọi `reload()` để stepper tiến trình, badge trạng thái và các nút hành động ("Hủy đơn" / "Đã nhận hàng") tự cập nhật không cần F5.
