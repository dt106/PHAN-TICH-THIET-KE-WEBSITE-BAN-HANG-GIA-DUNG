# BÁO CÁO RÀ SOÁT TÍNH NĂNG HỆ THỐNG & PHÂN TÍCH LUỒNG THÔNG BÁO (NOTIFICATION FLOW)

> **Dự án:** Phân tích & Thiết kế Website Bán Hàng Gia Dụng  
> **Phạm vi rà soát:** Toàn bộ source code `BACK_END`, `ADMIN`, `FRONT_END`  
> **Ngày lập báo cáo:** 17/11/2026  

---

## MỤC LỤC

1. [Tóm tắt kết quả rà soát (Executive Summary)](#1-tóm-tắt-kết-quả-rà-soát-executive-summary)
2. [Rà soát chi tiết hiện trạng tính năng (Backend, Admin, Frontend)](#2-rà-soát-chi-tiết-hiện-trạng-tính-năng-backend-admin-frontend)
3. [Phân tích ý đồ thiết kế (Design Intent) của hệ thống](#3-phân-tích-ý-đồ-thiết-kế-design-intent-của-hệ-thống)
4. [Phân tích luồng Notification đẩy đến các tính năng (Trọng tâm: Đơn hàng)](#4-phân-tích-luồng-notification-đẩy-đến-các-tính-năng-trọng-tâm-đơn-hàng)
5. [Đặc tả kỹ thuật API & Socket cần bổ sung để hoàn thiện](#5-đặc-tả-kỹ-thuật-api--socket-cần-bổ-sung-để-hoàn-thiện)
6. [Lộ trình triển khai đề xuất](#6-lộ-trình-triển-khai-đề-xuất)

---

## 1. TÓM TẮT KẾT QUẢ RÀ SOÁT (EXECUTIVE SUMMARY)

Qua quá trình đối chiếu trực tiếp toàn bộ mã nguồn tại [BACK_END](../BACK_END), [ADMIN](../ADMIN) và [FRONT_END](../FRONT_END), hiện trạng hệ thống được tổng hợp như sau:

| Phân hệ | Mức độ hoàn thiện | Hiện trạng thực tế trong Code |
| :--- | :---: | :--- |
| **Core E-Commerce (`BACK_END`)** | 🟢 **90%** | Đã hoàn thiện 20/25 Models cùng hệ thống REST API cho Auth, Sản phẩm, Biến thể, Media, Danh mục, Thương hiệu, Giỏ hàng, Yêu thích, Mã giảm giá, Đặt hàng (Checkout), Đơn hàng (Order), Thanh toán (VNPay/MoMo/COD), Thống kê Dashboard, Duyệt đánh giá và Hội thoại CSKH. |
| **Frontend Khách hàng (`FRONT_END`)** | 🟡 **80%** | Đã kết nối API thật cho luồng mua sắm, giỏ hàng, thanh toán, quản lý đơn hàng (`/orders`, `/orders/:id`), hồ sơ cá nhân và AI Chatbot. **Chưa có** giao diện Chuông thông báo (Notification), chưa có Chat CSKH người thật, chưa có form gửi đánh giá sản phẩm. |
| **Frontend Quản trị (`ADMIN`)** | 🟡 **85%** | Hầu hết các trang CRUD (Sản phẩm, Đơn hàng, Thanh toán, Khuyến mãi, Đánh giá, Khách hàng, Dashboard) đã gọi API thật. Tuy nhiên, 3 trang **Thông báo (`/notifications`)**, **Thông báo gửi khách (`/announcements`)**, và **Hội thoại (`/conversations`)** vẫn đang chạy bằng **Mock Data trong RAM**. |
| **Hệ thống Notification & Real-time** | 🔴 **15%** | **Chỉ mới có Database Schema** ([Notification.model.ts](../BACK_END/src/models/Notification.model.ts), [Announcement.model.ts](../BACK_END/src/models/Announcement.model.ts)) và UI Mock ở Admin. **Chưa có Controller/Service/Route**, chưa gắn trigger tạo thông báo khi đơn hàng đổi trạng thái, và chưa cài đặt `socket.io` để đẩy thông báo thời gian thực. |

> [!IMPORTANT]
> **Phát hiện quan trọng về luồng Đơn hàng & Thông báo:**
> Khi Admin cập nhật trạng thái đơn hàng tại [OrderDetailPage.tsx](../ADMIN/src/pages/orders/OrderDetailPage.tsx) (`PUT /api/admin/orders/:id/status`), hàm [updateOrderStatusAdmin](../BACK_END/src/services/order.service.ts#L228-L301) trong Backend mới chỉ cập nhật bản ghi `Order` (và `Payment`/`ProductVariant` nếu có), **hoàn toàn chưa sinh bản ghi `Notification`** và **chưa phát sự kiện Real-time** về cho `FRONT_END`. Khách hàng chỉ biết đơn hàng đổi trạng thái khi tự vào trang `/orders` và tải lại trang (F5).

---

## 2. RÀ SOÁT CHI TIẾT HIỆN TRẠNG TÍNH NĂNG (BACKEND, ADMIN, FRONTEND)

### 2.1. Bảng đối chiếu tổng thể các phân hệ chức năng

| STT | Nhóm tính năng | Models (`BACK_END`) | Trạng thái Backend API | Trạng thái `ADMIN` | Trạng thái `FRONT_END` |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | **Xác thực & Hồ sơ** | `User`, `OtpCode` | ✅ Hoàn chỉnh (`/api/customer/*`, `/api/admin/*`). Lưu ý: OTP đang lưu RAM qua `otp.service.ts`, model `OtpCode` chưa dùng. | ✅ Đã nối API thật (`LoginPage`, `ForgotPasswordPage`, `ProfilePage`). | ✅ Đã nối API thật (`AuthPage`, `ForgotPasswordPage`, `AccountPage`). |
| 2 | **Quản lý Khách hàng** | `User`, `UserAddress` | ✅ Hoàn chỉnh (`/api/admin/customers`, `/api/user-addresses`). | ✅ Đã nối API thật (`CustomersPage`, `CustomerDetailPage`). | ✅ Quản lý sổ địa chỉ trong `AccountPage`. |
| 3 | **Danh mục, Thương hiệu, Thuộc tính** | `Category`, `Brand`, `Attribute`, `AttributeValue` | ✅ Hoàn chỉnh cả Public & Admin (`/api/admin/categories`, `brands`, `attributes`). | ✅ Đã nối API thật. | ✅ Hiển thị lọc trên `HomePage`, `ProductsPage`. |
| 4 | **Sản phẩm, Biến thể & Media** | `Product`, `ProductVariant`, `VariantAttribute`, `ProductMedia` | ✅ Hoàn chỉnh. Tự động đồng bộ `minPrice`/`maxPrice`, quản lý tồn kho và ảnh chính (`isPrimary`). | ✅ Đã nối API thật. (Riêng `InventoryPage.tsx` đang để trống 0 dòng code). | ✅ Hiển thị danh sách, chi tiết biến thể, chọn mua tại `ProductDetailPage`. |
| 5 | **Giỏ hàng & Yêu thích** | `Cart`, `Wishlist` | ✅ Hoàn chỉnh (`/api/cart`, `/api/wishlist`). Hỗ trợ `move-to-cart`. | *(Không áp dụng cho Admin)* | ✅ Đã nối API thật (`CartDrawer`, `CartPage`, `WishlistPage`). |
| 6 | **Mã giảm giá (Coupon)** | `Coupon`, `CouponUsage` | ✅ Hoàn chỉnh (`/api/coupons`, `/api/admin/coupons`). Kiểm tra 7 điều kiện hợp lệ. | ✅ Đã nối API thật (`CouponsPage`). | ✅ Áp mã và xem trước giảm giá tại `CheckoutPage`. |
| 7 | **Đặt hàng & Quản lý Đơn hàng** | `Order`, `OrderItem` | ✅ Hoàn chỉnh (`/api/checkout`, `/api/orders`, `/api/admin/orders`). Có State Machine chặt chẽ. | ✅ Đã nối API thật (`OrdersPage`, `OrderDetailPage`). | ✅ Đặt hàng, xem danh sách, hủy đơn, xác nhận đã nhận hàng (`OrderDetailPage`). |
| 8 | **Thanh toán & Hoàn tiền** | `Payment` | ✅ Hoàn chỉnh (`/api/payments`, `/api/admin/payments`). Hỗ trợ COD, VNPay, MoMo (mock/sandbox). | ✅ Đã nối API thật (`PaymentsPage`), hỗ trợ hoàn tiền. | ✅ Thanh toán MoMo/VNPay, xem lịch sử tại `AccountPage`. |
| 9 | **Đánh giá sản phẩm (Reviews)** | `ProductReview` | 🟡 **Có một nửa:** Đã có API Admin duyệt/ẩn/xóa (`/api/admin/reviews`), nhưng **chưa có API cho Khách hàng tạo đánh giá** hoặc lấy đánh giá theo sản phẩm. | ✅ Đã nối API thật (`ReviewsPage`, `ReviewDetailPage`). | 🔴 Chưa có UI xem/gửi đánh giá trên trang sản phẩm & đơn hàng. |
| 10 | **Trợ lý AI (Gemini)** | `AIConversation` | ✅ Hoàn chỉnh (`/api/ai/products/search`, `/api/ai/chat`). | *(Dành cho khách hàng)* | ✅ Đã nối API thật tại trang Tư vấn (`/tro-ly` - `AssistantPage`). |
| 11 | **Thống kê (Dashboard)** | Tổng hợp từ nhiều bảng | ✅ Hoàn chỉnh (`/api/admin/statistics/overview`, `/users`, `/api/customer/statistics/*`). | ✅ Đã nối API thật (`DashboardPage`). | ✅ Hiển thị tổng đơn & tổng chi tiêu tại `AccountPage`. |
| 12 | **Hội thoại CSKH (Live Chat)** | `Conversation`, `Message` | 🟡 Đã có REST API (`/api/admin/conversations`, `/api/customer/conversations`), **chưa có Socket.io**. | 🔴 Đang dùng `conversationsMock` tại `ConversationsPage.tsx`. | 🔴 Chưa có Widget Chat CSKH. |
| 13 | **Thông báo sự kiện (Notifications)** | `Notification` | 🔴 **0% API:** Chỉ mới có Model `Notification.model.ts`. Chưa có Route/Controller/Service. | 🔴 Đang dùng `notificationsMock` tại `NotificationsPage.tsx`. Chuông trên Header là nút tĩnh. | 🔴 **0% UI:** Chưa có icon chuông thông báo, chưa có trang/dropdown thông báo. |
| 14 | **Thông báo Quảng bá (Announcements)** | `Announcement`, `AnnouncementTarget`, `AnnouncementRead` | 🔴 **0% API:** Chỉ mới có 3 Models. Chưa có Route/Controller/Service. | 🔴 Đang dùng `announcementsMock`. Route `/announcements` trong `ADMIN/src/routes/index.tsx` đang trỏ nhầm vào Modal. | 🔴 **0% UI:** Chưa có khu vực hiển thị thông báo chung từ cửa hàng. |

> [!WARNING]
> **Các lỗi nhỏ phát hiện trong code `ADMIN` hiện tại:**
> 1. Trong [ADMIN/src/routes/index.tsx](../ADMIN/src/routes/index.tsx#L50), `AnnouncementsPage` đang bị import nhầm từ `../pages/announcements/components/AnnouncementFormModal` thay vì `../pages/announcements/AnnouncementsPage` (và tại dòng 224 truyền `open={false}` khiến vào `/announcements` chỉ ra màn hình trắng).
> 2. Trong [ADMIN/src/routes/index.tsx](../ADMIN/src/routes/index.tsx#L195-L205), route `path: 'orders'` bị khai báo trùng 2 lần.
> 3. Trang [ADMIN/src/pages/inventory/InventoryPage.tsx](../ADMIN/src/pages/inventory/InventoryPage.tsx) đang là file rỗng (0 byte) và chưa được khai báo vào router, dù trong `navigation.ts` có mục menu `/inventory` và thông báo mock tồn kho trỏ về `/inventory`.

---

## 3. PHÂN TÍCH Ý ĐỒ THIẾT KẾ (DESIGN INTENT) CỦA HỆ THỐNG

Khi phân tích sâu cấu trúc Schema trong `BACK_END/src/models/` cùng giao diện `ADMIN` và `FRONT_END`, có thể thấy **ý đồ thiết kế kiến trúc ban đầu rất rõ ràng, chuẩn mực và có tính mở rộng cao**:

### 3.1. Ý đồ thiết kế Nghiệp vụ Thương mại & Đơn hàng (Khép kín & Tự động hóa)
1. **Kiểm soát chặt chẽ bằng State Machine ([order.service.ts](../BACK_END/src/services/order.service.ts#L10-L19)):**
   - Đơn hàng không được phép nhảy cóc trạng thái tùy tiện mà phải đi theo đồ thị có hướng: `pending` ➔ `confirmed` ➔ `processing` ➔ `shipping` ➔ `delivered` ➔ `completed`.
   - **Phân tách quyền hạn rõ ràng giữa Admin và Khách hàng:**
     - **Khách hàng (`FRONT_END`):** Chỉ được quyền **Hủy đơn (`cancel`)** khi đơn ở giai đoạn đầu (`pending` hoặc `confirmed`) và chưa thanh toán (`paymentStatus !== 'paid'`). Khi đơn đã sang `delivered` (Admin báo đã giao), khách hàng được trao quyền bấm **"Đã nhận hàng" (`confirm-delivery`)** để chốt đơn sang `completed`.
     - **Admin (`ADMIN`):** Điều phối toàn bộ tiến trình vận hành từ xác nhận đơn, đóng gói, giao hàng cho đến xử lý hủy/trả hàng.
2. **Cơ chế Bù trừ Tự động (Compensating Transactions):**
   - Ngay khi đặt hàng (`placeOrder`), tồn kho biến thể bị trừ tức thì (`$inc: -quantity` kèm điều kiện `$gte`) và lượt dùng mã giảm giá tăng lên (`usedCount + 1`).
   - Nếu khách hủy hoặc Admin chuyển sang `cancelled` / `returned`, hệ thống **tự động hoàn lại tồn kho** (`restockOrderItems`), **hoàn lại lượt dùng Coupon** (`rollbackCouponUsage`), và nếu đơn đã `paid` thì **tự động tạo bản ghi hoàn tiền** (`refundPaidPaymentForOrder`).
3. **Đồng bộ dòng tiền theo trạng thái vật lý của đơn hàng:**
   - Với đơn `COD`, Admin không cần tạo giao dịch thanh toán thủ công; ngay khi Admin chuyển trạng thái đơn sang `delivered`, hệ thống tự động gọi `recordCodPayment(order)` để sinh bản ghi `Payment` (`status: "paid"`) và cập nhật `order.paymentStatus = "paid"`.

### 3.2. Ý đồ thiết kế Kiến trúc Thông báo Kép (Dual-Channel Notification Architecture)
Điểm sáng lớn nhất trong thiết kế Database của dự án là việc **tách bạch hoàn toàn 2 loại thông báo** thành 2 mô hình dữ liệu khác nhau:

```mermaid
flowchart TB
    subgraph Channel1["Kênh 1: Transactional Notification (1-to-1)"]
        E["Sự kiện hệ thống phát sinh<br/>(Đặt đơn, Đổi trạng thái đơn, Thanh toán, Chat, Tồn kho)"] --> N["Bảng Notification<br/>(userId, senderId, type, referenceType, referenceId, actionUrl, isRead)"]
        N --> U1["Khách hàng cụ thể<br/>(FRONT_END)"]
        N --> U2["Admin quản trị<br/>(ADMIN)"]
    end

    subgraph Channel2["Kênh 2: Broadcast Announcement (1-to-Many)"]
        A_CREATE["Admin soạn thông báo chung<br/>(Khuyến mãi, Bảo trì, Chính sách, Hàng mới)"] --> ANN["Bảng Announcement<br/>(title, type, priority, startsAt, expiresAt, publishedAt)"]
        ANN --> AT["Bảng AnnouncementTarget<br/>(Nhắm tới Category / Product / Coupon)"]
        ANN --> AR["Bảng AnnouncementRead<br/>(Lazy Insert: Chỉ ghi khi Khách bấm đọc)"]
    end
```

1. **Bảng `Notification` ([Notification.model.ts](../BACK_END/src/models/Notification.model.ts)) — Thông báo giao dịch cá nhân hóa (1-1):**
   - **Ý đồ:** Phục vụ cả **Admin** lẫn **Khách hàng** trên cùng một bảng duy nhất thông qua trường `userId` (người nhận).
   - **Điều hướng thông minh (Deep-linking):** Sử dụng cặp khóa đa hình `referenceType` (`order` | `product` | `review` | `conversation` | `coupon` | `account`) + `referenceId` cùng với `actionUrl`. Ý đồ là khi người dùng nhấp vào một dòng thông báo, Frontend chỉ cần đọc `actionUrl` (ví dụ `/orders/65f...`) để điều hướng người dùng tới đúng màn hình cần xử lý.
2. **Bộ 3 bảng `Announcement`, `AnnouncementTarget`, `AnnouncementRead` — Thông báo quảng bá diện rộng (1-N):**
   - **Ý đồ tối ưu hiệu năng:** Nếu cửa hàng có 50.000 khách hàng và Admin phát thông báo "Siêu sale tháng 11", việc insert 50.000 dòng vào bảng `Notification` sẽ gây nghẽn DB (Write Amplification). Do đó, thiết kế tách riêng bảng `Announcement` (chỉ lưu 1 dòng) và bảng `AnnouncementRead` (**chỉ insert khi khách hàng thực sự đọc** thông báo đó).
   - **Ý đồ nhắm mục tiêu (`AnnouncementTarget`):** Cho phép gắn thông báo quảng bá với một Danh mục, Sản phẩm hoặc Mã giảm giá cụ thể để hiển thị banner/thông báo ngữ cảnh ngay trên trang sản phẩm hoặc trang thanh toán.

---

## 4. PHÂN TÍCH LUỒNG NOTIFICATION ĐẨY ĐẾN CÁC TÍNH NĂNG (TRỌNG TÂM: ĐƠN HÀNG)

Dưới đây là phân tích chi tiết cơ chế hoạt động của luồng thông báo đẩy giữa **Admin ⇄ Backend ⇄ Khách hàng (Frontend)** theo đúng ý đồ thiết kế của hệ thống.

### 4.1. Luồng 1: Admin cập nhật trạng thái Đơn hàng ➔ Đẩy thông báo về Frontend Khách hàng

Khi một đơn hàng đi qua các bước xử lý tại trang Quản trị ([OrderDetailPage.tsx](../ADMIN/src/pages/orders/OrderDetailPage.tsx)), mỗi lần Admin chuyển trạng thái (`PUT /api/admin/orders/:id/status`), một luồng thông báo kép (**Lưu DB + Đẩy Real-time**) sẽ diễn ra như sau:

```mermaid
sequenceDiagram
    autonumber
    actor Admin as Quản trị viên (ADMIN)
    participant AdminUI as Admin App (OrderDetailPage)
    participant API as Backend API & Socket.io
    participant DB as MongoDB (Order & Notification)
    participant ClientUI as Customer App (FRONT_END)
    actor Customer as Khách hàng

    Admin->>AdminUI: Chọn trạng thái mới (VD: "Đang giao hàng") & Bấm "Lưu trạng thái"
    AdminUI->>API: PUT /api/admin/orders/:id/status { status: "shipping" }
    
    Note over API,DB: Bước 1: Xử lý nghiệp vụ Đơn hàng
    API->>DB: Kiểm tra ORDER_STATUS_TRANSITIONS (processing -> shipping)
    API->>DB: Cập nhật Order (status="shipping", shippedAt=now)
    
    Note over API,DB: Bước 2: Sinh bản ghi Notification cho Khách hàng
    API->>DB: Notification.create({<br/>userId: order.userId,<br/>senderId: adminId,<br/>type: "order",<br/>title: "Đơn hàng #DH-... đang được giao",<br/>content: "Đơn hàng của bạn đã được giao cho đơn vị vận chuyển...",<br/>referenceType: "order",<br/>referenceId: order._id,<br/>actionUrl: "/orders/" + order._id,<br/>isRead: false<br/>})
    
    API-->>AdminUI: 200 OK { success: true, data: updatedOrder }
    
    Note over API,ClientUI: Bước 3: Đẩy thông báo Real-time qua Socket.io
    API-)ClientUI: Emit tới room "user:{order.userId}"<br/>Event 1: "notification:new" (Notification object)<br/>Event 2: "order:status_updated" ({ orderId, status: "shipping" })
    
    Note over ClientUI,Customer: Bước 4: Frontend Khách hàng phản ứng tức thì
    ClientUI-->>Customer: 1. Hiện Toast góc màn hình: "Đơn hàng #DH-... đang được giao!"
    ClientUI-->>Customer: 2. Tăng số Badge đỏ trên Chuông thông báo Header (+1)
    ClientUI-->>Customer: 3. Nếu đang mở trang /orders hoặc /orders/:id -> Tự động cập nhật UI sang "Đang giao"
    
    Customer->>ClientUI: Bấm vào thông báo trong Chuông
    ClientUI->>API: PATCH /api/notifications/:notifId/read
    API->>DB: Cập nhật isRead = true, readAt = now
    ClientUI->>ClientUI: Điều hướng navigate(notification.actionUrl) -> Mở /orders/:id
```

#### Bảng ánh xạ chi tiết từng trạng thái Đơn hàng từ Admin thông báo về cho Khách hàng:

| Trạng thái chuyển đổi (`Order.status`) | Tiêu đề thông báo (`Notification.title`) | Nội dung hiển thị cho Khách hàng (`Notification.content`) | Tác động trên `FRONT_END` khi Khách nhận được |
| :--- | :--- | :--- | :--- |
| `pending` ➔ **`confirmed`** | Đơn hàng `#{orderNumber}` đã được xác nhận | Đơn hàng của bạn đã được cửa hàng xác nhận và đang chuẩn bị hàng. | Hiện Toast + Badge chuông. Ở trang `/orders/:id`, nhãn trạng thái đổi sang **"Đã xác nhận"**. |
| `confirmed` ➔ **`processing`** | Đơn hàng `#{orderNumber}` đang được đóng gói | Cửa hàng đang tiến hành đóng gói sản phẩm cho đơn hàng `#{orderNumber}` của bạn. | Hiện Toast + Badge chuông. **Ẩn nút "Hủy đơn"** trên `OrderDetailPage.tsx` của khách vì đơn đã vào quy trình xử lý. |
| `processing` ➔ **`shipping`** | Đơn hàng `#{orderNumber}` đang được giao đến bạn | Đơn hàng `#{orderNumber}` đã được bàn giao cho đơn vị vận chuyển. Vui lòng chú ý điện thoại nhận hàng. | Hiện Toast + Badge chuông. Cập nhật nhãn trạng thái sang **"Đang giao"**. |
| `shipping` ➔ **`delivered`** | Đơn hàng `#{orderNumber}` đã giao thành công | Kiện hàng `#{orderNumber}` đã được giao. Vui lòng kiểm tra sản phẩm và bấm **"Đã nhận hàng"** để hoàn tất đơn. | Hiện Toast + Badge chuông. Trên trang `/orders/:id` của khách **tự động xuất hiện nút "Đã nhận hàng"** (`confirm-delivery`). |
| `delivered`/`shipping` ➔ **`completed`** | Đơn hàng `#{orderNumber}` đã hoàn tất | Cảm ơn bạn đã mua sắm tại cửa hàng! Đơn hàng `#{orderNumber}` đã hoàn tất. Hãy chia sẻ đánh giá của bạn về sản phẩm nhé. | Hiện Toast + Badge chuông. Đóng vòng đời đơn hàng, cộng doanh số vào phần Thống kê chi tiêu cá nhân (`AccountPage`). |
| `*` ➔ **`cancelled`** | Đơn hàng `#{orderNumber}` đã bị hủy | Đơn hàng `#{orderNumber}` của bạn đã bị hủy bởi cửa hàng. *(Nếu đơn đã thanh toán: "Khoản thanh toán đã được hoàn lại")*. | Hiện Toast cảnh báo + Badge chuông. Nếu đơn đã trả tiền trước, sinh thêm 1 thông báo `type: "payment"` báo đã hoàn tiền (`refunded`). |
| `delivered`/`completed` ➔ **`returned`** | Xác nhận hoàn trả đơn hàng `#{orderNumber}` | Yêu cầu hoàn trả cho đơn hàng `#{orderNumber}` đã được xử lý hoàn tất. | Hiện Toast + Badge chuông. Cập nhật trạng thái đơn sang **"Hoàn trả"** và trạng thái thanh toán sang **"Đã hoàn tiền"**. |

---

### 4.2. Luồng 2: Khách hàng thao tác trên Frontend ➔ Đẩy thông báo ngược về cho Admin

Không chỉ một chiều từ Admin xuống Khách hàng, thiết kế của `Notification.model.ts` (và thực tế `notificationsMock` tại [ADMIN/src/mocks/notifications.mock.ts](../ADMIN/src/mocks/notifications.mock.ts)) quy định **Admin cũng nhận được thông báo đẩy** khi Khách hàng hoặc Hệ thống phát sinh sự kiện:

```mermaid
flowchart LR
    subgraph CustomerActions["Hành động từ Khách hàng / Hệ thống"]
        A1["Khách đặt đơn mới<br/>(POST /api/checkout)"]
        A2["Khách hủy đơn / Xác nhận đã nhận<br/>(PUT /api/orders/:id/cancel | confirm-delivery)"]
        A3["Khách thanh toán MoMo/VNPay<br/>(Callback / IPN / Mock Complete)"]
        A4["Biến thể chạm ngưỡng sắp hết kho<br/>(stockQuantity <= 5 sau khi đặt đơn)"]
        A5["Khách gửi tin nhắn CSKH mới<br/>(POST /api/customer/conversations)"]
    end

    subgraph BackendEngine["Notification Service & Socket.io"]
        B1["Tạo Notification cho các Admin active<br/>(userId = admin._id)"]
        B2["Emit Socket tới room 'admins'<br/>('notification:new')"]
    end

    subgraph AdminPortal["Giao diện Quản trị (ADMIN)"]
        C1["Chuông Header nhảy số Badge<br/>+ Toast thông báo mới"]
        C2["Trang /notifications cập nhật danh sách<br/>Bấm vào nhảy tới /orders/:id, /conversations..."]
    end

    CustomerActions --> B1 --> B2 --> AdminPortal
```

#### Tổng hợp Ma trận Sự kiện Thông báo toàn hệ thống (2 chiều):

| Phân hệ (`type`) | Sự kiện kích hoạt (Trigger trong Code Backend) | Người gửi (`senderId`) | Người nhận (`userId`) | `referenceType` & `actionUrl` |
| :---: | :--- | :--- | :--- | :--- |
| **`order`** | Khách đặt hàng thành công (`placeOrder` trong `checkout.service.ts`) | `customerId` | Toàn bộ Admin (`role="admin"`) | `referenceType: "order"`<br/>Admin URL: `/orders/:orderId` |
| **`order`** | Khách tự tạo thông báo xác nhận đặt hàng thành công | `null` (System) | `customerId` | `referenceType: "order"`<br/>Client URL: `/orders/:orderId` |
| **`order`** | Admin đổi trạng thái đơn (`updateOrderStatusAdmin` trong `order.service.ts`) | `adminId` | `order.userId` (Khách hàng) | `referenceType: "order"`<br/>Client URL: `/orders/:orderId` |
| **`order`** | Khách bấm "Hủy đơn" (`cancelMyOrder`) hoặc "Đã nhận hàng" (`confirmDeliveryByCustomer`) | `customerId` | Toàn bộ Admin (`role="admin"`) | `referenceType: "order"`<br/>Admin URL: `/orders/:orderId` |
| **`payment`** | Cổng VNPay/MoMo/Mock trả kết quả thành công/thất bại (`applyGatewayResult` trong `payment.service.ts`) | `null` (System) | `order.userId` (Khách) **và** Admin | `referenceType: "order"`<br/>URL: `/orders/:orderId` |
| **`payment`** | Admin hoàn tiền thủ công (`refundPaymentAdmin` trong `payment.service.ts`) | `adminId` | `order.userId` (Khách hàng) | `referenceType: "order"`<br/>Client URL: `/orders/:orderId` |
| **`stock`** | Sau khi trừ kho ở `placeOrder`, `variant.stockQuantity <= 5` | `null` (System) | Toàn bộ Admin (`role="admin"`) | `referenceType: "product"`<br/>Admin URL: `/product-variants` |
| **`chat`** | Khách tạo hội thoại hoặc gửi tin nhắn mới (`customer.conversation.service.ts`) | `customerId` | `assignedAdminId` (hoặc toàn bộ Admin nếu `pending`) | `referenceType: "conversation"`<br/>Admin URL: `/conversations` |
| **`chat`** | Admin gửi tin nhắn trả lời khách (`sendAdminMessageService`) | `adminId` | `conversation.customerId` | `referenceType: "conversation"`<br/>Client URL: Mở khung Chat CSKH |
| **`review`** | Khách gửi đánh giá sản phẩm mới *(khi bổ sung API tạo review)* | `customerId` | Toàn bộ Admin (`role="admin"`) | `referenceType: "review"`<br/>Admin URL: `/reviews` |
| **`account`** | Admin khóa/mở khóa tài khoản hoặc khách đổi mật khẩu thành công | `null` / `adminId` | `customerId` | `referenceType: "account"`<br/>Client URL: `/account` |
| **`promotion`** | Admin xuất bản `Announcement` khuyến mãi hoặc tạo `Coupon` công khai mới | `adminId` | Broadcast qua bảng `Announcement` (hoặc `Notification`) | `referenceType: "coupon"`<br/>Client URL: `/shop` hoặc `/checkout` |

---

## 5. ĐẶC TẢ KỸ THUẬT API & SOCKET CẦN BỔ SUNG ĐỂ HOÀN THIỆN

Để biến luồng thông báo trên từ thiết kế thành hoạt động thực tế trên cả 3 phân hệ, cần bổ sung các thành phần sau:

### 5.1. Tại `BACK_END`

1. **Xây dựng `notification.service.ts` (Hàm lõi dùng chung cho mọi module):**
   - `createNotificationForUser(payload)`: Tạo thông báo cho 1 người nhận cụ thể (VD: Khách hàng khi đơn đổi trạng thái) và phát Socket tới room `user:${userId}`.
   - `createNotificationForAdmins(payload)`: Tìm tất cả user có `{ role: "admin", status: "active" }`, dùng `Notification.insertMany(...)` và phát Socket tới room `admins`.
2. **Gắn Hook/Trigger vào các Service hiện có:**
   - Trong [order.service.ts](../BACK_END/src/services/order.service.ts):
     - Tại `updateOrderStatusAdmin`: Gọi `createNotificationForUser` gửi cho `order.userId` với tiêu đề & nội dung tương ứng trạng thái mới.
     - Tại `cancelMyOrder` & `confirmDeliveryByCustomer`: Gọi `createNotificationForAdmins` báo cho Admin.
   - Trong [checkout.service.ts](../BACK_END/src/services/checkout.service.ts):
     - Tại `placeOrder`: Gọi `createNotificationForAdmins` báo có đơn mới + kiểm tra nếu biến thể sau khi trừ kho có `stockQuantity <= 5` thì bắn thêm thông báo `type: "stock"`.
   - Trong [payment.service.ts](../BACK_END/src/services/payment.service.ts):
     - Tại `applyGatewayResult` & `refundPaymentAdmin`: Gọi `createNotificationForUser` báo kết quả thanh toán / hoàn tiền cho khách.
3. **Bổ sung REST API cho Notification (`/api/notifications` & `/api/admin/notifications`):**
   - `GET /api/notifications`: Lấy danh sách thông báo của user đang đăng nhập (hỗ trợ lọc `isRead`, `type`, `search`, phân trang `page`, `limit` + trả kèm `unreadCount`).
   - `PATCH /api/notifications/:id/read`: Đánh dấu 1 thông báo đã đọc (`isRead = true`, `readAt = new Date()`).
   - `PATCH /api/notifications/read-all`: Đánh dấu tất cả thông báo của user là đã đọc.
   - `DELETE /api/notifications/:id`: Xóa 1 thông báo.
   - `DELETE /api/notifications/clear-read`: Xóa tất cả thông báo đã đọc (khớp với nút **"Xóa đã đọc"** trên `NotificationsPage.tsx` của Admin).
4. **Bổ sung REST API cho Announcement (`/api/admin/announcements` & `/api/announcements`):**
   - Cho phép Admin CRUD, Publish (`publishedAt = new Date()`, snapshot `totalRecipients`), và cho phép khách hàng trên `FRONT_END` lấy danh sách thông báo chung đang hiệu lực kèm trạng thái `isRead` (join với `AnnouncementRead`).
5. **Tích hợp `socket.io` vào `BACK_END/server.ts`:**
   - Bọc Express `app` trong `http.createServer(app)`.
   - Xác thực JWT khi kết nối Socket: tự động đưa kết nối vào room `user:${userId}` (và room `admins` nếu `role === "admin"`).

### 5.2. Tại `FRONT_END` (Khách hàng)

1. **Bổ sung `FRONT_END/src/services/notification.service.ts`:** Gọi các API lấy danh sách thông báo, số lượng chưa đọc, đánh dấu đã đọc.
2. **Bổ sung Chuông thông báo (`NotificationBell`) trên [Header.tsx](../FRONT_END/src/components/layout/Header.tsx):**
   - Đặt cạnh icon Giỏ hàng (`Cart`) và Yêu thích (`Wishlist`).
   - Hiển thị badge số lượng thông báo chưa đọc (`unreadCount`).
   - Khi bấm vào chuông: mở Dropdown hoặc Drawer hiển thị danh sách thông báo gần nhất (Đơn hàng, Thanh toán, Khuyến mãi).
   - Khi bấm vào 1 thông báo: gọi `markAsRead(id)` và `navigate(notification.actionUrl)` (nhảy thẳng tới `/orders/:id`).
3. **Lắng nghe Real-time trên [OrdersPage.tsx](../FRONT_END/src/pages/orders/OrdersPage.tsx) và [OrderDetailPage.tsx](../FRONT_END/src/pages/orders/OrderDetailPage.tsx):**
   - Khi nhận được sự kiện Socket `order:status_updated` (hoặc polling/refetch khi có `notification:new`), tự động gọi hàm `load()` để cập nhật trạng thái đơn trên màn hình ngay lập tức kèm `showToast(notification.title, "info")`.

### 5.3. Tại `ADMIN` (Quản trị viên)

1. **Đấu nối [NotificationsPage.tsx](../ADMIN/src/pages/notifications/NotificationsPage.tsx) và [Header.tsx](../ADMIN/src/layouts/Header.tsx) với API thật:**
   - Thay thế `notificationsMock` bằng `notificationsService`.
   - Gắn sự kiện click và số badge chưa đọc thật lên nút Chuông ở `ADMIN/src/layouts/Header.tsx` (dòng 115–127).
2. **Sửa lỗi import Route `/announcements` trong [ADMIN/src/routes/index.tsx](../ADMIN/src/routes/index.tsx#L50):**
   - Trỏ lại về đúng `AnnouncementsPage.tsx` và nối API thật.

---

## 6. LỘ TRÌNH TRIỂN KHAI ĐỀ XUẤT

Để hệ thống hoạt động trơn tru và hoàn chỉnh luồng thông báo từ Admin tới Khách hàng, lộ trình thực hiện gồm 3 bước gọn gàng:

- **Bước 1 — Backend Notification Engine & Triggers (Quan trọng nhất):**
  - Tạo `notification.service.ts`, `notification.controller.ts`, `notification.routes.ts`.
  - Gắn trigger tự động sinh `Notification` vào `order.service.ts` (khi đổi trạng thái đơn), `checkout.service.ts` (khi đặt đơn mới & cảnh báo tồn kho), `payment.service.ts` (khi thanh toán/hoàn tiền), và `conversation.service.ts` (khi có tin nhắn mới).
- **Bước 2 — Hạ tầng Real-time (`socket.io`) hoặc Polling thông minh:**
  - Cài đặt `socket.io` để đẩy tức thì sự kiện `notification:new` và `order:status_updated` từ Backend về `FRONT_END` và `ADMIN`.
- **Bước 3 — Hoàn thiện UI Thông báo trên `FRONT_END` & `ADMIN`:**
  - Thêm Chuông thông báo + Dropdown trên `FRONT_END/src/components/layout/Header.tsx` và tự động làm mới trang chi tiết đơn hàng khi nhận thông báo.
  - Kết nối API thật cho trang `/notifications` và Chuông Header bên `ADMIN`, đồng thời sửa lỗi route `/announcements`.
