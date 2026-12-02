# KẾ HOẠCH TRIỂN KHAI HỆ THỐNG NOTIFICATION ĐƠN HÀNG 2 CHIỀU (CLIENT ⇄ ADMIN)
### Dự án: Website Thương Mại Điện Tử Bán Hàng Gia Dụng

> **Tài liệu rà soát nền tảng:** [BAO_CAO_RA_SOAT_ADMIN_DON_HANG_CLIENT_VA_NOTIFICATION.md](./BAO_CAO_RA_SOAT_ADMIN_DON_HANG_CLIENT_VA_NOTIFICATION.md)  
> **Phạm vi thực thi:** `BACK_END`, `ADMIN`, `FRONT_END`, `e2e`  
> **Trọng tâm:** Thông báo giao dịch (Transactional Notification) hai chiều cho **Đơn hàng, Thanh toán & Cảnh báo tồn kho thấp**, kết hợp đồng bộ UI thời gian thực qua **Socket.IO**.  
> **Ngày lập kế hoạch:** 02/12/2026

---

## MỤC LỤC

1. [Bối cảnh hiện trạng & Mục tiêu triển khai](#1-bối-cảnh-hiện-trạng--mục-tiêu-triển-khai)
2. [Kiến trúc tổng thể & Luồng dữ liệu 2 chiều](#2-kiến-trúc-tổng-thể--luồng-dữ-liệu-2-chiều)
3. [Đặc tả kỹ thuật: Database, REST API, Socket Events & Nội dung](#3-đặc-tả-kỹ-thuật-database-rest-api-socket-events--nội-dung)
4. [Kế hoạch thực thi chi tiết (5 Giai đoạn)](#4-kế-hoạch-thực-thi-chi-tiết-5-giai-đoạn)
5. [Chiến lược kiểm thử & Kịch bản nghiệm thu](#5-chiến-lược-kiểm-thử--kịch-bản-nghiệm-thu)
6. [Bảng tổng hợp tiến độ & Tiêu chuẩn Go-Live](#6-bảng-tổng-hợp-tiến-độ--tiêu-chuẩn-go-live)

---

## 1. BỐI CẢNH HIỆN TRẠNG & MỤC TIÊU TRIỂN KHAI

### 1.1. Hiện trạng đã rà soát trong mã nguồn
Qua rà soát thực tế tại [BAO_CAO_RA_SOAT_ADMIN_DON_HANG_CLIENT_VA_NOTIFICATION.md](./BAO_CAO_RA_SOAT_ADMIN_DON_HANG_CLIENT_VA_NOTIFICATION.md):
- **Điểm mạnh sẵn có:**
  - `BACK_END` đã hoàn chỉnh vòng đời Đơn hàng ([order.service.ts](../BACK_END/src/services/order.service.ts)), Đặt hàng ([checkout.service.ts](../BACK_END/src/services/checkout.service.ts)), Thanh toán ([payment.service.ts](../BACK_END/src/services/payment.service.ts)) và Schema [Notification.model.ts](../BACK_END/src/models/Notification.model.ts).
  - Hạ tầng **Socket.IO** đã hoạt động ổn định cho phân hệ Chat CSKH tại [socket/index.ts](../BACK_END/src/socket/index.ts) với xác thực JWT Handshake và cơ chế tự động gia nhập room `user:${user.userId}` (cho mọi user) và `admin_channel` (cho Admin).
  - Cả `ADMIN` và `FRONT_END` đều đã có `socketClient.ts` và hệ thống Toast.
- **Khoảng trống & lỗi cần xử lý đồng thời:**
  1. `BACK_END` chưa có `notification.service.ts`, REST API `/api/notifications`, và chưa gắn trigger bắn thông báo + Socket khi đặt hàng, đổi trạng thái đơn, hủy đơn, xác nhận nhận hàng hoặc thanh toán/hoàn tiền.
  2. `ADMIN` chỉ render [Header.tsx](../ADMIN/src/layouts/Header.tsx) (nơi có nút Chuông) ở `DashboardPage.tsx` thay vì [AdminLayout.tsx](../ADMIN/src/layouts/AdminLayout.tsx); chưa bọc `<ToastProvider>` ở `main.tsx`; [NotificationsPage.tsx](../ADMIN/src/pages/notifications/NotificationsPage.tsx) vẫn dùng `notificationsMock` với schema `snake_case` lệch chuẩn Backend; [OrderDetailPage.tsx](../ADMIN/src/pages/orders/OrderDetailPage.tsx#L300-L303) không cập nhật state `Order` từ `response.data`.
  3. `FRONT_END` chưa có Chuông thông báo trên [Header.tsx](../FRONT_END/src/components/layout/Header.tsx), chưa có `notification.service.ts`, và `OrdersPage` / `OrderDetailPage` chưa tự làm mới khi Admin đổi trạng thái.
  4. Cả `ADMIN` và `FRONT_END` chưa gọi `disconnectSocket()` khi `logout()`.

### 1.2. Mục tiêu đầu ra
1. **Không bao giờ mất thông báo (DB-First Pattern):** Mọi sự kiện đơn hàng đều ghi bền vững vào collection `notifications` trong MongoDB trước, sau đó mới phát qua Socket.IO. Nếu người nhận đang offline, khi mở lại app vẫn thấy đầy đủ thông báo chưa đọc trong Chuông.
2. **Phản hồi tức thời hai chiều (< 300ms):**
   - Client đặt hàng / thanh toán / hủy đơn / xác nhận nhận hàng ➔ Admin nhận Toast + Âm thanh chuông + Badge + danh sách đơn tự cập nhật không cần F5.
   - Admin cập nhật trạng thái đơn / hoàn tiền ➔ Client nhận Toast + Badge chuông + trang chi tiết đơn hàng tự cập nhật bước tiến trình và nút thao tác không cần F5.
3. **An toàn luồng chính (Non-blocking):** Lỗi phát sinh ở tầng Notification/Socket chỉ ghi log cảnh báo, tuyệt đối không làm thất bại giao dịch đặt hàng, thanh toán hoặc đổi trạng thái đơn.

---

## 2. KIẾN TRÚC TỔNG THỂ & LUỒNG DỮ LIỆU 2 CHIỀU

### 2.1. Kiến trúc Room Socket & Phân phối Notification

```mermaid
flowchart TB
    subgraph ClientApp["FRONT_END (Khách hàng)"]
        C_Bell["NotificationBell (Header)<br/>Badge + Dropdown"]
        C_Order["OrdersPage & OrderDetailPage<br/>Auto reload khi có order:status_updated"]
        C_Toast["Toast (showToast)"]
    end

    subgraph BackendHub["BACK_END (Express + Socket.IO)"]
        Services["Order / Checkout / Payment Services"]
        NotifSvc["notification.service.ts<br/>notifyUser() | notifyAdmins()"]
        Emitter["socketEmitter.ts"]
        DB[("MongoDB<br/>notifications")]
        RoomUser["Room: user:{userId}"]
        RoomAdmin["Room: admin_channel"]
    end

    subgraph AdminApp["ADMIN (Quản trị viên)"]
        A_Bell["NotificationBell (Global Header)<br/>Badge + Dropdown + Chime"]
        A_Order["OrdersPage & OrderDetailPage<br/>Auto reload khi có order:created / updated"]
        A_Toast["ToastProvider (Global)"]
    end

    Services -->|"1. Lưu Order / Payment xong"| NotifSvc
    NotifSvc -->|"2. DB-First: insert/insertMany"| DB
    NotifSvc -->|"3a. Emit notification:new cho từng userId"| Emitter
    Services -->|"3b. Emit đồng bộ dữ liệu đơn"| Emitter

    Emitter ==>|"notification:new + order:status_updated"| RoomUser
    Emitter ==>|"order:created + order:status_updated"| RoomAdmin

    RoomUser ==> ClientApp
    RoomUser ==>|"notification:new riêng từng Admin"| A_Bell
    RoomUser ==>|"notification:new"| A_Toast
    RoomAdmin ==> A_Order
```

> [!IMPORTANT]
> **Vì sao `notification:new` gửi tới từng `user:${adminId}` còn `order:created`/`order:status_updated` gửi tới `admin_channel`?**
> Khi hệ thống có từ 2 Admin trở lên, mỗi Admin có một bản ghi `Notification` với `_id` và trạng thái `isRead` độc lập trong MongoDB. Nếu broadcast chung 1 object `Notification` vào `admin_channel`, Admin B bấm "Đánh dấu đã đọc" sẽ gửi nhầm `_id` của Admin A và bị từ chối quyền sở hữu. Do đó:
> - `notifyAdmins()` tạo N bản ghi qua `Notification.insertMany()` rồi emit `notification:new` tới từng `user:${adminId}` kèm đúng `id` của người nhận đó.
> - `admin_channel` nhận các event đồng bộ dữ liệu dùng chung (`order:created`, `order:status_updated`) để mọi tab Admin cập nhật danh sách/chi tiết đơn hàng ngay lập tức.

---

### 2.2. Sequence Diagram 2 luồng trọng tâm

#### Luồng A: Client đặt đơn mới ➔ Admin nhận thông báo & cập nhật danh sách
```mermaid
sequenceDiagram
    autonumber
    actor Customer as Khách hàng (FRONT_END)
    participant API as checkout.service.ts
    participant Notif as notification.service.ts
    participant Socket as socketEmitter.ts
    participant AdminUI as ADMIN (Global Provider + OrdersPage)

    Customer->>API: POST /api/checkout (placeOrder)
    API->>API: Tạo Order, OrderItem, trừ kho, CouponUsage, xóa Cart
    API->>Notif: notifyAdmins(đơn mới) + notifyUser(xác nhận đặt đơn)
    Note right of API: Nếu biến thể <= 5 -> notifyAdmins(stock)
    Notif->>Socket: emitNotificationToUser(adminId, dto) -> user:{adminId}
    Notif->>Socket: emitNotificationToUser(customerId, dto) -> user:{customerId}
    API->>Socket: emitOrderCreatedToAdmins(orderSummary) -> admin_channel
    Socket--)AdminUI: notification:new + order:created (< 100ms)
    AdminUI->>AdminUI: Phát âm thanh + Toast + Tăng Badge + Reload OrdersPage
    API-->>Customer: 201 Created { order, items }
```

#### Luồng B: Admin đổi trạng thái đơn ➔ Client nhận thông báo & cập nhật màn hình đơn
```mermaid
sequenceDiagram
    autonumber
    actor Admin as Admin (OrderDetailPage)
    participant API as order.service.ts
    participant Notif as notification.service.ts
    participant Socket as socketEmitter.ts
    participant ClientUI as FRONT_END (Header + OrderDetailPage)

    Admin->>API: PUT /api/admin/orders/:id/status { status: "delivered" }
    API->>API: Kiểm tra ORDER_STATUS_TRANSITIONS, lưu Order (+ recordCodPayment nếu COD)
    API->>Notif: notifyUser(order.userId, type="order", actionUrl="/orders/"+id)
    Notif->>Socket: emitNotificationToUser(order.userId, dto) -> user:{userId}
    API->>Socket: emitOrderStatusUpdated(order.userId, payload) -> user:{userId} & admin_channel
    API-->>Admin: 200 OK { data: updatedOrder }
    Admin->>Admin: Cập nhật state từ response.data (Timeline + PaymentStatus đổi ngay)
    Socket--)ClientUI: notification:new + order:status_updated (< 100ms)
    ClientUI->>ClientUI: Hiện showToast() + Tăng Badge chuông + OrderDetailPage gọi reload()
```

---

## 3. ĐẶC TẢ KỸ THUẬT: DATABASE, REST API, SOCKET EVENTS & NỘI DUNG

### 3.1. Chuẩn DTO `Notification` thống nhất toàn hệ thống (`camelCase`)
Dựa theo [Notification.model.ts](../BACK_END/src/models/Notification.model.ts):

```ts
export interface NotificationDTO {
  id: string;
  userId: string;
  senderId: string | null;
  senderName: string | null; // Lấy từ populate("senderId", "name") hoặc "Hệ thống" khi null
  type: "order" | "payment" | "review" | "chat" | "account" | "stock" | "promotion";
  title: string;
  content: string | null;
  referenceType: "order" | "product" | "review" | "conversation" | "coupon" | "account" | null;
  referenceId: string | null;
  actionUrl: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
  updatedAt: string;
}
```

### 3.2. Đặc tả REST API Endpoints (`BACK_END`)
Đăng ký route dùng chung cho người dùng đã đăng nhập (`/api/notifications`) và alias cho Admin (`/api/admin/notifications` gắn thêm `roleMiddleware("admin")`):

| Method | Endpoint | Query / Params | Response chuẩn | Ghi chú |
| :---: | :--- | :--- | :--- | :--- |
| `GET` | `/api/notifications`<br>`/api/admin/notifications` | `page`, `limit`, `isRead` (`true`/`false`), `type`, `search` | `{ success, data: NotificationDTO[], pagination, unreadCount }` | Lọc theo `userId = req.user.userId`, sort `createdAt: -1`. |
| `GET` | `/api/notifications/unread-count`<br>`/api/admin/notifications/unread-count` | — | `{ success, data: { unreadCount: number } }` | Dùng khi khởi tạo badge nhẹ. |
| `PATCH` | `/api/notifications/:id/read`<br>`/api/admin/notifications/:id/read` | Param `id` (MongoId) | `{ success, data: NotificationDTO, unreadCount }` | Chỉ update nếu `userId === req.user.userId` (404 nếu không thuộc user). |
| `PATCH` | `/api/notifications/read-all`<br>`/api/admin/notifications/read-all` | — | `{ success, data: { modifiedCount }, unreadCount: 0 }` | Đánh dấu tất cả `isRead: false` của user hiện tại. |
| `DELETE` | `/api/notifications/clear-read`<br>`/api/admin/notifications/clear-read` | — | `{ success, data: { deletedCount }, unreadCount }` | **Phải khai báo trước route `/:id`** trong Express Router. |
| `DELETE` | `/api/notifications/:id`<br>`/api/admin/notifications/:id` | Param `id` (MongoId) | `{ success, data: { id }, unreadCount }` | Xóa 1 thông báo thuộc sở hữu của user. |

### 3.3. Đặc tả Socket.IO Events mới

| Tên Event | Room nhận | Payload | Bên xử lý |
| :--- | :--- | :--- | :--- |
| `notification:new` | `user:${userId}` | `NotificationDTO` | `ADMIN` & `FRONT_END`: Thêm vào đầu list, tăng `unreadCount`, bật Toast (+ phát chime ở Admin). |
| `order:created` | `admin_channel` | `{ orderId, orderNumber, status, paymentStatus, paymentMethod, totalAmount, customerName, createdAt }` | `ADMIN`: `OrdersPage` & `DashboardPage` tự làm mới danh sách. |
| `order:status_updated` | `user:${order.userId}` & `admin_channel` | `{ orderId, orderNumber, status, previousStatus, paymentStatus, updatedAt, actorRole }` | `FRONT_END` & `ADMIN`: `OrdersPage` & `OrderDetailPage` (nếu khớp `orderId`) tự `reload()`. |

### 3.4. Ma trận Trigger & Nội dung Thông báo Đơn hàng

#### A. Phía nhận: Admin (`notifyAdmins`)
| Trigger | `type` | `referenceType` | `title` | `content` | `actionUrl` |
| :--- | :---: | :---: | :--- | :--- | :--- |
| `placeOrder` | `order` | `order` | `Đơn hàng mới #${orderNumber}` | `${customerName} vừa đặt đơn ${total} (${paymentMethod}).` | `/orders/${order._id}` |
| `placeOrder` (tồn kho `<= 5`) | `stock` | `product` | `Sản phẩm sắp hết hàng` | `${productName} (${sku}) chỉ còn ${stock} sản phẩm trong kho.` | `/product-variants` |
| `cancelMyOrder` | `order` | `order` | `Khách đã hủy đơn #${orderNumber}` | `${customerName} đã tự hủy đơn hàng.` | `/orders/${order._id}` |
| `confirmDeliveryByCustomer` | `order` | `order` | `Đơn #${orderNumber} đã hoàn tất` | `Khách hàng ${customerName} đã xác nhận nhận hàng.` | `/orders/${order._id}` |
| `applyGatewayResult` | `payment` | `order` | Thành công: `Đơn #${orderNumber} đã thanh toán ${gateway}`<br>Thất bại: `Thanh toán ${gateway} đơn #${orderNumber} thất bại` | Giao dịch `${transactionCode}` số tiền `${amount}` | `/orders/${order._id}` |

#### B. Phía nhận: Khách hàng (`notifyUser` khi `order.userId != null`)
| Trigger / Trạng thái mới | `type` | `referenceType` | `title` | `content` | `actionUrl` |
| :--- | :---: | :---: | :--- | :--- | :--- |
| `placeOrder` | `order` | `order` | `Đặt hàng thành công #${orderNumber}` | `Đơn hàng của bạn đã được ghi nhận và đang chờ xác nhận.` | `/orders/${order._id}` |
| `confirmed` | `order` | `order` | `Đơn hàng #${orderNumber} đã được xác nhận` | `Cửa hàng đã xác nhận đơn hàng và đang chuẩn bị hàng.` | `/orders/${order._id}` |
| `processing` | `order` | `order` | `Đơn hàng #${orderNumber} đang được đóng gói` | `Sản phẩm trong đơn #${orderNumber} đang được đóng gói.` | `/orders/${order._id}` |
| `shipping` | `order` | `order` | `Đơn hàng #${orderNumber} đang được giao` | `Đơn hàng đã bàn giao đơn vị vận chuyển. Vui lòng chú ý điện thoại.` | `/orders/${order._id}` |
| `delivered` | `order` | `order` | `Đơn hàng #${orderNumber} đã giao thành công` | `Vui lòng kiểm tra sản phẩm và bấm "Đã nhận hàng" để hoàn tất.` | `/orders/${order._id}` |
| `completed` (Admin chốt) | `order` | `order` | `Đơn hàng #${orderNumber} đã hoàn tất` | `Cảm ơn bạn đã mua sắm tại cửa hàng!` | `/orders/${order._id}` |
| `cancelled` (Admin hủy) | `order` | `order` | `Đơn hàng #${orderNumber} đã bị hủy` | `Đơn hàng #${orderNumber} đã bị hủy bởi quản trị viên.` | `/orders/${order._id}` |
| `returned` | `order` | `order` | `Xác nhận hoàn trả đơn #${orderNumber}` | `Yêu cầu hoàn trả cho đơn hàng #${orderNumber} đã được xử lý.` | `/orders/${order._id}` |
| `applyGatewayResult` | `payment` | `order` | Thành công: `Thanh toán đơn #${orderNumber} thành công`<br>Thất bại: `Thanh toán đơn #${orderNumber} chưa thành công` | `Giao dịch ${gateway} (${transactionCode}) đã được ghi nhận.` | `/orders/${order._id}` |
| Hoàn tiền (`refundPaymentAdmin` hoặc hủy/trả đơn `paid`) | `payment` | `order` | `Đã hoàn tiền đơn #${orderNumber}` | `Khoản thanh toán ${refundAmount} cho đơn #${orderNumber} đã được hoàn lại.` | `/orders/${order._id}` |

---

## 4. KẾ HOẠCH THỰC THI CHI TIẾT (5 GIAI ĐOẠN)

```mermaid
flowchart TD
    G1["GIAI ĐOẠN 1 (BACK_END)<br/>Notification Service, Validator, Controller, Routes & SocketEmitter"] --> G2["GIAI ĐOẠN 2 (BACK_END)<br/>Gắn Trigger vào Checkout, Order & Payment Services"]
    G2 --> G3["GIAI ĐOẠN 3 (ADMIN)<br/>Global Header/Toast/Socket, Bell UI, Fix OrderDetail & Sync"]
    G2 --> G4["GIAI ĐOẠN 4 (FRONT_END)<br/>Notification Service, Bell UI, Global Socket & Order Auto-Reload"]
    G3 --> G5["GIAI ĐOẠN 5 (FULLSTACK E2E)<br/>Playwright Multi-client Test & Báo cáo Nghiệm thu"]
    G4 --> G5
```

### Giai đoạn 1 (`BACK_END`): Notification Engine, REST API & Socket Emitter
- **Mục tiêu:** Xây dựng tầng Notification lõi độc lập, đầy đủ API CRUD và hàm phát sự kiện Socket.IO an toàn.
- **Danh sách file thao tác:**
  - `[NEW]` `BACK_END/src/services/notification.service.ts`
  - `[NEW]` `BACK_END/src/validators/notification.validator.ts`
  - `[NEW]` `BACK_END/src/controllers/notification.controller.ts`
  - `[NEW]` `BACK_END/src/routes/notification.routes.ts`
  - `[NEW]` `BACK_END/src/routes/admin/admin.notification.routes.ts`
  - `[MODIFY]` `BACK_END/src/socket/socketEmitter.ts` (thêm `emitNotificationToUser`, `emitOrderCreatedToAdmins`, `emitOrderStatusUpdated`)
  - `[MODIFY]` `BACK_END/app.ts` (mount `/api/notifications` và `/api/admin/notifications`)
  - `[NEW]` `BACK_END/scripts/test-notification-api.ts` (kiểm thử API, phân quyền sở hữu user, `unreadCount`, `clearRead`)
- **Rủi ro & Lưu ý:** Express 5 match route tuần tự nên `DELETE /clear-read` bắt buộc khai báo trước `DELETE /:id`; đồng thời luôn kiểm tra `userId` sở hữu khi đọc/xóa để tránh IDOR.

### Giai đoạn 2 (`BACK_END`): Gắn Trigger Notification & Socket vào Checkout, Order & Payment
- **Mục tiêu:** Mọi thao tác tạo đơn, đổi trạng thái, hủy đơn, xác nhận nhận hàng và thanh toán/hoàn tiền tự động lưu DB + đẩy Socket.IO.
- **Danh sách file thao tác:**
  - `[MODIFY]` `BACK_END/src/controllers/order.controller.ts` (truyền `req.user!.userId` vào `updateOrderStatusAdmin`)
  - `[MODIFY]` `BACK_END/src/controllers/payment.controller.ts` (truyền `req.user!.userId` vào `refundPaymentAdmin`)
  - `[MODIFY]` `BACK_END/src/services/checkout.service.ts` (trigger cuối `placeOrder` + kiểm tra tồn kho `<= 5`)
  - `[MODIFY]` `BACK_END/src/services/order.service.ts` (trigger tại `updateOrderStatusAdmin`, `cancelMyOrder`, `confirmDeliveryByCustomer`)
  - `[MODIFY]` `BACK_END/src/services/payment.service.ts` (trigger tại `applyGatewayResult` khi `!alreadyProcessed`, và `refundPaymentAdmin`)
  - `[MODIFY]` `BACK_END/package.json` (thêm script `test:notification`, `test:order-notification`)
  - `[NEW]` `BACK_END/scripts/test-order-notification-socket.ts` (kiểm thử tích hợp REST + Socket giữa Customer và Admin)
- **Rủi ro & Lưu ý:** Luôn bọc phần gọi Notification trong `try/catch` log `console.warn` để lỗi phụ không bao giờ làm hỏng giao dịch đơn hàng/thanh toán chính; chỉ bắn thông báo khi `order.userId` tồn tại.

### Giai đoạn 3 (`ADMIN`): Chuẩn hóa Global Header/Toast/Socket, Chuông Thông báo & Đồng bộ Đơn hàng
- **Mục tiêu:** Admin nhận thông báo tức thời trên **mọi trang quản trị** (không chỉ ở Dashboard hay Conversations), xem được danh sách thật trên `/notifications`, và trang Đơn hàng tự cập nhật mượt mà.
- **Danh sách file thao tác:**
  - `[MODIFY]` `ADMIN/src/main.tsx` (bọc `<ToastProvider>`)
  - `[MODIFY]` `ADMIN/src/layouts/AdminLayout.tsx` & `ADMIN/src/layouts/Header.tsx` (đưa `<Header />` lên layout chung với tiêu đề động theo route; biến nút Chuông thành `NotificationBell` có badge + dropdown)
  - `[MODIFY]` `ADMIN/src/pages/dashboard/DashboardPage.tsx` (gỡ `<Header />` khỏi trang con để tránh lặp 2 Header)
  - `[MODIFY]` `ADMIN/src/contexts/AuthContext.tsx` (gọi `disconnectSocket()` khi `logout`)
  - `[MODIFY]` `ADMIN/src/types/notification.types.ts` (chuẩn hóa sang `camelCase` + `id: string` khớp `NotificationDTO`)
  - `[MODIFY]` `ADMIN/src/services/notifications/notifications.service.ts` (đầy đủ `getNotifications`, `getUnreadCount`, `markAsRead`, `markAllAsRead`, `deleteNotification`, `clearRead`)
  - `[NEW]` `ADMIN/src/contexts/AdminNotificationContext.tsx` (kết nối Socket toàn cục khi đăng nhập, lắng nghe `notification:new`, phát `playNotificationChime()`, bật Toast qua `useToast()`)
  - `[MODIFY]` `ADMIN/src/pages/notifications/NotificationsPage.tsx` & `NotificationList.tsx` (thay `notificationsMock` bằng API thật + đồng bộ real-time)
  - `[MODIFY]` `ADMIN/src/pages/orders/OrderDetailPage.tsx` & `OrdersPage.tsx` (sửa bug lấy `response.data` khi đổi trạng thái + lắng nghe `order:created` & `order:status_updated` để tự reload)
  - `[MODIFY]` `ADMIN/src/routes/index.tsx` (xóa route `orders` khai báo trùng lặp)

### Giai đoạn 4 (`FRONT_END`): Chuông Thông báo Client, Global Socket & Tự động cập nhật Đơn hàng
- **Mục tiêu:** Khách hàng nhận Toast + Badge chuông ngay khi Admin cập nhật đơn hàng, bấm thông báo mở đúng chi tiết đơn, và màn hình `/orders`, `/orders/:id` tự cập nhật không cần F5.
- **Danh sách file thao tác:**
  - `[MODIFY]` `FRONT_END/src/types/api.ts` (thêm `CustomerNotification`, `NotificationListResult`)
  - `[NEW]` `FRONT_END/src/services/notification.service.ts`
  - `[NEW]` `FRONT_END/src/contexts/CustomerNotificationContext.tsx` (quản lý socket toàn cục khi `user` đăng nhập, lắng nghe `notification:new`, gọi `showToast(notif.title, "success" | "warning")`)
  - `[MODIFY]` `FRONT_END/src/contexts/AuthProvider.tsx` (gọi `disconnectSocket()` khi `logout`)
  - `[MODIFY]` `FRONT_END/src/components/layout/StoreLayout.tsx` (bọc `CustomerNotificationProvider`)
  - `[MODIFY]` `FRONT_END/src/components/layout/Header.tsx` & `Header.module.css` (thêm `NotificationBell` + Popover danh sách thông báo gần nhất khi đã đăng nhập)
  - `[MODIFY]` `FRONT_END/src/pages/orders/OrdersPage.tsx` & `OrderDetailPage.tsx` (lắng nghe `order:status_updated` để tự `reload()`)
- **Lưu ý kỹ thuật:** `showToast` trong [FRONT_END/src/components/common/Toast/showToast.tsx](../FRONT_END/src/components/common/Toast/showToast.tsx) chỉ nhận variant `"success" | "warning" | "error"` (không có `"info"`), nên dùng `"warning"` cho hủy/thất bại và `"success"` cho các thông báo đơn hàng/thanh toán thành công.

### Giai đoạn 5 (Fullstack Testing & Nghiệm thu): Kiểm thử E2E Playwright & Xuất Báo cáo
- **Mục tiêu:** Kiểm chứng toàn bộ luồng tương tác 2 chiều trên trình duyệt thực giữa 2 phiên song song (Client + Admin), đo độ trễ real-time và xuất báo cáo nghiệm thu.
- **Danh sách file thao tác:**
  - `[NEW]` `e2e/run-order-notification-tests.ts` (mở 2 BrowserContext song song với tài khoản khách hàng & admin thực)
  - `[NEW]` `docs/BAO_CAO_NGHIEM_THU_NOTIFICATION_DON_HANG.md` (tổng hợp kết quả PASS/FAIL, latency `< 300ms`, ảnh minh chứng)

---

## 5. CHIẾN LƯỢC KIỂM THỬ & KỊCH BẢN NGHIỆM THU

### 5.1. Kiểm thử tự động từng tầng
1. **Tầng Backend Unit/API (`BACK_END`):**
   - `npm run test:notification` — xác minh CRUD, lọc `isRead`/`type`, phân trang, `unreadCount`, chặn IDOR (user A không đọc/xóa được thông báo của user B).
   - `npm run test:order-notification` — kết nối Socket Customer + Admin, gọi REST `placeOrder` → `updateOrderStatusAdmin` → `cancelMyOrder` / `confirmDeliveryByCustomer`, xác minh bản ghi MongoDB và payload Socket nhận được `< 300ms`.
   - Regression test: `npm run test:checkout && npm run test:order && npm run test:payment` đảm bảo 100% test cũ vẫn PASS.
2. **Tầng Build & Typecheck (cả 3 phân hệ):**
   - `npm run build:all` ở thư mục gốc (build lần lượt `BACK_END`, `FRONT_END`, `ADMIN`) phải không có lỗi TypeScript.
3. **Tầng E2E Browser Multi-Client (Playwright):**

| Mã TC | Kịch bản kiểm thử | Điều kiện & Hành động | Kết quả kỳ vọng (Không F5) |
| :---: | :--- | :--- | :--- |
| **TC-ORD-01** | Khách đặt đơn mới (`COD`) | Khách đặt hàng tại `/checkout` trong khi Admin đang mở `/orders`. | Trong `< 300ms`, Admin hiện Toast đơn mới, chuông Header tăng `+1`, bảng `/orders` tự hiện đơn mới ở dòng đầu. |
| **TC-ORD-02** | Admin cập nhật tiến trình đơn (`pending` → `confirmed` → `processing` → `shipping` → `delivered`) | Admin chuyển trạng thái tại `/orders/:id` trong khi Khách đang mở `/orders/:id`. | UI Admin cập nhật ngay Timeline mới; phía Khách nhận Toast + Badge chuông `+1`, stepper tự nhảy, nút **"Hủy đơn"** ẩn khi vào `processing`, nút **"Đã nhận hàng"** tự hiện khi vào `delivered`. |
| **TC-ORD-03** | Khách bấm **"Đã nhận hàng"** | Khách bấm nút xác nhận nhận hàng tại `/orders/:id`. | Đơn sang `completed`; Admin nhận Toast + thông báo, `OrderDetailPage` Admin tự cập nhật sang `Hoàn thành` và `Đã thanh toán` (COD). |
| **TC-ORD-04** | Khách tự **"Hủy đơn"** | Khách tạo đơn `COD` thứ 2 rồi bấm "Hủy đơn". | Admin nhận thông báo khách đã hủy đơn + badge tăng; trang Admin đơn chuyển sang `Đã hủy`. |
| **TC-ORD-05** | Điều hướng Deep-link & Đánh dấu đã đọc | Khách bấm vào thông báo trong Chuông Header trên trang Chủ `/`. | Gọi `PATCH /api/notifications/:id/read`, giảm badge `-1`, điều hướng tới `/orders/:id`; F5 lại trạng thái đã đọc vẫn giữ nguyên. |

---

## 6. BẢNG TỔNG HỢP TIẾN ĐỘ & TIÊU CHUẨN GO-LIVE

| Giai đoạn | Trọng tâm | Thời gian dự kiến | Bộ Prompt tương ứng |
| :---: | :--- | :---: | :--- |
| **Giai đoạn 1** | Notification Engine, REST API & SocketEmitter (`BACK_END`) | 1.5 giờ | Prompt Giai đoạn 1 |
| **Giai đoạn 2** | Gắn Trigger vào Checkout, Order & Payment (`BACK_END`) | 1.5 giờ | Prompt Giai đoạn 2 |
| **Giai đoạn 3** | Global Header/Toast/Socket, Bell UI & Sync Đơn (`ADMIN`) | 2.5 giờ | Prompt Giai đoạn 3 |
| **Giai đoạn 4** | Bell UI, Global Socket & Auto-reload Đơn (`FRONT_END`) | 2.0 giờ | Prompt Giai đoạn 4 |
| **Giai đoạn 5** | Playwright E2E Multi-client & Báo cáo nghiệm thu | 1.5 giờ | Prompt Giai đoạn 5 |
| **Tổng cộng** | **Hoàn thiện luồng Notification Đơn hàng Client ⇄ Admin** | **~ 9.0 giờ** | **5 phiên làm việc** |

### Checklist nghiệm thu cuối cùng (Definition of Done)
- [ ] `npm run build:all` (Backend, Frontend, Admin) thành công không lỗi TypeScript.
- [ ] Bộ regression test `test:checkout`, `test:order`, `test:payment` và test mới `test:notification`, `test:order-notification` PASS 100%.
- [ ] Cả `ADMIN` và `FRONT_END` đều hiển thị Chuông thông báo trên mọi trang sau khi đăng nhập, tự ngắt socket khi đăng xuất.
- [ ] Mọi trạng thái đơn hàng chuyển đổi từ cả 2 phía đều lưu DB `notifications` và đồng bộ real-time `< 300ms` không cần F5.
- [ ] 5/5 kịch bản E2E Playwright PASS kèm ảnh chụp màn hình và báo cáo nghiệm thu.
