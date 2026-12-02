# BỘ PROMPT THỰC THI 5 GIAI ĐOẠN: HỆ THỐNG NOTIFICATION ĐƠN HÀNG (CLIENT ⇄ ADMIN)
### Dự án: Website Thương Mại Điện Tử Bán Hàng Gia Dụng

---

> [!IMPORTANT]
> **KHUYẾN NGHỊ VẬN HÀNH THEO TỪNG PHIÊN LÀM VIỆC:**
> **KHÔNG NÊN** gộp toàn bộ 5 giai đoạn vào 1 phiên làm việc duy nhất.
>
> **Lý do kỹ thuật:**
> 1. **Trải rộng trên 4 vùng mã nguồn (`BACK_END`, `ADMIN`, `FRONT_END`, `e2e`):** Mỗi phân hệ có cấu trúc styling, Toast, Context và Router riêng biệt.
> 2. **Kiểm soát hồi quy (Regression Control):** Tầng `BACK_END` cần được khóa hợp đồng DTO, API và Socket payload + chạy pass bộ test đơn hàng cũ (`test:checkout`, `test:order`, `test:payment`) trước khi `ADMIN` và `FRONT_END` đấu nối vào.
> 3. **Giữ sạch ngữ cảnh (Clean Context):** Mỗi Prompt dưới đây là một gói yêu cầu **độc lập, khép kín (Self-contained)**, đã đính kèm sẵn bối cảnh codebase thực tế để AI thực thi chính xác và kiểm chứng xong xuôi trong 1 phiên.

---

## HƯỚNG DẪN SỬ DỤNG
1. Đối chiếu tiến độ theo tài liệu kế hoạch [KE_HOACH_TRIEN_KHAI_NOTIFICATION_DON_HANG.md](./KE_HOACH_TRIEN_KHAI_NOTIFICATION_DON_HANG.md).
2. Mở một phiên làm việc mới cho mỗi giai đoạn.
3. Copy toàn bộ nội dung bên trong khung Prompt của giai đoạn tương ứng (từ `<USER_REQUEST>` đến `</USER_REQUEST>`) và gửi cho AI.
4. Chỉ chuyển sang giai đoạn tiếp theo sau khi giai đoạn trước đạt 100% **Tiêu chuẩn hoàn thành (Definition of Done)**.

```mermaid
flowchart LR
    P1["PHIÊN 1 (Giai đoạn 1)<br/>BACK_END Core Notification<br/>API + SocketEmitter"] --> P2["PHIÊN 2 (Giai đoạn 2)<br/>BACK_END Triggers<br/>Checkout + Order + Payment"]
    P2 --> P3["PHIÊN 3 (Giai đoạn 3)<br/>ADMIN Global Bell/Toast<br/>+ Order Sync"]
    P2 --> P4["PHIÊN 4 (Giai đoạn 4)<br/>FRONT_END Bell/Toast<br/>+ Order Sync"]
    P3 --> P5["PHIÊN 5 (Giai đoạn 5)<br/>E2E Multi-client Playwright<br/>+ Báo cáo Nghiệm thu"]
    P4 --> P5
```

---

## PROMPT GIAI ĐOẠN 1: XÂY DỰNG NOTIFICATION ENGINE, REST API & SOCKET EMITTER (`BACK_END`)

````markdown
<USER_REQUEST>
Thực hiện **GIAI ĐOẠN 1** trong kế hoạch [docs/KE_HOACH_TRIEN_KHAI_NOTIFICATION_DON_HANG.md](docs/KE_HOACH_TRIEN_KHAI_NOTIFICATION_DON_HANG.md): Xây dựng Notification Engine, REST API và mở rộng Socket Emitter tại `BACK_END`.

### 1. BỐI CẢNH CODEBASE THỰC TẾ
- Model đã có sẵn: `BACK_END/src/models/Notification.model.ts` (trường `userId`, `senderId`, `type`, `title`, `content`, `referenceType`, `referenceId`, `actionUrl`, `isRead`, `readAt`, dùng plugin `toJSON` trả về `id` và `camelCase`).
- Socket.IO Server đã chạy tại `BACK_END/src/socket/index.ts`:
  - Mỗi user kết nối đã tự join room `user:${user.userId}`.
  - Admin đã tự join room `admin_channel` (lưu ý: tên room chính xác là `admin_channel`, không phải `admins`).
- `BACK_END/src/socket/socketEmitter.ts` đang dùng `getSafeIO()` để tránh circular dependency nhưng hiện chỉ mới có các hàm emitter cho Chat.

### 2. YÊU CẦU KỸ THUẬT CHI TIẾT
1. **Mở rộng `BACK_END/src/socket/socketEmitter.ts`:**
   - Giữ nguyên toàn bộ các hàm Chat hiện có (`emitNewMessage`, `emitConversationUpdated`, `emitKpiUpdated`, `emitConversationStatusChanged`, `emitUserTyping`).
   - Bổ sung 3 hàm mới dùng `getSafeIO()` (fail-safe trả về `false` nếu socket chưa init):
     - `emitNotificationToUser(userId: string, notification: any): boolean` -> emit event `"notification:new"` tới room `user:${userId}`.
     - `emitOrderCreatedToAdmins(orderSummary: any): boolean` -> emit event `"order:created"` tới room `"admin_channel"`.
     - `emitOrderStatusUpdated(userId: string | null | undefined, payload: { orderId: string; orderNumber: string; status: string; previousStatus?: string; paymentStatus: string; updatedAt: string; actorRole: "admin" | "customer" | "system" }): boolean` -> luôn emit `"order:status_updated"` tới `"admin_channel"`, và nếu có `userId` thì emit thêm tới `user:${userId}`.

2. **Tạo `BACK_END/src/services/notification.service.ts`:**
   - Chuẩn hóa hàm `formatNotificationDTO(doc)` trả về `camelCase`: `{ id, userId, senderId, senderName, type, title, content, referenceType, referenceId, actionUrl, isRead, readAt, createdAt, updatedAt }` (`senderName` lấy từ `senderId.name` khi populate, hoặc `"Hệ thống"` khi `senderId === null`).
   - `notifyUser(input: { userId: string; senderId?: string | null; type: NotificationType; title: string; content?: string | null; referenceType?: NotificationReferenceType | null; referenceId?: string | null; actionUrl?: string | null })`:
     - Lưu `Notification.create(...)` vào MongoDB trước (DB-First), populate `senderId` (`name`), format thành DTO rồi gọi `emitNotificationToUser(userId, dto)`.
   - `notifyAdmins(input: Omit<NotifyUserInput, "userId">)`:
     - Tìm tất cả admin đang hoạt động: `User.find({ role: "admin", status: "active" }).select("_id").lean()`.
     - Nếu có ít nhất 1 admin: dùng `Notification.insertMany(...)` tạo 1 bản ghi riêng cho mỗi admin; tra tên `senderName` (nếu có `senderId`), sau đó lặp qua từng bản ghi vừa tạo để gọi `emitNotificationToUser(doc.userId.toString(), dto)` (đảm bảo mỗi Admin nhận đúng `id` bản ghi của riêng mình để thao tác đọc/xóa độc lập).
   - Các hàm REST nghiệp vụ (luôn kiểm tra `userId` sở hữu):
     - `getUserNotifications(userId, query: { page?: number; limit?: number; isRead?: boolean; type?: string; search?: string })` -> trả `{ notifications, pagination, unreadCount }`.
     - `getUnreadCount(userId)` -> trả `number`.
     - `markNotificationAsRead(userId, notificationId)` -> cập nhật `isRead: true`, `readAt: prev.readAt ?? new Date()`, trả `{ notification, unreadCount }` (ném `AppError(404, ...)` nếu không tìm thấy hoặc không thuộc `userId`).
     - `markAllNotificationsAsRead(userId)` -> `updateMany({ userId, isRead: false }, { isRead: true, readAt: new Date() })`, trả `{ modifiedCount, unreadCount: 0 }`.
     - `clearReadNotifications(userId)` -> `deleteMany({ userId, isRead: true })`, trả `{ deletedCount, unreadCount }`.
     - `deleteNotification(userId, notificationId)` -> `findOneAndDelete({ _id, userId })`, ném `404` nếu không tồn tại, trả `{ id, unreadCount }`.

3. **Tạo Validator, Controller & Routes:**
   - `BACK_END/src/validators/notification.validator.ts`: validate `notificationIdParamValidator` (`isMongoId`), `notificationQueryValidator` (`page`, `limit`, `isRead`, `type`, `search`).
   - `BACK_END/src/controllers/notification.controller.ts`: xử lý `getMyNotifications`, `getUnreadCount`, `markAsRead`, `markAllAsRead`, `clearRead`, `deleteNotification`.
   - `BACK_END/src/routes/notification.routes.ts`: gắn `authMiddleware`, khai báo:
     - `GET /`
     - `GET /unread-count`
     - `PATCH /read-all` *(đặt trước `/:id/read`)*
     - `PATCH /:id/read`
     - `DELETE /clear-read` *(đặt trước `/:id`)*
     - `DELETE /:id`
   - `BACK_END/src/routes/admin/admin.notification.routes.ts`: gắn `authMiddleware`, `roleMiddleware("admin")` và dùng lại các handler trên.
   - Mount trong `BACK_END/app.ts`:
     - `app.use("/api/notifications", notificationRoutes);`
     - `app.use("/api/admin/notifications", adminNotificationRoutes);`

4. **Viết script kiểm thử tự động `BACK_END/scripts/test-notification-api.ts` & thêm `"test:notification": "tsx scripts/test-notification-api.ts"` vào `BACK_END/package.json`:**
   - Kiểm thử các case: chưa đăng nhập bị 401; Customer lấy danh sách & `unreadCount`; `PATCH /:id/read` giảm `unreadCount`; IDOR (Customer B đọc/xóa thông báo của Customer A bị 404); `PATCH /read-all`; `DELETE /clear-read`; Admin gọi `/api/admin/notifications` thành công và Customer gọi `/api/admin/notifications` bị 403. Tự dọn dẹp dữ liệu test sau khi chạy.

### 3. TIÊU CHUẨN HOÀN THÀNH (DEFINITION OF DONE)
- `npm run build --prefix BACK_END` thành công không lỗi TypeScript.
- Chạy `npm run test:notification --prefix BACK_END` đạt PASS 100%.
- Không làm ảnh hưởng các route và test hiện có (`test:socket-auth`, `test:order`).
</USER_REQUEST>
````

---

## PROMPT GIAI ĐOẠN 2: GẮN TRIGGER NOTIFICATION & SOCKET VÀO CHECKOUT, ORDER & PAYMENT (`BACK_END`)

````markdown
<USER_REQUEST>
Thực hiện **GIAI ĐOẠN 2** trong kế hoạch [docs/KE_HOACH_TRIEN_KHAI_NOTIFICATION_DON_HANG.md](docs/KE_HOACH_TRIEN_KHAI_NOTIFICATION_DON_HANG.md): Tích hợp cơ chế tự động sinh `Notification` và phát Socket.IO vào toàn bộ vòng đời Đơn hàng & Thanh toán tại `BACK_END`.

### 1. NGUYÊN TẮC BẮT BUỘC
- **DB-First & Non-blocking:** Luôn thực hiện xong việc lưu `Order` / `OrderItem` / `Payment` / trừ kho vào MongoDB trước. Phần gọi `notifyUser`, `notifyAdmins` và `emitOrder*` phải nằm trong helper/khối `try { ... } catch (err) { console.warn(...); }` để lỗi phụ tuyệt đối không làm hỏng giao dịch đặt hàng, đổi trạng thái hay callback thanh toán.
- Không bắn thông báo khi `order.userId` bị `null`/`undefined`.
- Nếu `order.service.ts` hay `checkout.service.ts` có format tiền tệ trong nội dung thông báo, dùng `new Intl.NumberFormat("vi-VN").format(amount) + "đ"`.

### 2. YÊU CẦU KỸ THUẬT CHI TIẾT
1. **Truyền `adminId` từ Controller xuống Service:**
   - Trong `BACK_END/src/controllers/order.controller.ts` (`updateOrderStatusAdmin`): truyền `req.user?.userId ?? null` làm tham số thứ 3 cho `orderService.updateOrderStatusAdmin(String(req.params.id), req.body.status as OrderStatus, req.user?.userId)`.
   - Trong `BACK_END/src/controllers/payment.controller.ts` (`refundPaymentAdmin`): truyền `req.user?.userId ?? null` cho `paymentService.refundPaymentAdmin(...)`.

2. **Tích hợp vào `BACK_END/src/services/checkout.service.ts` (`placeOrder`):**
   - Đặt ở cuối hàm `placeOrder` (sau khi trừ kho, cập nhật coupon và xóa giỏ hàng thành công):
     - Gọi `notifyAdmins` với `type: "order"`, `senderId: userId`, `title: "Đơn hàng mới #" + createdOrder.orderNumber`, `content` gồm tên khách, tổng tiền và phương thức thanh toán, `referenceType: "order"`, `referenceId: createdOrder._id.toString()`, `actionUrl: "/orders/" + createdOrder._id.toString()`.
     - Gọi `notifyUser` cho `userId` với `type: "order"`, `senderId: null`, `title: "Đặt hàng thành công #" + createdOrder.orderNumber`, `content: "Đơn hàng của bạn đã được ghi nhận và đang chờ cửa hàng xác nhận."`, `referenceType: "order"`, `referenceId: createdOrder._id.toString()`, `actionUrl: "/orders/" + createdOrder._id.toString()`.
     - Gọi `emitOrderCreatedToAdmins({ orderId: createdOrder._id.toString(), orderNumber: createdOrder.orderNumber, status: createdOrder.status, paymentStatus: createdOrder.paymentStatus, paymentMethod: createdOrder.paymentMethod, totalAmount: createdOrder.totalAmount, customerName: createdOrder.customerName, createdAt: createdOrder.createdAt.toISOString() })`.
     - Kiểm tra tồn kho thấp: sau khi trừ kho từng `variantId` (hoặc truy vấn các `variantId` đã đặt), nếu `stockQuantity <= 5` thì gọi `notifyAdmins` với `type: "stock"`, `referenceType: "product"`, `referenceId: item.productId`, `actionUrl: "/product-variants"`, báo sản phẩm/SKU sắp hết hàng.

3. **Tích hợp vào `BACK_END/src/services/order.service.ts`:**
   - Lưu `previousStatus = order.status` trước khi đổi.
   - Trong `updateOrderStatusAdmin(orderId, nextStatus, adminId?: string | null)`:
     - Dùng bảng mapping nội dung thông báo theo `nextStatus` (`confirmed`, `processing`, `shipping`, `delivered`, `completed`, `cancelled`, `returned`) gửi tới `order.userId` (qua `notifyUser`, `senderId: adminId ?? null`, `type: "order"`, `referenceType: "order"`, `referenceId: order._id.toString()`, `actionUrl: "/orders/" + order._id.toString()`).
     - Lưu ý: nếu `nextStatus === "cancelled"` hoặc `"returned"` và trước đó `order.paymentStatus === "paid"` (vừa chuyển sang `"refunded"`), bắn thêm 1 `notifyUser` với `type: "payment"`, `title: "Đã hoàn tiền đơn #" + order.orderNumber`, `referenceType: "order"`, `actionUrl: "/orders/" + order._id.toString()`.
     - Gọi `emitOrderStatusUpdated(order.userId?.toString(), { orderId: order._id.toString(), orderNumber: order.orderNumber, status: order.status, previousStatus, paymentStatus: order.paymentStatus, updatedAt: order.updatedAt.toISOString(), actorRole: "admin" })`.
   - Trong `cancelMyOrder(userId, orderId)`:
     - Sau khi `await rollbackCouponUsage(order)`, gọi `notifyAdmins` (`senderId: userId`, `type: "order"`, `title: "Khách đã hủy đơn #" + order.orderNumber`, `actionUrl: "/orders/" + order._id.toString()`) và gọi `emitOrderStatusUpdated(userId, { ..., actorRole: "customer" })`.
   - Trong `confirmDeliveryByCustomer(userId, orderId)`:
     - Sau khi `await order.save()`, gọi `notifyAdmins` (`senderId: userId`, `type: "order"`, `title: "Đơn #" + order.orderNumber + " đã hoàn tất"`, `actionUrl: "/orders/" + order._id.toString()`) và gọi `emitOrderStatusUpdated(userId, { ..., actorRole: "customer" })`.

4. **Tích hợp vào `BACK_END/src/services/payment.service.ts`:**
   - Trong `applyGatewayResult`: sau khi `await Promise.all([payment.save(), order.save()])` (chỉ khi `!alreadyProcessed`), bắn `notifyUser` (nếu `order.userId`) và `notifyAdmins` với `type: "payment"`, `referenceType: "order"`, `referenceId: order._id.toString()`, `actionUrl: "/orders/" + order._id.toString()`, kèm `emitOrderStatusUpdated(...)` với `actorRole: "system"`.
   - Trong `refundPaymentAdmin(paymentId, refundAmountInput?, reason?, adminId?: string | null)`: sau `markPaymentRefunded`, lấy `order`, nếu có `order.userId` thì gọi `notifyUser` (`senderId: adminId ?? null`, `type: "payment"`, `referenceType: "order"`, `referenceId: order._id.toString()`, `actionUrl: "/orders/" + order._id.toString()`) và `emitOrderStatusUpdated(...)`.

5. **Kiểm thử tích hợp:**
   - Tạo `BACK_END/scripts/test-order-notification-socket.ts` và thêm `"test:order-notification": "tsx scripts/test-order-notification-socket.ts"` vào `BACK_END/package.json`:
     - Kết nối Socket Customer + Socket Admin.
     - Test: Customer `placeOrder` -> Admin nhận `notification:new` + `order:created` (< 300ms) và Customer nhận `notification:new` xác nhận đặt hàng.
     - Test: Admin gọi `PUT /api/admin/orders/:id/status` -> Customer nhận `notification:new` + `order:status_updated` (< 300ms).
     - Test: Customer `cancelMyOrder` -> Admin nhận `notification:new` + `order:status_updated`.
     - Test: Admin `delivered` rồi Customer `confirmDeliveryByCustomer` -> Admin nhận `notification:new` + `order:status_updated`.

### 3. TIÊU CHUẨN HOÀN THÀNH (DEFINITION OF DONE)
- `npm run build --prefix BACK_END` không lỗi.
- `npm run test:order-notification --prefix BACK_END` đạt PASS 100%.
- Toàn bộ bộ test regression hiện có (`npm run test:checkout --prefix BACK_END && npm run test:order --prefix BACK_END && npm run test:payment --prefix BACK_END`) đạt PASS 100%.
</USER_REQUEST>
````

---

## PROMPT GIAI ĐOẠN 3: CHUẨN HÓA GLOBAL HEADER/TOAST/SOCKET, CHUÔNG THÔNG BÁO & ĐỒNG BỘ ĐƠN HÀNG (`ADMIN`)

````markdown
<USER_REQUEST>
Thực hiện **GIAI ĐOẠN 3** trong kế hoạch [docs/KE_HOACH_TRIEN_KHAI_NOTIFICATION_DON_HANG.md](docs/KE_HOACH_TRIEN_KHAI_NOTIFICATION_DON_HANG.md): Hoàn thiện hệ thống Notification Real-time, Chuông Header, Toast toàn cục và đồng bộ trang Đơn hàng tại `ADMIN`.

### 1. BỐI CẢNH & LỖI HIỆN TẠI CẦN SỬA TRONG `ADMIN`
- `ADMIN/src/main.tsx` chưa bọc `<ToastProvider>` (dù `ADMIN/src/components/ui/feedback/ToastProvider.tsx` đã có `useToast()`).
- `ADMIN/src/layouts/AdminLayout.tsx` hiện không render `Header.tsx`; `Header.tsx` chỉ được render trong `DashboardPage.tsx`, khiến Admin không thấy nút Chuông ở `/orders`, `/orders/:id`, `/payments`...
- `ADMIN/src/types/notification.types.ts` đang dùng `snake_case` + `id: number` lệch hoàn toàn với Backend (`camelCase` + `id: string`), và `NotificationsPage.tsx` vẫn dùng `notificationsMock`.
- `ADMIN/src/pages/orders/OrderDetailPage.tsx` (dòng 300-303) sau khi `updateOrderStatus` thành công chỉ sửa `{ status, updatedAt }` thay vì cập nhật từ `response.data`, làm Timeline và `paymentStatus` không cập nhật ngay.
- `ADMIN/src/routes/index.tsx` đang khai báo trùng `path: 'orders'` 2 lần (dòng 194 và 202).
- `ADMIN/src/contexts/AuthContext.tsx` chưa gọi `disconnectSocket()` khi `logout`.

### 2. YÊU CẦU KỸ THUẬT CHI TIẾT
1. **Chuẩn hóa Types & Service Notification:**
   - Cập nhật `ADMIN/src/types/notification.types.ts` sang chuẩn `camelCase` khớp Backend:
     - `AdminNotification`: `{ id: string; userId: string; senderId: string | null; senderName?: string | null; type: NotificationType; title: string; content: string | null; referenceType: string | null; referenceId: string | null; actionUrl: string | null; isRead: boolean; readAt: string | null; createdAt: string; updatedAt: string }`.
   - Cập nhật `ADMIN/src/mocks/notifications.mock.ts` (nếu còn giữ làm fallback/storybook) cho khớp type mới hoặc bỏ sử dụng ở trang thật.
   - Cập nhật `ADMIN/src/services/notifications/notifications.service.ts`:
     - Hỗ trợ đầy đủ: `getNotifications(params)`, `getUnreadCount()`, `markAsRead(id: string)`, `markAllAsRead()`, `deleteNotification(id: string)`, `clearRead()` (gọi `/admin/notifications/...` thông qua `httpClient`).

2. **Bật Toast toàn cục & Ngắt Socket khi Logout:**
   - Trong `ADMIN/src/main.tsx`: bọc `<ToastProvider>` quanh `<RouterProvider router={router} />` bên trong `<AuthProvider>`.
   - Trong `ADMIN/src/contexts/AuthContext.tsx`: import `disconnectSocket` từ `../services/socket/socketClient` và gọi trong `logout()` / `clearLocalSession()`.

3. **Xây dựng `ADMIN/src/contexts/AdminNotificationContext.tsx`:**
   - Khi `isAuthenticated === true`:
     - Gọi `connectSocket()` từ `ADMIN/src/services/socket/socketClient.ts` (luôn kết nối trên toàn bộ Admin Portal, không chờ vào `/conversations`).
     - Gọi `notificationsService.getNotifications({ limit: 15 })` để nạp danh sách mới nhất và `unreadCount`.
     - Lắng nghe sự kiện Socket `"notification:new"`:
       - Chèn notification mới lên đầu danh sách (chống trùng theo `id`), tăng `unreadCount`.
       - Phát âm thanh chuông qua `playNotificationChime()` từ `ADMIN/src/utils/chatSound.ts`.
       - Gọi `toast.info(notif.title, notif.content ?? undefined)` (hoặc `warning` nếu là `stock` / hủy đơn) từ `useToast()`.
   - Cung cấp các hàm action: `markAsRead(id)`, `markAllAsRead()`, `deleteNotification(id)`, `clearRead()`, `refreshNotifications()`, cùng `notifications`, `unreadCount`, `isSocketConnected`.
   - Export hook `useAdminNotifications()`.

4. **Đưa `<Header />` lên `AdminLayout.tsx` & Nâng cấp Chuông Thông báo:**
   - Trong `ADMIN/src/layouts/AdminLayout.tsx`: bọc nội dung trong `<AdminNotificationProvider>` và render `<Header />` phía trên `<main id="main-content">`.
   - Tạo mapping `title` / `subtitle` động theo `useLocation().pathname` (VD: `/dashboard`, `/orders`, `/orders/:id`, `/notifications`, `/conversations`, `/products`...) để `Header` hiển thị đúng tiêu đề từng trang; xóa `<Header />` bên trong `ADMIN/src/pages/dashboard/DashboardPage.tsx` để không bị trùng.
   - Nâng cấp nút `<Bell />` trong `ADMIN/src/layouts/Header.tsx`:
     - Hiển thị badge số `unreadCount` (ẩn khi = 0, hiển thị `99+` nếu > 99).
     - Bấm vào Chuông mở Dropdown/Popover (đóng khi click ra ngoài, giống `menuRef` tài khoản): liệt kê ~8 thông báo gần nhất, nút "Đánh dấu tất cả đã đọc", link "Xem tất cả thông báo" tới `/notifications`.
     - Khi bấm 1 item thông báo: gọi `markAsRead(item.id)` (nếu `!item.isRead`), đóng dropdown và `navigate(item.actionUrl)` nếu có `actionUrl`.

5. **Kết nối API thật cho `/notifications` & Đồng bộ Real-time cho Đơn hàng:**
   - `ADMIN/src/pages/notifications/NotificationsPage.tsx` & `NotificationList.tsx`: chuyển từ `notificationsMock` sang dùng API thật qua `notificationsService` và đồng bộ state khi có `notification:new` (hỗ trợ lọc `isRead`, `type`, tìm kiếm, đánh dấu đã đọc, đánh dấu tất cả, xóa từng cái, xóa đã đọc).
   - `ADMIN/src/pages/orders/OrderDetailPage.tsx`:
     - Sửa `handleSaveStatus` cập nhật state `order` từ `response.data` (normalize `_id || id`) để Timeline và `paymentStatus` cập nhật tức thì.
     - Lắng nghe socket `"order:status_updated"`: nếu `payload.orderId === order._id`, tự gọi lại fetch chi tiết đơn hàng để đồng bộ khi khách tự hủy hoặc xác nhận nhận hàng.
   - `ADMIN/src/pages/orders/OrdersPage.tsx`:
     - Lắng nghe socket `"order:created"` và `"order:status_updated"` để tự động gọi lại `fetchOrders` làm mới bảng đơn hàng mà không cần F5.
   - `ADMIN/src/routes/index.tsx`: xóa route `path: 'orders'` bị khai báo trùng lặp ở dòng 202-204.

### 3. TIÊU CHUẨN HOÀN THÀNH (DEFINITION OF DONE)
- `npm run build --prefix ADMIN` thành công không lỗi TypeScript.
- Kiểm tra trên trình duyệt: mọi trang Admin đều có Header + Chuông hiển thị số chưa đọc thật; mở trang `/orders`, khi Client đặt đơn mới, Admin bật Toast + kêu chuông + tăng badge + bảng `/orders` tự hiện đơn mới.
</USER_REQUEST>
````

---

## PROMPT GIAI ĐOẠN 4: CHUÔNG THÔNG BÁO, GLOBAL SOCKET & TỰ ĐỘNG CẬP NHẬT ĐƠN HÀNG (`FRONT_END`)

````markdown
<USER_REQUEST>
Thực hiện **GIAI ĐOẠN 4** trong kế hoạch [docs/KE_HOACH_TRIEN_KHAI_NOTIFICATION_DON_HANG.md](docs/KE_HOACH_TRIEN_KHAI_NOTIFICATION_DON_HANG.md): Xây dựng Notification Client, Chuông thông báo trên Header và tự động đồng bộ trạng thái Đơn hàng trên `FRONT_END`.

### 1. BỐI CẢNH CODEBASE THỰC TẾ
- `FRONT_END/src/main.tsx` đã mount sẵn `<ToastProvider />` (dùng `react-hot-toast`).
- Hàm `showToast(message, variant)` trong `FRONT_END/src/components/common/Toast/showToast.tsx` chỉ chấp nhận `variant` là `"success" | "warning" | "error"` (**lưu ý: không có `"info"`**).
- `FRONT_END/src/services/socket/socketClient.ts` đã có sẵn `connectSocket()`, `disconnectSocket()`, `getSocket()` đính kèm JWT token từ `readToken()`, nhưng hiện chỉ được gọi trong `CustomerChatWidget.tsx`.
- `FRONT_END/src/contexts/AuthProvider.tsx` chưa gọi `disconnectSocket()` khi `logout()`.

### 2. YÊU CẦU KỸ THUẬT CHI TIẾT
1. **Types & Service (`FRONT_END`):**
   - Trong `FRONT_END/src/types/api.ts`: thêm type `NotificationType`, `CustomerNotification` (chuẩn `camelCase`: `id`, `userId`, `senderId`, `senderName`, `type`, `title`, `content`, `referenceType`, `referenceId`, `actionUrl`, `isRead`, `readAt`, `createdAt`, `updatedAt`).
   - Tạo `FRONT_END/src/services/notification.service.ts` (dùng `request` từ `./http.ts`):
     - `getNotifications(params?: { page?: number; limit?: number; isRead?: boolean; type?: string })`
     - `getUnreadCount()`
     - `markAsRead(id: string)`
     - `markAllAsRead()`
     - `deleteNotification(id: string)`
     - `clearRead()`

2. **Global Socket & Context (`CustomerNotificationContext`):**
   - Tạo `FRONT_END/src/contexts/CustomerNotificationContext.tsx`:
     - Theo dõi `user` từ `useAuth()`.
     - Khi `user` tồn tại và có `readToken()`: gọi `connectSocket()` và tải danh sách thông báo gần nhất + `unreadCount` từ API.
     - Khi `user === null` (chưa đăng nhập / vừa đăng xuất): reset state về rỗng.
     - Lắng nghe `"notification:new"` trên `getSocket()`:
       - Chèn vào đầu list (tránh trùng `id`), tăng `unreadCount`.
       - Hiển thị Toast qua `showToast(notif.title, variant)`: dùng `"warning"` nếu nội dung/trạng thái liên quan hủy/thất bại, ngược lại dùng `"success"`.
     - Cung cấp `notifications`, `unreadCount`, `loading`, `markAsRead`, `markAllAsRead`, `deleteNotification`, `refresh`.
   - Trong `FRONT_END/src/contexts/AuthProvider.tsx`: gọi `disconnectSocket()` khi `logout()`.
   - Trong `FRONT_END/src/components/layout/StoreLayout.tsx`: bọc `<CustomerNotificationProvider>` quanh layout (Header, Outlet, Footer, CartDrawer, CustomerChatWidget).

3. **Chuông Thông báo trên `FRONT_END/src/components/layout/Header.tsx` & `Header.module.css`:**
   - Trong `.tools` (chỉ hiển thị khi `user` đã đăng nhập): thêm nút Chuông thông báo (`NotificationBell`, `aria-label="Thông báo"`) với badge đếm `unreadCount` đặt cạnh Yêu thích / Giỏ hàng, đồng bộ thẩm mỹ tối giản vàng/trắng của Storefront.
   - Khi bấm Chuông: mở Dropdown/Popover gọn gàng (tự đóng khi click ra ngoài hoặc nhấn `Escape`), hiển thị:
     - Header dropdown: "Thông báo" + nút "Đọc tất cả" (khi `unreadCount > 0`).
     - Danh sách thông báo gần nhất (chấm nổi bật cho tin chưa đọc, tiêu đề, mô tả ngắn, thời gian tương đối/formatted).
     - Khi bấm vào 1 thông báo: gọi `markAsRead(item.id)` (nếu chưa đọc), đóng dropdown và `navigate(item.actionUrl)` (nhảy thẳng tới `/orders/:id`).

4. **Tự động cập nhật Real-time ở `OrdersPage.tsx` & `OrderDetailPage.tsx`:**
   - `FRONT_END/src/pages/orders/OrdersPage.tsx`: lấy `reload` từ `useRequest(...)` và đăng ký listener `order:status_updated` trên `getSocket()` để tự gọi `reload()` khi có đơn thay đổi trạng thái.
   - `FRONT_END/src/pages/orders/OrderDetailPage.tsx`: đăng ký listener `order:status_updated` trên `getSocket()`; nếu `payload.orderId === id`, tự gọi `reload()` để stepper, badge trạng thái, nút "Hủy đơn" và nút "Đã nhận hàng" tự động cập nhật ngay lập tức không cần F5.

### 3. TIÊU CHUẨN HOÀN THÀNH (DEFINITION OF DONE)
- `npm run build --prefix FRONT_END` thành công không lỗi TypeScript.
- Kiểm tra trên trình duyệt: Khách hàng đăng nhập thấy icon Chuông trên Header; khi Admin chuyển trạng thái đơn, màn hình Khách hàng tự bật Toast, tăng badge chuông, và `/orders/:id` tự cập nhật stepper + nút thao tác không cần reload.
</USER_REQUEST>
````

---

## PROMPT GIAI ĐOẠN 5: KIỂM THỬ END-TO-END MULTI-CLIENT (PLAYWRIGHT) & BÁO CÁO NGHIỆM THU

````markdown
<USER_REQUEST>
Thực hiện **GIAI ĐOẠN 5** trong kế hoạch [docs/KE_HOACH_TRIEN_KHAI_NOTIFICATION_DON_HANG.md](docs/KE_HOACH_TRIEN_KHAI_NOTIFICATION_DON_HANG.md): Kiểm thử tự động End-to-End (E2E) luồng Notification Đơn hàng 2 chiều trên trình duyệt thực bằng Playwright và xuất Báo cáo nghiệm thu.

### 1. PHẠM VI & NGUYÊN TẮC
- Tham khảo cách tổ chức test đa trình duyệt tại `e2e/run-all-realtime-tests.ts` (dùng Playwright từ `ADMIN/node_modules/playwright`, chuẩn bị dữ liệu sạch trên MongoDB `BAN_HANG_GIA_DUNG` với sản phẩm có sẵn tồn kho, tài khoản khách hàng và admin chuẩn).
- Chạy kiểm thử khi đủ 3 tiến trình đang hoạt động (`BACK_END` cổng 5000, `FRONT_END` cổng 3000, `ADMIN` cổng 5173).
- Mở song song 2 `BrowserContext` độc lập:
  - Context 1: Khách hàng đăng nhập tại `http://localhost:3000`.
  - Context 2: Quản trị viên đăng nhập tại `http://localhost:5173`.
- Chụp ảnh màn hình minh chứng lưu vào `e2e/screenshots/orders/` cho từng test case.

### 2. CÁC TEST CASES E2E BẮT BUỘC
1. **TC-ORD-01 — Khách đặt đơn mới ➔ Admin nhận thông báo tức thì:**
   - Chuẩn bị giỏ hàng + địa chỉ cho Khách; Admin đang đứng sẵn tại `http://localhost:5173/orders`.
   - Khách thực hiện đặt đơn `COD` trên UI `/checkout`.
   - Xác minh tại màn hình Admin (không F5, độ trễ `< 300ms` hoặc ngay khi event về): hiện Toast thông báo đơn mới, badge Chuông Header tăng `+1`, và bảng `/orders` tự hiển thị mã đơn vừa đặt. Chụp ảnh 2 bên.
2. **TC-ORD-02 — Admin đổi trạng thái đơn ➔ Khách nhận thông báo & UI đơn tự cập nhật:**
   - Khách đang mở sẵn `/orders/:id` (ban đầu thấy nút `Hủy đơn`).
   - Admin mở `/orders/:id` tương ứng và chuyển lần lượt: `pending -> confirmed -> processing -> shipping -> delivered`.
   - Xác minh tại màn hình Admin: Timeline (`OrderStatusTimeline`) tự hiển thị mốc thời gian mới ngay sau khi bấm Lưu (không cần F5).
   - Xác minh tại màn hình Khách (không F5): nhận Toast + badge Chuông tăng, stepper tiến trình tự nhảy, nút `Hủy đơn` biến mất khi sang `processing`, và nút `Đã nhận hàng` tự động xuất hiện khi sang `delivered`. Chụp ảnh minh chứng.
3. **TC-ORD-03 — Khách bấm "Đã nhận hàng" ➔ Admin nhận thông báo hoàn tất:**
   - Khách bấm `Đã nhận hàng` trên `/orders/:id`.
   - Xác minh tại Admin: nhận Toast/Notification mới, trạng thái đơn trên `/orders/:id` Admin tự chuyển sang `Hoàn thành` và thanh toán `COD` chuyển sang `Đã thanh toán`. Chụp ảnh minh chứng.
4. **TC-ORD-04 — Khách tự hủy đơn ➔ Admin nhận thông báo hủy:**
   - Khách đặt thêm đơn `COD` thứ 2 rồi bấm `Hủy đơn` khi đơn đang `pending`.
   - Xác minh Admin nhận Notification "Khách đã hủy đơn..." và trang Admin tự cập nhật sang `Đã hủy`. Chụp ảnh minh chứng.
5. **TC-ORD-05 — Deep-link Chuông & Persistence sau F5:**
   - Khách mở Chuông trên Header ở trang chủ `/`, bấm vào 1 thông báo chưa đọc -> xác minh điều hướng đúng sang `/orders/:id`, badge giảm `-1`, và sau khi `page.reload()` trạng thái `isRead` vẫn được giữ nguyên từ MongoDB.

### 3. ĐẦU RA BẮT BUỘC
1. Tạo script `e2e/run-order-notification-tests.ts` chạy pass 5/5 test cases, xuất file summary JSON tại `e2e/reports/order-notification-e2e.json`.
2. Chạy lại `npm run build:all` ở root và bộ test backend (`test:notification`, `test:order-notification`, `test:checkout`, `test:order`, `test:payment`).
3. Tạo báo cáo nghiệm thu tại `docs/BAO_CAO_NGHIEM_THU_NOTIFICATION_DON_HANG.md` (chỉ báo cáo kết quả đã trực tiếp chạy và quan sát được, kèm bảng kết quả PASS/FAIL, độ trễ đo được và đường dẫn ảnh minh chứng).
</USER_REQUEST>
````

---

## TỔNG KẾT LỘ TRÌNH 5 PHIÊN LÀM VIỆC

| Phiên | Prompt sử dụng | Phân hệ | Kết quả bàn giao |
| :---: | :---: | :---: | :--- |
| **Phiên 1** | **Prompt Giai đoạn 1** | `BACK_END` | `notification.service.ts`, REST `/api/notifications` & `/api/admin/notifications`, `socketEmitter.ts`, `test:notification` PASS |
| **Phiên 2** | **Prompt Giai đoạn 2** | `BACK_END` | Gắn trigger 2 chiều vào `checkout`, `order`, `payment`; `test:order-notification` & regression tests PASS |
| **Phiên 3** | **Prompt Giai đoạn 3** | `ADMIN` | Global `Header` + `ToastProvider` + `AdminNotificationContext`, Bell Dropdown, API `/notifications`, sửa bug `OrderDetailPage` & sync đơn |
| **Phiên 4** | **Prompt Giai đoạn 4** | `FRONT_END` | `notification.service.ts`, `CustomerNotificationContext`, `NotificationBell` Header, Toast & auto-reload `OrdersPage` / `OrderDetailPage` |
| **Phiên 5** | **Prompt Giai đoạn 5** | `e2e` & `docs` | `run-order-notification-tests.ts` PASS 5/5 + `BAO_CAO_NGHIEM_THU_NOTIFICATION_DON_HANG.md` |
