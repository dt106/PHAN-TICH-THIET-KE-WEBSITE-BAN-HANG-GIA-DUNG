# BÁO CÁO NGHIỆM THU KIỂM THỬ TỰ ĐỘNG END-TO-END (E2E)
## HỆ THỐNG NOTIFICATION ĐƠN HÀNG 2 CHIỀU (CLIENT ⇄ ADMIN)

> **Dự án**: Website Thương Mại Điện Tử Bán Hàng Gia Dụng (Furniro / AdminFlux)  
> **Giai đoạn**: GIAI ĐOẠN 5 — Kiểm thử tự động End-to-End (E2E) trên trình duyệt thực & Nghiệm thu  
> **Tài liệu kế hoạch**: [KE_HOACH_TRIEN_KHAI_NOTIFICATION_DON_HANG.md](./KE_HOACH_TRIEN_KHAI_NOTIFICATION_DON_HANG.md)  
> **Công cụ thực thi**: Playwright Automation (Microsoft Edge Headless) & Backend Test Runners (`tsx`)  
> **Môi trường thử nghiệm**: 3 tiến trình chạy đồng thời (`BACK_END` cổng `5000`, `FRONT_END` cổng `3000`, `ADMIN` cổng `5173`) + MongoDB `BAN_HANG_GIA_DUNG` (`127.0.0.1:27017`)  
> **Thời điểm chạy E2E cuối**: `2026-12-02T14:13:35.081Z` (`21:13:35 02/12/2026 +07:00`)  
> **Kết quả E2E Playwright**: **5 / 5 TEST CASES PASS (100.0%)** — Độ trễ trung bình **38.80 ms** (`< 300 ms`), **0 lần reload trang (Zero F5)**

---

## 1. TỔNG QUAN PHẠM VI & KIẾN TRÚC KIỂM THỬ

Bộ kiểm thử End-to-End tại [run-order-notification-tests.ts](../e2e/run-order-notification-tests.ts) khởi tạo **2 `BrowserContext` độc lập** chạy song song trên trình duyệt thực:
1. **Context Khách hàng (1280×800)**: Đăng nhập `user@gmail.com` tại `http://localhost:3000`, thực hiện đặt hàng COD tại `/checkout`, theo dõi `/orders/:id`, xác nhận nhận hàng, tự hủy đơn, mở Chuông Header ở `/` và kiểm tra persistence sau `page.reload()`.
2. **Context Quản trị viên (1440×900)**: Đăng nhập `admin@gmail.com` tại `http://localhost:5173`, theo dõi `/orders` và `/orders/:id`, chuyển trạng thái đơn hàng qua từng bước (`pending → confirmed → processing → shipping → delivered`), quan sát Toast, Badge Chuông Header, bảng `/orders` và `OrderStatusTimeline` cập nhật theo thời gian thực qua Socket.IO.

```mermaid
flowchart LR
    subgraph ClientCtx["Context 1: Khách hàng (localhost:3000)"]
        C_UI["Checkout / OrderDetail / Bell Header"]
        C_Sock["Customer Socket (user:{userId})"]
    end

    subgraph BackendSrv["Backend & DB (localhost:5000)"]
        API["Express REST API"]
        Notif["NotificationService (DB-First)"]
        Emit["SocketEmitter"]
        DB[("MongoDB: BAN_HANG_GIA_DUNG")]
    end

    subgraph AdminCtx["Context 2: Quản trị viên (localhost:5173)"]
        A_Sock["Admin Socket (user:{adminId} + admin_channel)"]
        A_UI["ToastProvider / Header Bell / Orders & Timeline"]
    end

    C_UI -->|"Đặt đơn / Hủy đơn / Đã nhận hàng / PATCH read"| API
    A_UI -->|"PUT /api/admin/orders/:id/status"| API
    API --> Notif
    Notif -->|"Lưu MongoDB trước"| DB
    Notif -->|"notification:new"| Emit
    API -->|"order:created / order:status_updated"| Emit
    Emit -->|"Real-time < 100ms"| C_Sock
    Emit -->|"Real-time < 100ms"| A_Sock
    C_Sock --> C_UI
    A_Sock --> A_UI
```

### Bảng tổng hợp chỉ số nghiệm thu E2E (Playwright)

| Chỉ số đánh giá | Tiêu chuẩn kế hoạch | Kết quả thực đo | Đánh giá |
| :--- | :---: | :---: | :---: |
| **Số kịch bản E2E Playwright** | 5 kịch bản (`TC-ORD-01` → `TC-ORD-05`) | **5 / 5 PASS (100.0%)** | **ĐẠT** |
| **Độ trễ phản hồi thông báo trung bình** | `< 300 ms` | **38.80 ms** | **ĐẠT** |
| **Độ trễ lớn nhất ghi nhận** | `< 300 ms` | **93 ms** (`TC-ORD-01`, `responseToToastMs`) | **ĐẠT** |
| **Số lần reload trang (F5) trong luồng real-time** | `0` (`TC-ORD-01` → `TC-ORD-04`) | **0 lần** cả 2 phía | **ĐẠT** |
| **Persistence trạng thái đọc (`isRead`) sau F5** | Giữ nguyên từ MongoDB | `isRead: true`, badge `6 → 5 → 5` | **ĐẠT** |

---

## 2. KẾT QUẢ BUILD & KIỂM THỬ TẦNG BACKEND

### 2.1. Kiểm tra Build & TypeScript toàn hệ thống (`npm run build:all`)

Lệnh thực thi tại thư mục gốc: `npm run build:all` (`npm run build --prefix BACK_END && npm run build --prefix FRONT_END && npm run build --prefix ADMIN`).

| Phân hệ | Lệnh kiểm tra | Kết quả | Chi tiết quan sát |
| :--- | :--- | :---: | :--- |
| **BACK_END** | `tsc` | **PASS** (exit `0`) | Biên dịch TypeScript không có lỗi. |
| **FRONT_END** | `tsc -b && vite build` | **PASS** (exit `0`) | 2.292 modules, build hoàn tất trong `446ms`. |
| **ADMIN** | `tsc -b && vite build` | **PASS** (exit `0`) | 2.060 modules, build hoàn tất trong `468ms`. |

### 2.2. Kết quả chạy 5 bộ test Backend (`BACK_END/package.json`)

| Bộ test (`npm run ... --prefix BACK_END`) | Kết quả | Số lượng PASS / FAIL | Ghi chú thực tế quan sát được |
| :--- | :---: | :---: | :--- |
| `test:notification` | **PASS** | **12 / 12 PASS** (`0` fail) | Kiểm thử fail-safe emitter, 401/403 RBAC, CRUD, lọc `type`/`isRead`/`search`, IDOR 404, `read-all`, `clear-read`. |
| `test:order-notification` | **PASS** | **10 / 10 PASS** (`0` fail) | Kiểm thử Socket `notification:new`, `order:created`, `order:status_updated` cho đặt hàng, cảnh báo tồn kho thấp, cập nhật trạng thái, hủy đơn, nhận hàng, thanh toán MoMo, hoàn tiền & `userId=null`. |
| `test:order` | **PASS** | **20 / 20 PASS** (`0` fail) | Toàn bộ vòng đời đơn hàng, hủy đơn hoàn kho/coupon, COD paid khi `delivered`, hoàn trả/hủy đơn đã thanh toán tự refund. |
| `test:checkout` | **FAIL (1 case pre-existing)** | **10 / 11 PASS, 1 FAIL** | Fail duy nhất ở case cuối `Chon mot phan gio hang`: script [test-checkout.ts](../BACK_END/scripts/test-checkout.ts#L297) gửi `paymentMethod: "BANK"`, trong khi [checkout.validator.ts](../BACK_END/src/validators/checkout.validator.ts#L77) (từ commit `74e9319d`) chỉ chấp nhận `["COD", "MOMO"]` nên API trả HTTP `400`. |
| `test:payment` | **FAIL (7 case mock pre-existing)** | **7 / 14 PASS, 7 FAIL** | Tiến trình Backend đang chạy trên cổng `5000` không cấu hình `PAYMENT_ENV=mock` trong `BACK_END/.env` (mặc định `"sandbox"` tại [payment.ts](../BACK_END/src/config/payment.ts#L3)), nên endpoint `/api/payments/mock/complete` trả `404` (`API không tồn tại`) và `POST /api/payments` trả URL sandbox thay vì `mock://pay/...`. |

---

## 3. BẢNG KẾT QUẢ E2E PLAYWRIGHT & ĐỘ TRỄ ĐO ĐƯỢC

Nguồn dữ liệu đối soát: [order-notification-e2e.json](../e2e/reports/order-notification-e2e.json).

> **Lưu ý phương pháp đo độ trễ trong E2E trình duyệt thực:**  
> - `responseToToastMs`: Thời gian từ khi API nghiệp vụ phía gửi trả HTTP response thành công đến khi Toast thông báo hiển thị trên trình duyệt phía nhận (phản ánh trực tiếp độ trễ Socket.IO + render React).  
> - `clickToToastMs`: Thời gian toàn phần tính từ lúc người dùng bấm nút trên UI bên gửi (bao gồm HTTP request, xử lý DB, phát Socket) đến khi Toast xuất hiện trên UI bên nhận.

```mermaid
xychart-beta
    title "Độ trễ thực đo từng Test Case E2E (ms) so với ngưỡng < 300ms"
    x-axis ["TC-ORD-01", "TC-ORD-02 (max)", "TC-ORD-03", "TC-ORD-04", "TC-ORD-05"]
    y-axis "Độ trễ (ms)" 0 --> 320
    bar [93, 23, 30, 16, 32]
    line [300, 300, 300, 300, 300]
```

| Mã TC | Kịch bản kiểm thử | Ngưỡng | Độ trễ chính (`latencyMs`) | Các mốc đo chi tiết | Reload (F5) | Kết quả |
| :---: | :--- | :---: | :---: | :--- | :---: | :---: |
| **TC-ORD-01** | Khách đặt đơn mới ➔ Admin nhận thông báo tức thì | `< 300 ms` | **93 ms** | `click->Toast`: `150 ms`<br>`click->Badge`: `93 ms`<br>`click->Table`: `150 ms`<br>`socket->Toast`: `65 ms` | Admin: `0` | **PASS** |
| **TC-ORD-02** | Admin đổi trạng thái đơn (`pending` → `delivered`) ➔ Khách nhận thông báo & UI tự cập nhật | `< 300 ms` | **23 ms** (max 4 bước) | `confirmed`: `23 ms` (`click->Toast: 65 ms`)<br>`processing`: `21 ms` (`click->Toast: 67 ms`)<br>`shipping`: `21 ms` (`click->Toast: 67 ms`)<br>`delivered`: `19 ms` (`click->Toast: 61 ms`) | Khách: `0`<br>Admin: `0` | **PASS** |
| **TC-ORD-03** | Khách bấm `"Đã nhận hàng"` ➔ Admin nhận thông báo hoàn tất | `< 300 ms` | **30 ms** | `click->Toast`: `58 ms`<br>`click->Badge`: `32 ms`<br>`click->Hoàn thành`: `58 ms` | Khách: `0`<br>Admin: `0` | **PASS** |
| **TC-ORD-04** | Khách tự hủy đơn ➔ Admin nhận thông báo hủy | `< 300 ms` | **16 ms** | `click->Toast`: `49 ms`<br>`click->Badge`: `46 ms`<br>`click->Đã hủy`: `119 ms` | Admin: `0` | **PASS** |
| **TC-ORD-05** | Deep-link Chuông Header & Persistence `isRead` sau F5 | `< 300 ms` | **32 ms** | `click->Navigation`: `32 ms`<br>Badge: `6 -> 5 -> 5` (sau F5)<br>MongoDB `isRead`: `true` | Chủ động F5 `1` lần | **PASS** |

---

## 4. CHI TIẾT TỪNG TEST CASE & MINH CHỨNG ẢNH MÀN HÌNH

### 4.1. TC-ORD-01 — Khách đặt đơn mới ➔ Admin nhận thông báo tức thì
* **Mã đơn phát sinh**: `DH-20261202-577498` (ID: `6b1027827a7f5b60a7db1840`, phương thức `COD`, tổng `1.520.000đ`).
* **Quan sát thực tế**:
  - Khách hàng đang ở `/checkout` với sản phẩm `Nồi chiên không dầu Sunhouse E2E` (`E2E-NCKD-VAR-01`, tồn kho `100`) và địa chỉ mặc định; Admin mở sẵn `/orders` với badge ban đầu `0`.
  - Sau khi Khách bấm `"Đặt hàng"`, phía Admin không reload trang (`0` F5) đã tự động hiện Toast `"Đơn hàng mới #DH-20261202-577498"`, badge Chuông tăng `0 -> 1` (`93ms` từ click), và dòng đơn hàng mới xuất hiện trên bảng `/orders` (`150ms` từ click).
* **Đường dẫn ảnh minh chứng**:
  - Admin nhận Toast + bảng `/orders` cập nhật: [TC01_Admin_New_Order_Realtime.png](../e2e/screenshots/orders/TC01_Admin_New_Order_Realtime.png)
  - Khách hàng hoàn tất đặt đơn + nhận Toast & badge chuông: [TC01_Customer_Order_Placed.png](../e2e/screenshots/orders/TC01_Customer_Order_Placed.png)

````carousel
![Admin nhận thông báo đơn mới realtime trên /orders](../e2e/screenshots/orders/TC01_Admin_New_Order_Realtime.png)
<!-- slide -->
![Khách hàng đặt đơn COD thành công và nhận thông báo](../e2e/screenshots/orders/TC01_Customer_Order_Placed.png)
````

---

### 4.2. TC-ORD-02 — Admin đổi trạng thái đơn ➔ Khách nhận thông báo & UI đơn tự cập nhật
* **Mã đơn kiểm thử**: `DH-20261202-577498`.
* **Quan sát thực tế** (`0` lần F5 ở cả 2 trình duyệt):
  1. **`pending -> confirmed`**: Khách nhận Toast `"Đơn hàng #DH-20261202-577498 đã được xác nhận"` (`23ms` sau API), badge tăng `1 -> 2`, stepper lên bước 2, nút `Hủy đơn` vẫn hiển thị; `OrderStatusTimeline` bên Admin hiển thị ngay mốc `Xác nhận đơn`.
  2. **`confirmed -> processing`**: Khách nhận Toast `"Đơn hàng #DH-20261202-577498 đang được đóng gói"` (`21ms`), badge tăng `2 -> 3`, stepper lên bước 3 (`Đang xử lý`), nút `Hủy đơn` tự động biến mất (`cancelVisible: false`).
  3. **`processing -> shipping`**: Khách nhận Toast `"Đơn hàng #DH-20261202-577498 đang được giao"` (`21ms`), badge tăng `3 -> 4`, stepper lên bước 4; Timeline bên Admin thêm mốc `Bắt đầu giao hàng`.
  4. **`shipping -> delivered`**: Khách nhận Toast `"Đơn hàng #DH-20261202-577498 đã giao thành công"` (`19ms`), badge tăng `4 -> 5`, stepper lên bước 5 (`Đã giao`), nút `Đã nhận hàng` tự động xuất hiện (`confirmDeliveryVisible: true`); bên Admin Timeline thêm mốc `Đã giao hàng` và trạng thái thanh toán COD chuyển sang `Đã thanh toán`.
* **Đường dẫn ảnh minh chứng**:
  - Khách ở `processing` (ẩn `Hủy đơn`): [TC02_Customer_Processing_Hide_Cancel.png](../e2e/screenshots/orders/TC02_Customer_Processing_Hide_Cancel.png)
  - Khách ở `delivered` (hiện `Đã nhận hàng` + chuỗi Toast + Stepper bước 5): [TC02_Customer_Order_Delivered_Realtime.png](../e2e/screenshots/orders/TC02_Customer_Order_Delivered_Realtime.png)
  - Admin ở `delivered` (`OrderStatusTimeline` + `Đã thanh toán`): [TC02_Admin_Order_Delivered_Timeline.png](../e2e/screenshots/orders/TC02_Admin_Order_Delivered_Timeline.png)

````carousel
![Khách hàng ẩn nút Hủy đơn khi chuyển sang Đang xử lý](../e2e/screenshots/orders/TC02_Customer_Processing_Hide_Cancel.png)
<!-- slide -->
![Khách hàng nhận thông báo Đã giao và hiện nút Đã nhận hàng](../e2e/screenshots/orders/TC02_Customer_Order_Delivered_Realtime.png)
<!-- slide -->
![Admin cập nhật Timeline và trạng thái thanh toán Đã thanh toán ngay khi giao](../e2e/screenshots/orders/TC02_Admin_Order_Delivered_Timeline.png)
````

---

### 4.3. TC-ORD-03 — Khách bấm "Đã nhận hàng" ➔ Admin nhận thông báo hoàn tất
* **Mã đơn kiểm thử**: `DH-20261202-577498`.
* **Quan sát thực tế**:
  - Khách bấm nút `Đã nhận hàng` trên `/orders/6b1027827a7f5b60a7db1840`.
  - Phía Admin không reload (`0` F5): nhận Toast `"Đơn #DH-20261202-577498 đã hoàn tất"` (`30ms` sau API / `58ms` từ click), badge Chuông Header tăng `1 -> 2`, trạng thái đơn tự chuyển sang `Hoàn thành`, thanh toán giữ `Đã thanh toán` và Timeline thêm mốc `Hoàn thành đơn`.
  - Phía Khách hàng: stepper đạt bước 6/6 (`Hoàn tất`), badge trạng thái hiển thị `Hoàn tất` & `Đã thanh toán`.
* **Đường dẫn ảnh minh chứng**:
  - Admin nhận Toast hoàn tất + trạng thái `Hoàn thành` & `Đã thanh toán`: [TC03_Admin_Order_Completed_Realtime.png](../e2e/screenshots/orders/TC03_Admin_Order_Completed_Realtime.png)
  - Khách hàng hoàn tất đơn hàng bước 6/6: [TC03_Customer_Confirmed_Delivery.png](../e2e/screenshots/orders/TC03_Customer_Confirmed_Delivery.png)

````carousel
![Admin nhận thông báo hoàn tất và Timeline Hoàn thành đơn realtime](../e2e/screenshots/orders/TC03_Admin_Order_Completed_Realtime.png)
<!-- slide -->
![Khách hàng hoàn tất đơn hàng sau khi xác nhận nhận hàng](../e2e/screenshots/orders/TC03_Customer_Confirmed_Delivery.png)
````

---

### 4.4. TC-ORD-04 — Khách tự hủy đơn ➔ Admin nhận thông báo hủy
* **Mã đơn thứ 2**: `DH-20261202-898363` (ID: `6b10278a7a7f5b60a7db192e`, phương thức `COD`).
* **Quan sát thực tế**:
  - Khách thêm sản phẩm vào giỏ, đặt đơn COD thứ 2 thành công qua `/checkout`, mở `/orders/6b10278a7a7f5b60a7db192e` khi đang `pending` và bấm `Hủy đơn`.
  - Phía Admin đang mở chi tiết đơn tương ứng không reload (`0` F5): nhận Toast cảnh báo `"Khách đã hủy đơn #DH-20261202-898363"` (`16ms` sau API / `49ms` từ click), badge Chuông tăng `3 -> 4`, và trang Admin tự cập nhật trạng thái sang `Đã hủy` (`119ms` từ click).
* **Đường dẫn ảnh minh chứng**:
  - Admin nhận Toast hủy đơn + trạng thái `Đã hủy`: [TC04_Admin_Order_Cancelled_Realtime.png](../e2e/screenshots/orders/TC04_Admin_Order_Cancelled_Realtime.png)
  - Khách hàng sau khi bấm `Hủy đơn`: [TC04_Customer_Order_Cancelled.png](../e2e/screenshots/orders/TC04_Customer_Order_Cancelled.png)

````carousel
![Admin nhận thông báo khách hủy đơn và tự cập nhật Đã hủy](../e2e/screenshots/orders/TC04_Admin_Order_Cancelled_Realtime.png)
<!-- slide -->
![Khách hàng tự hủy đơn thành công](../e2e/screenshots/orders/TC04_Customer_Order_Cancelled.png)
````

---

### 4.5. TC-ORD-05 — Deep-link Chuông & Persistence sau F5
* **Thông báo được chọn**: `"Đặt hàng thành công #DH-20261202-898363"` (`id: 6b10278a7a7f5b60a7db1939`).
* **Quan sát thực tế**:
  - Tại trang chủ `http://localhost:3000/`, Khách hàng mở dropdown Chuông trên Header, badge hiển thị `6` thông báo chưa đọc.
  - Bấm vào thông báo chưa đọc đầu tiên -> gọi `PATCH /api/notifications/6b10278a7a7f5b60a7db1939/read`, điều hướng trong `32ms` sang đúng URL `http://localhost:3000/orders/6b10278a7a7f5b60a7db192e`, badge Chuông giảm `6 -> 5`.
  - Thực hiện `page.reload()` (F5 thực tế): badge vẫn giữ đúng số `5`; mở lại Chuông xác nhận mục vừa bấm không còn chấm `"Chưa đọc"` (`unreadDotCountAfterReload: 0`).
  - Đối soát trực tiếp bản ghi trong MongoDB: `isRead = true`, `readAt = 2026-12-02T14:13:33.683Z`.
* **Đường dẫn ảnh minh chứng**:
  - Dropdown Chuông trên trang chủ `/` (badge `6`): [TC05_Customer_Home_Bell_Dropdown.png](../e2e/screenshots/orders/TC05_Customer_Home_Bell_Dropdown.png)
  - Sau khi điều hướng deep-link `/orders/:id` và F5 (badge `5`, item đã đọc): [TC05_Customer_Deeplink_After_F5_Persisted.png](../e2e/screenshots/orders/TC05_Customer_Deeplink_After_F5_Persisted.png)

````carousel
![Dropdown Chuông khách hàng trên trang chủ trước khi bấm](../e2e/screenshots/orders/TC05_Customer_Home_Bell_Dropdown.png)
<!-- slide -->
![Sau khi deep-link sang chi tiết đơn và F5 vẫn giữ trạng thái đã đọc](../e2e/screenshots/orders/TC05_Customer_Deeplink_After_F5_Persisted.png)
````

---

## 5. KẾT LUẬN & KHUYẾN NGHỊ

1. **Nghiệm thu hệ thống Notification Đơn hàng 2 chiều**:
   - Toàn bộ **5/5 kịch bản E2E Playwright** đạt **PASS (100%)** với độ trễ trung bình **38.80 ms** (thấp hơn nhiều so với ngưỡng `< 300 ms`), không cần tải lại trang (`0` F5) trong các luồng real-time và đảm bảo persistence trên MongoDB sau F5.
   - `npm run build:all` cho cả 3 phân hệ (`BACK_END`, `FRONT_END`, `ADMIN`) biên dịch sạch không lỗi TypeScript.
   - Các bộ test cốt lõi cho Notification & Order (`test:notification` **12/12**, `test:order-notification` **10/10**, `test:order` **20/20**) đều đạt **100% PASS**.
2. **Các điểm tồn đọng pre-existing cần lưu ý khi chạy regression toàn phần**:
   - Cần đồng bộ lại [test-checkout.ts](../BACK_END/scripts/test-checkout.ts#L297) (đang test `paymentMethod: "BANK"`) với rule hiện hành của [checkout.validator.ts](../BACK_END/src/validators/checkout.validator.ts#L77) (`["COD", "MOMO"]`) nếu muốn `test:checkout` đạt 11/11.
   - Bộ [test-payment.ts](../BACK_END/scripts/test-payment.ts) cần tiến trình Backend chạy với `PAYMENT_ENV=mock` để các endpoint `/api/payments/mock/complete` hoạt động khi chạy test mock tự động.

---
*Báo cáo tổng hợp dựa trên kết quả chạy thực tế tại [order-notification-e2e.json](../e2e/reports/order-notification-e2e.json) và thư mục ảnh [e2e/screenshots/orders/](../e2e/screenshots/orders).*
