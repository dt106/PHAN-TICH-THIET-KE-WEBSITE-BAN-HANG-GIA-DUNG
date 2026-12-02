/**
 * ============================================================================
 * FILE: e2e/run-order-notification-tests.ts
 * ============================================================================
 * GIAI ĐOẠN 5: KIỂM THỬ TỰ ĐỘNG END-TO-END (E2E) LUỒNG NOTIFICATION ĐƠN HÀNG
 * HAI CHIỀU (CLIENT <-> ADMIN) BẰNG PLAYWRIGHT TRÊN TRÌNH DUYỆT THỰC
 * ============================================================================
 */

import fs from "fs";
import path from "path";
import mongoose from "../BACK_END/node_modules/mongoose";
import bcrypt from "../BACK_END/node_modules/bcrypt";
import { chromium, Browser, BrowserContext, Page } from "../ADMIN/node_modules/playwright";
import {
  Brand,
  Cart,
  Category,
  CouponUsage,
  Notification,
  Order,
  OrderItem,
  Payment,
  Product,
  ProductVariant,
  User,
  UserAddress,
} from "../BACK_END/src/models";

const MONGO_URI = "mongodb://127.0.0.1:27017/BAN_HANG_GIA_DUNG";
const CLIENT_URL = "http://localhost:3000";
const ADMIN_URL = "http://localhost:5173";

const SCREENSHOT_DIR = path.resolve(__dirname, "screenshots/orders");
const REPORT_PATH = path.resolve(__dirname, "reports/order-notification-e2e.json");
const LATENCY_THRESHOLD_MS = 300;

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });

interface TestCaseResult {
  id: string;
  name: string;
  description: string;
  status: "PASS" | "FAIL";
  latencyMs: number;
  thresholdMs: number;
  screenshots: string[];
  details: Record<string, any>;
  error?: string;
}

interface PreparedSeed {
  customerId: string;
  adminId: string;
  productId: string;
  productSlug: string;
  productName: string;
  variantId: string;
}

const testResults: TestCaseResult[] = [];

async function saveScreenshot(
  page: Page,
  filename: string,
  fullPage = false,
): Promise<string> {
  if (fullPage) {
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  const localPath = path.join(SCREENSHOT_DIR, filename);
  await page.screenshot({ path: localPath, fullPage });
  return `e2e/screenshots/orders/${filename}`;
}

async function ensureSocketReadyAndRecorded(
  page: Page,
  globalSocketName: "__adminSocket" | "__customerSocket",
): Promise<void> {
  await page.waitForFunction(
    (sockKey) => Boolean((window as any)[sockKey]?.connected),
    globalSocketName,
    { timeout: 8000 },
  );
  const newlyInstalled = await page.evaluate((sockKey) => {
    const win = window as any;
    const sock = win[sockKey];
    if (!sock || win.__e2eSocketRecorderInstalled) return false;
    win.__e2eSocketRecorderInstalled = true;
    win.__e2eSocketEvents = [];
    for (const eventName of ["notification:new", "order:created", "order:status_updated"]) {
      sock.on(eventName, (payload: any) => {
        win.__e2eSocketEvents.push({
          eventName,
          receivedAt: Date.now(),
          payload,
        });
      });
    }
    return true;
  }, globalSocketName);

  if (newlyInstalled) {
    // Cho phép server hoàn tất socket.join('user:...') / socket.join('admin_channel')
    await page.waitForTimeout(150);
  }
}

async function waitForAdminToastsClear(adminPage: Page): Promise<void> {
  await adminPage
    .waitForFunction(
      () => {
        const container = document.querySelector(".fixed.top-4.right-4");
        return !container || container.children.length === 0;
      },
      { timeout: 6000 },
    )
    .catch(() => {});
}

async function waitForCustomerToastsClear(custPage: Page): Promise<void> {
  await custPage
    .waitForFunction(
      () => {
        const statuses = document.querySelectorAll('[role="status"], [role="alert"]');
        return statuses.length === 0;
      },
      { timeout: 6000 },
    )
    .catch(() => {});
}

async function readBadgeNumber(page: Page, selector: string): Promise<number> {
  const badge = page.locator(selector);
  if ((await badge.count()) === 0) return 0;
  const isVisible = await badge.isVisible().catch(() => false);
  if (!isVisible) return 0;
  const text = (await badge.textContent())?.trim() ?? "0";
  if (text === "99+") return 99;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : 0;
}

async function clearSocketRecorder(page: Page): Promise<void> {
  await page.evaluate(() => {
    const win = window as any;
    win.__e2eSocketEvents = [];
  });
}

async function getRecordedSocketEvents(
  page: Page,
): Promise<Array<{ eventName: string; receivedAt: number; payload: any }>> {
  return page.evaluate(() => {
    const win = window as any;
    return Array.isArray(win.__e2eSocketEvents) ? win.__e2eSocketEvents : [];
  });
}

async function prepareDatabase(): Promise<PreparedSeed> {
  console.log("-----------------------------------------------------------------");
  console.log("⚙️  BƯỚC 0: CHUẨN BỊ DỮ LIỆU SẠCH TRÊN MONGODB (BAN_HANG_GIA_DUNG)");
  console.log("-----------------------------------------------------------------");

  await mongoose.connect(MONGO_URI);

  const [
    delNotif,
    delItems,
    delOrders,
    delPayments,
    delCarts,
    delCoupons,
  ] = await Promise.all([
    Notification.deleteMany({}),
    OrderItem.deleteMany({}),
    Order.deleteMany({}),
    Payment.deleteMany({}),
    Cart.deleteMany({}),
    CouponUsage.deleteMany({}),
  ]);

  console.log(
    `   Đã làm sạch: ${delNotif.deletedCount} notifications, ${delOrders.deletedCount} orders, ${delItems.deletedCount} orderItems, ${delPayments.deletedCount} payments, ${delCarts.deletedCount} carts, ${delCoupons.deletedCount} couponUsages.`,
  );

  const adminPasswordHash = await bcrypt.hash("Admin@123456", 12);
  const customerPasswordHash = await bcrypt.hash("User@123456", 12);

  let admin = await User.findOne({ email: "admin@gmail.com" });
  if (!admin) {
    admin = await User.create({
      name: "Administrator",
      email: "admin@gmail.com",
      password: adminPasswordHash,
      role: "admin",
      status: "active",
      emailVerifiedAt: new Date(),
    });
  } else if (admin.status !== "active" || admin.role !== "admin") {
    admin.status = "active";
    admin.role = "admin";
    await admin.save();
  }

  let customer = await User.findOne({ email: "user@gmail.com" });
  if (!customer) {
    customer = await User.create({
      name: "Khách Hàng Mẫu",
      email: "user@gmail.com",
      password: customerPasswordHash,
      phone: "0901234567",
      role: "customer",
      status: "active",
      emailVerifiedAt: new Date(),
    });
  } else if (customer.status !== "active" || customer.role !== "customer") {
    customer.status = "active";
    customer.role = "customer";
    await customer.save();
  }

  let category = await Category.findOne({ slug: "do-dien-gia-dung" });
  if (!category) {
    category = await Category.findOne({ isActive: true });
  }
  if (!category) {
    category = await Category.create({
      name: "Đồ điện gia dụng",
      slug: "do-dien-gia-dung",
      description: "Thiết bị điện nhà bếp gia dụng",
      isActive: true,
    });
  }

  let brand = await Brand.findOne({ slug: "sunhouse-e2e" });
  if (!brand) {
    brand = await Brand.findOne({ isActive: true });
  }
  if (!brand) {
    brand = await Brand.create({
      name: "Sunhouse",
      slug: "sunhouse-e2e",
      description: "Thương hiệu gia dụng Sunhouse",
      isActive: true,
    });
  }

  let product = await Product.findOne({ slug: "noi-chien-khong-dau-sunhouse-e2e" });
  if (!product) {
    product = await Product.create({
      categoryId: category._id,
      brandId: brand._id,
      name: "Nồi chiên không dầu Sunhouse E2E",
      slug: "noi-chien-khong-dau-sunhouse-e2e",
      sku: "E2E-NCKD-001",
      description: "Nồi chiên không dầu dung tích 6L phục vụ kiểm thử E2E.",
      basePrice: 1590000,
      salePrice: 1490000,
      minPrice: 1490000,
      maxPrice: 1490000,
      isFeatured: true,
      isActive: true,
    });
  } else {
    product.isActive = true;
    product.basePrice = 1590000;
    product.salePrice = 1490000;
    await product.save();
  }

  let variant = await ProductVariant.findOne({ sku: "E2E-NCKD-VAR-01" });
  if (!variant) {
    variant = await ProductVariant.create({
      productId: product._id,
      sku: "E2E-NCKD-VAR-01",
      price: 1490000,
      compareAtPrice: 1590000,
      stockQuantity: 100,
      isActive: true,
    });
  } else {
    variant.productId = product._id;
    variant.price = 1490000;
    variant.compareAtPrice = 1590000;
    variant.stockQuantity = 100;
    variant.isActive = true;
    await variant.save();
  }

  await UserAddress.deleteMany({ userId: customer._id });
  await UserAddress.create({
    userId: customer._id,
    recipientName: "Khách Hàng Mẫu",
    phone: "0901234567",
    addressLine: "123 Nguyễn Huệ",
    ward: "Phường Bến Nghé",
    district: "Quận 1",
    province: "TP. Hồ Chí Minh",
    isDefault: true,
  });

  await Cart.create({
    userId: customer._id,
    productId: product._id,
    variantId: variant._id,
    quantity: 1,
  });

  console.log("✅ Dữ liệu E2E sẵn sàng:");
  console.log(`   - Admin: admin@gmail.com (${admin._id.toString()})`);
  console.log(`   - Customer: user@gmail.com (${customer._id.toString()})`);
  console.log(`   - Product: ${product.name} (${variant.sku}, stock=${variant.stockQuantity})`);

  return {
    customerId: customer._id.toString(),
    adminId: admin._id.toString(),
    productId: product._id.toString(),
    productSlug: product.slug,
    productName: product.name,
    variantId: variant._id.toString(),
  };
}

async function runOrderNotificationE2E(): Promise<void> {
  console.log("=================================================================");
  console.log("🚀 KHỞI ĐỘNG E2E PLAYWRIGHT: NOTIFICATION ĐƠN HÀNG 2 CHIỀU");
  console.log("=================================================================");

  const seed = await prepareDatabase();

  let browser: Browser;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
    console.log("🌐 Đã khởi chạy trình duyệt Microsoft Edge (headless).");
  } catch (err: any) {
    console.warn("⚠️ Không thể mở msedge, chuyển sang Chromium:", err?.message ?? err);
    browser = await chromium.launch({ headless: true });
  }

  const custContext: BrowserContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const adminContext: BrowserContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });

  const custPage: Page = await custContext.newPage();
  const adminPage: Page = await adminContext.newPage();

  let custReloadCount = 0;
  let adminReloadCount = 0;
  custPage.on("framenavigated", (frame) => {
    if (frame === custPage.mainFrame()) custReloadCount += 1;
  });
  adminPage.on("framenavigated", (frame) => {
    if (frame === adminPage.mainFrame()) adminReloadCount += 1;
  });

  try {
    // -------------------------------------------------------------------------
    // Đăng nhập song song 2 ngữ cảnh & chờ Socket.IO kết nối
    // -------------------------------------------------------------------------
    console.log("\n🔑 Đăng nhập Customer (http://localhost:3000/login)...");
    await custPage.goto(`${CLIENT_URL}/login`, { waitUntil: "networkidle" });
    await custPage.fill("input[name='email']", "user@gmail.com");
    await custPage.fill("input[name='password']", "User@123456");
    await custPage.click("button[type='submit']");
    await custPage.waitForFunction(() => Boolean(localStorage.getItem("gd_token")), {
      timeout: 8000,
    });
    await ensureSocketReadyAndRecorded(custPage, "__customerSocket");

    console.log("🔑 Đăng nhập Admin (http://localhost:5173/login)...");
    await adminPage.goto(`${ADMIN_URL}/login`, { waitUntil: "networkidle" });
    await adminPage.fill("input[type='email']", "admin@gmail.com");
    await adminPage.fill("#admin-password", "Admin@123456");
    await adminPage.click("button[type='submit']");
    await adminPage.waitForFunction(
      () =>
        Boolean(
          localStorage.getItem("admin_access_token") ||
            sessionStorage.getItem("admin_access_token"),
        ),
      { timeout: 8000 },
    );
    await adminPage.goto(`${ADMIN_URL}/orders`, { waitUntil: "networkidle" });
    await ensureSocketReadyAndRecorded(adminPage, "__adminSocket");

    // =========================================================================
    // TC-ORD-01: Khách đặt đơn mới -> Admin nhận thông báo tức thì
    // =========================================================================
    console.log("\n-----------------------------------------------------------------");
    console.log("▶️  TC-ORD-01: Khách đặt đơn COD -> Admin nhận Toast + Badge + Table");
    console.log("-----------------------------------------------------------------");

    await custPage.goto(`${CLIENT_URL}/checkout`, { waitUntil: "networkidle" });
    await ensureSocketReadyAndRecorded(custPage, "__customerSocket");
    await custPage.getByText(seed.productName).waitFor({ state: "visible", timeout: 5000 });
    await clearSocketRecorder(adminPage);
    await clearSocketRecorder(custPage);

    const adminBadgeBeforeTC01 = await readBadgeNumber(
      adminPage,
      '[data-testid="admin-notification-badge"]',
    );
    const adminNavBeforeTC01 = adminReloadCount;

    let checkoutHttpResponseAt = 0;
    const checkoutResponsePromise = custPage
      .waitForResponse(
        (res) => res.url().includes("/api/checkout") && res.request().method() === "POST",
        { timeout: 8000 },
      )
      .then((res) => {
        checkoutHttpResponseAt = Date.now();
        return res;
      });

    const t0TC01 = Date.now();
    await custPage.locator("button[type='submit']", { hasText: "Đặt hàng" }).click();

    // Admin chờ Toast đơn mới, Badge +1, và dòng đầu bảng /orders (KHÔNG F5)
    const adminToastLocator = adminPage
      .locator(".fixed.top-4.right-4")
      .getByText(/Đơn hàng mới #DH-/)
      .first();

    const [toastSeenAt, badgeSeenAt, tableSeenAt] = await Promise.all([
      adminToastLocator.waitFor({ state: "visible", timeout: 8000 }).then(() => Date.now()),
      adminPage
        .waitForFunction(
          (expected) => {
            const el = document.querySelector('[data-testid="admin-notification-badge"]');
            return el && el.textContent?.trim() === String(expected);
          },
          adminBadgeBeforeTC01 + 1,
          { timeout: 8000 },
        )
        .then(() => Date.now()),
      adminPage
        .locator("table tbody tr")
        .filter({ hasText: /DH-\d{8}-\d+/ })
        .first()
        .waitFor({ state: "visible", timeout: 8000 })
        .then(() => Date.now()),
      checkoutResponsePromise,
    ]);

    const adminEventsTC01 = await getRecordedSocketEvents(adminPage);
    const notifEventTC01 = adminEventsTC01.find((e) => e.eventName === "notification:new");
    const orderCreatedEventTC01 = adminEventsTC01.find((e) => e.eventName === "order:created");

    // Chụp ảnh Admin ngay khi Toast đang hiển thị
    const ssTC01Admin = await saveScreenshot(adminPage, "TC01_Admin_New_Order_Realtime.png");

    // Lấy orderId & orderNumber từ URL redirect của Khách hàng
    await custPage.waitForURL(/\/payment\/result\?.*id=[a-f0-9]{24}/, { timeout: 8000 });
    const parsedUrl1 = new URL(custPage.url());
    const order1Id = parsedUrl1.searchParams.get("id") || "";
    const order1Number = parsedUrl1.searchParams.get("order") || "";

    await custPage.waitForFunction(
      () => {
        const el = document.querySelector('[data-testid="customer-notification-badge"]');
        return el && Number(el.textContent?.trim() || "0") >= 1;
      },
      { timeout: 5000 },
    );
    const ssTC01Cust = await saveScreenshot(custPage, "TC01_Customer_Order_Placed.png");

    const adminFirstRowText = (await adminPage.locator("table tbody tr").first().textContent()) ?? "";
    const adminBadgeAfterTC01 = await readBadgeNumber(
      adminPage,
      '[data-testid="admin-notification-badge"]',
    );

    const socketToToastMsTC01 = notifEventTC01
      ? Math.max(0, toastSeenAt - notifEventTC01.receivedAt)
      : toastSeenAt - t0TC01;
    const responseToToastMsTC01 = checkoutHttpResponseAt
      ? Math.max(0, toastSeenAt - checkoutHttpResponseAt)
      : toastSeenAt - t0TC01;
    const clickToToastMsTC01 = toastSeenAt - t0TC01;
    const clickToTableMsTC01 = tableSeenAt - t0TC01;
    const adminReloadsTC01 = adminReloadCount - adminNavBeforeTC01;

    const tc01Pass =
      Boolean(order1Id) &&
      Boolean(order1Number) &&
      adminFirstRowText.includes(order1Number) &&
      adminBadgeAfterTC01 === adminBadgeBeforeTC01 + 1 &&
      adminReloadsTC01 === 0 &&
      Boolean(notifEventTC01) &&
      Boolean(orderCreatedEventTC01) &&
      responseToToastMsTC01 < LATENCY_THRESHOLD_MS;

    testResults.push({
      id: "TC-ORD-01",
      name: "Khách đặt đơn mới -> Admin nhận thông báo tức thì",
      description:
        "Khách đặt đơn COD trên /checkout; Admin trên /orders nhận Toast, Badge +1 và bảng tự hiển thị mã đơn mới không cần F5.",
      status: tc01Pass ? "PASS" : "FAIL",
      latencyMs: responseToToastMsTC01,
      thresholdMs: LATENCY_THRESHOLD_MS,
      screenshots: [ssTC01Admin, ssTC01Cust],
      details: {
        orderId: order1Id,
        orderNumber: order1Number,
        adminBadgeBefore: adminBadgeBeforeTC01,
        adminBadgeAfter: adminBadgeAfterTC01,
        adminReloadsDuringTest: adminReloadsTC01,
        clickToToastMs: clickToToastMsTC01,
        clickToBadgeMs: badgeSeenAt - t0TC01,
        clickToTableMs: clickToTableMsTC01,
        responseToToastMs: responseToToastMsTC01,
        socketToToastMs: socketToToastMsTC01,
      },
    });
    console.log(
      `   ${tc01Pass ? "✅ PASS" : "❌ FAIL"} | Order=${order1Number} | response->Toast=${responseToToastMsTC01}ms | click->Toast=${clickToToastMsTC01}ms | click->Table=${clickToTableMsTC01}ms`,
    );

    // =========================================================================
    // TC-ORD-02: Admin đổi trạng thái đơn -> Khách nhận thông báo & UI tự cập nhật
    // =========================================================================
    console.log("\n-----------------------------------------------------------------");
    console.log("▶️  TC-ORD-02: Admin đổi trạng thái (pending -> delivered) -> Khách đồng bộ");
    console.log("-----------------------------------------------------------------");

    await custPage.goto(`${CLIENT_URL}/orders/${order1Id}`, { waitUntil: "networkidle" });
    await ensureSocketReadyAndRecorded(custPage, "__customerSocket");
    await custPage.getByRole("button", { name: "Hủy đơn" }).waitFor({ state: "visible", timeout: 5000 });
    await waitForCustomerToastsClear(custPage);
    await waitForAdminToastsClear(adminPage);

    await adminPage.getByRole("button", { name: `Xem đơn ${order1Number}` }).click();
    await adminPage.waitForURL(new RegExp(`/orders/${order1Id}`), { timeout: 5000 });
    await adminPage.locator("#order-status").waitFor({ state: "visible", timeout: 5000 });

    const custNavBeforeTC02 = custReloadCount;
    const adminNavBeforeTC02 = adminReloadCount;
    let expectedCustBadge = await readBadgeNumber(
      custPage,
      '[data-testid="customer-notification-badge"]',
    );

    const transitions: Array<{
      nextStatus: "confirmed" | "processing" | "shipping" | "delivered";
      adminStatusText: string;
      adminTimelineLabel?: string;
      custToastPattern: RegExp;
      expectedDoneSteps: number;
      expectCancelVisible: boolean;
      expectConfirmDeliveryVisible: boolean;
    }> = [
      {
        nextStatus: "confirmed",
        adminStatusText: "Đã xác nhận",
        adminTimelineLabel: "Xác nhận đơn",
        custToastPattern: new RegExp(`Đơn hàng #${order1Number} đã được xác nhận`),
        expectedDoneSteps: 2,
        expectCancelVisible: true,
        expectConfirmDeliveryVisible: false,
      },
      {
        nextStatus: "processing",
        adminStatusText: "Đang xử lý",
        custToastPattern: new RegExp(`Đơn hàng #${order1Number} đang được đóng gói`),
        expectedDoneSteps: 3,
        expectCancelVisible: false,
        expectConfirmDeliveryVisible: false,
      },
      {
        nextStatus: "shipping",
        adminStatusText: "Đang giao hàng",
        adminTimelineLabel: "Bắt đầu giao hàng",
        custToastPattern: new RegExp(`Đơn hàng #${order1Number} đang được giao`),
        expectedDoneSteps: 4,
        expectCancelVisible: false,
        expectConfirmDeliveryVisible: false,
      },
      {
        nextStatus: "delivered",
        adminStatusText: "Đã giao hàng",
        adminTimelineLabel: "Đã giao hàng",
        custToastPattern: new RegExp(`Đơn hàng #${order1Number} đã giao thành công`),
        expectedDoneSteps: 5,
        expectCancelVisible: false,
        expectConfirmDeliveryVisible: true,
      },
    ];

    const stepMetrics: Array<Record<string, any>> = [];
    const tc02Screenshots: string[] = [];

    for (const step of transitions) {
      await clearSocketRecorder(custPage);
      await adminPage.selectOption("#order-status", step.nextStatus);
      expectedCustBadge += 1;

      let statusApiDoneAt = 0;
      const statusApiPromise = adminPage
        .waitForResponse(
          (res) =>
            res.url().includes(`/api/admin/orders/${order1Id}/status`) &&
            res.request().method() === "PUT",
          { timeout: 8000 },
        )
        .then((res) => {
          statusApiDoneAt = Date.now();
          return res;
        });

      const tStepStart = Date.now();
      await adminPage.getByRole("button", { name: "Lưu trạng thái" }).click();

      const [custToastAt, custBadgeAt, custStepperAt] = await Promise.all([
        custPage
          .getByText(step.custToastPattern)
          .first()
          .waitFor({ state: "visible", timeout: 8000 })
          .then(() => Date.now()),
        custPage
          .waitForFunction(
            (expected) => {
              const el = document.querySelector('[data-testid="customer-notification-badge"]');
              return el && el.textContent?.trim() === String(expected);
            },
            expectedCustBadge,
            { timeout: 8000 },
          )
          .then(() => Date.now()),
        custPage
          .waitForFunction(
            (expectedCount) => document.querySelectorAll("ol.steps li.stepDone").length === expectedCount,
            step.expectedDoneSteps,
            { timeout: 8000 },
          )
          .then(() => Date.now()),
        statusApiPromise,
      ]);

      // Kiểm tra Admin UI: Trạng thái & OrderStatusTimeline tự cập nhật ngay
      await adminPage
        .locator("header")
        .getByText(step.adminStatusText)
        .first()
        .waitFor({ state: "visible", timeout: 5000 });
      if (step.adminTimelineLabel) {
        await adminPage
          .locator("section", { hasText: "Lịch sử đơn hàng" })
          .getByText(step.adminTimelineLabel)
          .first()
          .waitFor({ state: "visible", timeout: 5000 });
      }
      if (step.nextStatus === "delivered") {
        await adminPage
          .getByText("Đã thanh toán")
          .first()
          .waitFor({ state: "visible", timeout: 5000 });
      }

      // Kiểm tra nút thao tác bên Khách hàng
      const cancelBtn = custPage.getByRole("button", { name: "Hủy đơn" });
      const confirmDeliveryBtn = custPage.getByRole("button", { name: "Đã nhận hàng" });
      if (step.expectCancelVisible) {
        await cancelBtn.waitFor({ state: "visible", timeout: 5000 });
      } else {
        await cancelBtn.waitFor({ state: "detached", timeout: 5000 });
      }
      if (step.expectConfirmDeliveryVisible) {
        await confirmDeliveryBtn.waitFor({ state: "visible", timeout: 5000 });
      }

      if (step.nextStatus === "processing") {
        tc02Screenshots.push(
          await saveScreenshot(custPage, "TC02_Customer_Processing_Hide_Cancel.png", true),
        );
      }
      if (step.nextStatus === "delivered") {
        tc02Screenshots.push(
          await saveScreenshot(custPage, "TC02_Customer_Order_Delivered_Realtime.png", true),
        );
        const timelineSection = adminPage.locator("section", { hasText: "Lịch sử đơn hàng" }).first();
        await timelineSection.scrollIntoViewIfNeeded();
        tc02Screenshots.push(
          await saveScreenshot(adminPage, "TC02_Admin_Order_Delivered_Timeline.png"),
        );
      }

      const custEvents = await getRecordedSocketEvents(custPage);
      const notifEv = custEvents.find((e) => e.eventName === "notification:new");
      const statusEv = custEvents.find((e) => e.eventName === "order:status_updated");

      const responseToToastMs = statusApiDoneAt
        ? Math.max(0, custToastAt - statusApiDoneAt)
        : custToastAt - tStepStart;
      const socketToToastMs = notifEv ? Math.max(0, custToastAt - notifEv.receivedAt) : 0;

      stepMetrics.push({
        status: step.nextStatus,
        clickToToastMs: custToastAt - tStepStart,
        clickToBadgeMs: custBadgeAt - tStepStart,
        clickToStepperMs: custStepperAt - tStepStart,
        responseToToastMs,
        socketToToastMs,
        hasNotificationEvent: Boolean(notifEv),
        hasOrderStatusEvent: Boolean(statusEv),
        cancelVisible: await cancelBtn.isVisible().catch(() => false),
        confirmDeliveryVisible: await confirmDeliveryBtn.isVisible().catch(() => false),
      });
    }

    const maxStepLatencyTC02 = Math.max(
      ...stepMetrics.map((m) => m.responseToToastMs as number),
    );
    const custReloadsTC02 = custReloadCount - custNavBeforeTC02;
    const adminReloadsTC02 = adminReloadCount - adminNavBeforeTC02;
    const tc02Pass =
      custReloadsTC02 === 0 &&
      adminReloadsTC02 === 0 &&
      stepMetrics.every((m) => m.hasNotificationEvent && m.hasOrderStatusEvent) &&
      maxStepLatencyTC02 < LATENCY_THRESHOLD_MS;

    testResults.push({
      id: "TC-ORD-02",
      name: "Admin đổi trạng thái đơn -> Khách nhận thông báo & UI tự cập nhật",
      description:
        "Admin chuyển pending -> confirmed -> processing -> shipping -> delivered; Timeline Admin cập nhật ngay, Khách nhận Toast/Badge, Stepper tự nhảy, ẩn 'Hủy đơn' ở processing và hiện 'Đã nhận hàng' ở delivered.",
      status: tc02Pass ? "PASS" : "FAIL",
      latencyMs: maxStepLatencyTC02,
      thresholdMs: LATENCY_THRESHOLD_MS,
      screenshots: tc02Screenshots,
      details: {
        orderId: order1Id,
        orderNumber: order1Number,
        customerReloadsDuringTest: custReloadsTC02,
        adminReloadsDuringTest: adminReloadsTC02,
        finalCustomerBadge: expectedCustBadge,
        steps: stepMetrics,
      },
    });
    console.log(
      `   ${tc02Pass ? "✅ PASS" : "❌ FAIL"} | Max response->Toast=${maxStepLatencyTC02}ms | F5=(cust:${custReloadsTC02}, admin:${adminReloadsTC02})`,
    );

    // =========================================================================
    // TC-ORD-03: Khách bấm "Đã nhận hàng" -> Admin nhận thông báo hoàn tất
    // =========================================================================
    console.log("\n-----------------------------------------------------------------");
    console.log("▶️  TC-ORD-03: Khách bấm 'Đã nhận hàng' -> Admin hoàn thành + thông báo");
    console.log("-----------------------------------------------------------------");

    await waitForAdminToastsClear(adminPage);
    await clearSocketRecorder(adminPage);

    const adminBadgeBeforeTC03 = await readBadgeNumber(
      adminPage,
      '[data-testid="admin-notification-badge"]',
    );
    const adminNavBeforeTC03 = adminReloadCount;
    const custNavBeforeTC03 = custReloadCount;

    let confirmHttpDoneAt = 0;
    const confirmApiPromise = custPage
      .waitForResponse(
        (res) =>
          res.url().includes(`/api/orders/${order1Id}/confirm-delivery`) &&
          res.request().method() === "PUT",
        { timeout: 8000 },
      )
      .then((res) => {
        confirmHttpDoneAt = Date.now();
        return res;
      });

    const t0TC03 = Date.now();
    await custPage.getByRole("button", { name: "Đã nhận hàng" }).click();

    const [adminToastTC03At, adminBadgeTC03At, adminCompletedAt] = await Promise.all([
      adminPage
        .locator(".fixed.top-4.right-4")
        .getByText(new RegExp(`Đơn #${order1Number} đã hoàn tất`))
        .first()
        .waitFor({ state: "visible", timeout: 8000 })
        .then(() => Date.now()),
      adminPage
        .waitForFunction(
          (expected) => {
            const el = document.querySelector('[data-testid="admin-notification-badge"]');
            return el && el.textContent?.trim() === String(expected);
          },
          adminBadgeBeforeTC03 + 1,
          { timeout: 8000 },
        )
        .then(() => Date.now()),
      adminPage
        .locator("header")
        .getByText("Hoàn thành")
        .first()
        .waitFor({ state: "visible", timeout: 8000 })
        .then(() => Date.now()),
      confirmApiPromise,
    ]);

    await adminPage
      .locator("section", { hasText: "Lịch sử đơn hàng" })
      .getByText("Hoàn thành đơn")
      .first()
      .waitFor({ state: "visible", timeout: 5000 });
    await adminPage
      .getByText("Đã thanh toán")
      .first()
      .waitFor({ state: "visible", timeout: 5000 });

    const ssTC03Admin = await saveScreenshot(adminPage, "TC03_Admin_Order_Completed_Realtime.png");

    await custPage
      .waitForFunction(() => document.querySelectorAll("ol.steps li.stepDone").length === 6, {
        timeout: 5000,
      });
    const ssTC03Cust = await saveScreenshot(custPage, "TC03_Customer_Confirmed_Delivery.png", true);

    const adminEventsTC03 = await getRecordedSocketEvents(adminPage);
    const notifEventTC03 = adminEventsTC03.find((e) => e.eventName === "notification:new");
    const statusEventTC03 = adminEventsTC03.find((e) => e.eventName === "order:status_updated");

    const responseToToastMsTC03 = confirmHttpDoneAt
      ? Math.max(0, adminToastTC03At - confirmHttpDoneAt)
      : adminToastTC03At - t0TC03;
    const adminReloadsTC03 = adminReloadCount - adminNavBeforeTC03;
    const custReloadsTC03 = custReloadCount - custNavBeforeTC03;
    const adminBadgeAfterTC03 = await readBadgeNumber(
      adminPage,
      '[data-testid="admin-notification-badge"]',
    );

    const tc03Pass =
      adminReloadsTC03 === 0 &&
      custReloadsTC03 === 0 &&
      adminBadgeAfterTC03 === adminBadgeBeforeTC03 + 1 &&
      Boolean(notifEventTC03) &&
      Boolean(statusEventTC03) &&
      responseToToastMsTC03 < LATENCY_THRESHOLD_MS;

    testResults.push({
      id: "TC-ORD-03",
      name: 'Khách bấm "Đã nhận hàng" -> Admin nhận thông báo hoàn tất',
      description:
        "Khách xác nhận nhận hàng trên /orders/:id; Admin nhận Toast + Badge +1 và trang /orders/:id tự chuyển sang Hoàn thành & Đã thanh toán.",
      status: tc03Pass ? "PASS" : "FAIL",
      latencyMs: responseToToastMsTC03,
      thresholdMs: LATENCY_THRESHOLD_MS,
      screenshots: [ssTC03Admin, ssTC03Cust],
      details: {
        orderId: order1Id,
        orderNumber: order1Number,
        adminBadgeBefore: adminBadgeBeforeTC03,
        adminBadgeAfter: adminBadgeAfterTC03,
        clickToToastMs: adminToastTC03At - t0TC03,
        clickToBadgeMs: adminBadgeTC03At - t0TC03,
        clickToStatusCompleteMs: adminCompletedAt - t0TC03,
        responseToToastMs: responseToToastMsTC03,
        adminReloadsDuringTest: adminReloadsTC03,
      },
    });
    console.log(
      `   ${tc03Pass ? "✅ PASS" : "❌ FAIL"} | response->Toast=${responseToToastMsTC03}ms | click->AdminComplete=${adminCompletedAt - t0TC03}ms`,
    );

    // =========================================================================
    // TC-ORD-04: Khách tự hủy đơn -> Admin nhận thông báo hủy
    // =========================================================================
    console.log("\n-----------------------------------------------------------------");
    console.log("▶️  TC-ORD-04: Khách đặt đơn thứ 2 rồi tự Hủy đơn -> Admin nhận thông báo");
    console.log("-----------------------------------------------------------------");

    await custPage.goto(`${CLIENT_URL}/shop/${seed.productSlug}`, { waitUntil: "networkidle" });
    await ensureSocketReadyAndRecorded(custPage, "__customerSocket");
    await custPage.locator("button", { hasText: /^Thêm vào giỏ$/ }).first().click();
    await custPage.getByText("Đã thêm vào giỏ.").first().waitFor({ state: "visible", timeout: 5000 });

    await custPage.goto(`${CLIENT_URL}/checkout`, { waitUntil: "networkidle" });
    await ensureSocketReadyAndRecorded(custPage, "__customerSocket");
    await custPage.locator("button[type='submit']", { hasText: "Đặt hàng" }).click();
    await custPage.waitForURL(/\/payment\/result\?.*id=[a-f0-9]{24}/, { timeout: 8000 });

    const parsedUrl2 = new URL(custPage.url());
    const order2Id = parsedUrl2.searchParams.get("id") || "";
    const order2Number = parsedUrl2.searchParams.get("order") || "";

    await custPage.goto(`${CLIENT_URL}/orders/${order2Id}`, { waitUntil: "networkidle" });
    await ensureSocketReadyAndRecorded(custPage, "__customerSocket");
    await custPage.getByRole("button", { name: "Hủy đơn" }).waitFor({ state: "visible", timeout: 5000 });

    await adminPage.goto(`${ADMIN_URL}/orders/${order2Id}`, { waitUntil: "networkidle" });
    await ensureSocketReadyAndRecorded(adminPage, "__adminSocket");
    await adminPage.locator("header").getByText("Chờ xác nhận").first().waitFor({ state: "visible", timeout: 5000 });
    await waitForAdminToastsClear(adminPage);
    await clearSocketRecorder(adminPage);

    const adminBadgeBeforeTC04 = await readBadgeNumber(
      adminPage,
      '[data-testid="admin-notification-badge"]',
    );
    const adminNavBeforeTC04 = adminReloadCount;

    let cancelHttpDoneAt = 0;
    const cancelApiPromise = custPage
      .waitForResponse(
        (res) =>
          res.url().includes(`/api/orders/${order2Id}/cancel`) &&
          res.request().method() === "PUT",
        { timeout: 8000 },
      )
      .then((res) => {
        cancelHttpDoneAt = Date.now();
        return res;
      });

    const t0TC04 = Date.now();
    await custPage.getByRole("button", { name: "Hủy đơn" }).click();

    const [adminToastTC04At, adminBadgeTC04At, adminCancelledAt] = await Promise.all([
      adminPage
        .locator(".fixed.top-4.right-4")
        .getByText(new RegExp(`Khách đã hủy đơn #${order2Number}`))
        .first()
        .waitFor({ state: "visible", timeout: 8000 })
        .then(() => Date.now()),
      adminPage
        .waitForFunction(
          (expected) => {
            const el = document.querySelector('[data-testid="admin-notification-badge"]');
            return el && el.textContent?.trim() === String(expected);
          },
          adminBadgeBeforeTC04 + 1,
          { timeout: 8000 },
        )
        .then(() => Date.now()),
      adminPage
        .locator("header")
        .getByText("Đã hủy")
        .first()
        .waitFor({ state: "visible", timeout: 8000 })
        .then(() => Date.now()),
      cancelApiPromise,
    ]);

    await adminPage
      .locator("section", { hasText: "Lịch sử đơn hàng" })
      .getByText("Hủy đơn")
      .first()
      .waitFor({ state: "visible", timeout: 5000 });

    const ssTC04Admin = await saveScreenshot(adminPage, "TC04_Admin_Order_Cancelled_Realtime.png");

    await custPage.getByText("Đã hủy").first().waitFor({ state: "visible", timeout: 5000 });
    await custPage.getByRole("button", { name: "Hủy đơn" }).waitFor({ state: "detached", timeout: 5000 });
    const ssTC04Cust = await saveScreenshot(custPage, "TC04_Customer_Order_Cancelled.png", true);

    const adminEventsTC04 = await getRecordedSocketEvents(adminPage);
    const notifEventTC04 = adminEventsTC04.find((e) => e.eventName === "notification:new");
    const statusEventTC04 = adminEventsTC04.find((e) => e.eventName === "order:status_updated");

    const responseToToastMsTC04 = cancelHttpDoneAt
      ? Math.max(0, adminToastTC04At - cancelHttpDoneAt)
      : adminToastTC04At - t0TC04;
    const adminReloadsTC04 = adminReloadCount - adminNavBeforeTC04;
    const adminBadgeAfterTC04 = await readBadgeNumber(
      adminPage,
      '[data-testid="admin-notification-badge"]',
    );

    const tc04Pass =
      Boolean(order2Id) &&
      adminReloadsTC04 === 0 &&
      adminBadgeAfterTC04 === adminBadgeBeforeTC04 + 1 &&
      Boolean(notifEventTC04) &&
      Boolean(statusEventTC04) &&
      responseToToastMsTC04 < LATENCY_THRESHOLD_MS;

    testResults.push({
      id: "TC-ORD-04",
      name: "Khách tự hủy đơn -> Admin nhận thông báo hủy",
      description:
        "Khách đặt đơn COD thứ 2 và bấm 'Hủy đơn' khi pending; Admin nhận Notification 'Khách đã hủy đơn...' và UI chuyển sang Đã hủy.",
      status: tc04Pass ? "PASS" : "FAIL",
      latencyMs: responseToToastMsTC04,
      thresholdMs: LATENCY_THRESHOLD_MS,
      screenshots: [ssTC04Admin, ssTC04Cust],
      details: {
        orderId: order2Id,
        orderNumber: order2Number,
        adminBadgeBefore: adminBadgeBeforeTC04,
        adminBadgeAfter: adminBadgeAfterTC04,
        clickToToastMs: adminToastTC04At - t0TC04,
        clickToBadgeMs: adminBadgeTC04At - t0TC04,
        clickToCancelledMs: adminCancelledAt - t0TC04,
        responseToToastMs: responseToToastMsTC04,
        adminReloadsDuringTest: adminReloadsTC04,
      },
    });
    console.log(
      `   ${tc04Pass ? "✅ PASS" : "❌ FAIL"} | Order2=${order2Number} | response->Toast=${responseToToastMsTC04}ms`,
    );

    // =========================================================================
    // TC-ORD-05: Deep-link Chuông & Persistence sau F5
    // =========================================================================
    console.log("\n-----------------------------------------------------------------");
    console.log("▶️  TC-ORD-05: Deep-link Chuông Header & Persistence isRead sau F5");
    console.log("-----------------------------------------------------------------");

    await custPage.goto(`${CLIENT_URL}/`, { waitUntil: "networkidle" });
    await ensureSocketReadyAndRecorded(custPage, "__customerSocket");
    await custPage
      .locator('[data-testid="customer-notification-badge"]')
      .waitFor({ state: "visible", timeout: 5000 });

    const unreadBeforeTC05 = await readBadgeNumber(
      custPage,
      '[data-testid="customer-notification-badge"]',
    );

    await custPage.locator('[data-testid="customer-notification-bell"]').click();
    const dropdown = custPage.locator('[data-testid="customer-notification-dropdown"]');
    await dropdown.waitFor({ state: "visible", timeout: 5000 });

    const firstUnreadItem = dropdown
      .locator('[data-testid="customer-notification-item"]', {
        has: custPage.locator('[aria-label="Chưa đọc"]'),
      })
      .first();
    await firstUnreadItem.waitFor({ state: "visible", timeout: 5000 });

    const clickedTitle =
      (await firstUnreadItem.locator('[class*="notifItemTitle"]').textContent())?.trim() ?? "";
    const ssTC05Dropdown = await saveScreenshot(
      custPage,
      "TC05_Customer_Home_Bell_Dropdown.png",
    );

    let clickedNotifId = "";
    const markReadPromise = custPage
      .waitForResponse(
        (res) =>
          res.url().includes("/api/notifications/") &&
          res.url().endsWith("/read") &&
          res.request().method() === "PATCH",
        { timeout: 8000 },
      )
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        clickedNotifId = String(body?.data?.id ?? "");
        return res;
      });

    const t0TC05 = Date.now();
    await firstUnreadItem.click();

    await Promise.all([
      markReadPromise,
      custPage.waitForURL(/\/orders\/[a-f0-9]{24}$/, { timeout: 8000 }),
    ]);
    const tNavTC05 = Date.now();

    const navigatedOrderId = custPage.url().split("/orders/")[1] ?? "";
    const unreadAfterClick = await readBadgeNumber(
      custPage,
      '[data-testid="customer-notification-badge"]',
    );

    // Thực hiện F5 (page.reload) để kiểm tra persistence từ MongoDB
    await custPage.reload({ waitUntil: "networkidle" });
    await ensureSocketReadyAndRecorded(custPage, "__customerSocket");
    await custPage
      .locator('[data-testid="customer-notification-bell"]')
      .waitFor({ state: "visible", timeout: 5000 });

    const unreadAfterReload = await readBadgeNumber(
      custPage,
      '[data-testid="customer-notification-badge"]',
    );

    // Mở lại Chuông để kiểm tra dot "Chưa đọc" đã biến mất trên item vừa bấm
    await custPage.locator('[data-testid="customer-notification-bell"]').click();
    await dropdown.waitFor({ state: "visible", timeout: 5000 });

    const matchedItemAfterReload = dropdown
      .locator('[data-testid="customer-notification-item"]', { hasText: clickedTitle })
      .first();
    await matchedItemAfterReload.waitFor({ state: "visible", timeout: 5000 });
    const unreadDotCountAfterReload = await matchedItemAfterReload
      .locator('[aria-label="Chưa đọc"]')
      .count();

    const ssTC05AfterReload = await saveScreenshot(
      custPage,
      "TC05_Customer_Deeplink_After_F5_Persisted.png",
    );

    const dbNotifRecord = clickedNotifId
      ? await Notification.findById(clickedNotifId).lean()
      : null;

    const tc05Pass =
      unreadBeforeTC05 > 0 &&
      Boolean(clickedTitle) &&
      Boolean(navigatedOrderId) &&
      unreadAfterClick === unreadBeforeTC05 - 1 &&
      unreadAfterReload === unreadBeforeTC05 - 1 &&
      unreadDotCountAfterReload === 0 &&
      Boolean(dbNotifRecord?.isRead) &&
      Boolean(dbNotifRecord?.readAt);

    testResults.push({
      id: "TC-ORD-05",
      name: "Deep-link Chuông & Persistence sau F5",
      description:
        "Khách mở Chuông trên trang chủ /, bấm thông báo chưa đọc -> điều hướng đúng /orders/:id, badge -1, sau F5 trạng thái isRead giữ nguyên từ MongoDB.",
      status: tc05Pass ? "PASS" : "FAIL",
      latencyMs: tNavTC05 - t0TC05,
      thresholdMs: LATENCY_THRESHOLD_MS,
      screenshots: [ssTC05Dropdown, ssTC05AfterReload],
      details: {
        clickedNotificationId: clickedNotifId,
        clickedTitle,
        navigatedUrl: custPage.url(),
        navigatedOrderId,
        unreadBefore: unreadBeforeTC05,
        unreadAfterClick,
        unreadAfterReload,
        unreadDotCountAfterReload,
        dbIsRead: dbNotifRecord?.isRead ?? false,
        dbReadAt: dbNotifRecord?.readAt ?? null,
        clickToNavigationMs: tNavTC05 - t0TC05,
      },
    });
    console.log(
      `   ${tc05Pass ? "✅ PASS" : "❌ FAIL"} | badge: ${unreadBeforeTC05} -> ${unreadAfterClick} -> after F5: ${unreadAfterReload} | db.isRead=${dbNotifRecord?.isRead}`,
    );
  } finally {
    await browser.close().catch(() => {});
    if (mongoose.connection.readyState === 1) {
      await mongoose.disconnect().catch(() => {});
    }
  }

  const totalPassed = testResults.filter((r) => r.status === "PASS").length;
  const passRate = testResults.length
    ? ((totalPassed / testResults.length) * 100).toFixed(1)
    : "0.0";
  const avgLatency = testResults.length
    ? Number(
        (
          testResults.reduce((acc, r) => acc + r.latencyMs, 0) / testResults.length
        ).toFixed(2),
      )
    : 0;

  const summary = {
    executedAt: new Date().toISOString(),
    totalCases: testResults.length,
    passed: totalPassed,
    failed: testResults.length - totalPassed,
    passRate: `${passRate}%`,
    averageLatencyMs: avgLatency,
    latencyThresholdMs: LATENCY_THRESHOLD_MS,
    testResults,
  };

  fs.writeFileSync(REPORT_PATH, JSON.stringify(summary, null, 2), "utf-8");

  console.log("\n=================================================================");
  console.log(`🎉 KẾT QUẢ E2E NOTIFICATION ĐƠN HÀNG: ${totalPassed}/${testResults.length} PASS (${passRate}%)`);
  console.log(`⚡ ĐỘ TRỄ TRUNG BÌNH: ${avgLatency}ms (Ngưỡng: < ${LATENCY_THRESHOLD_MS}ms)`);
  console.log(`📊 Báo cáo JSON: ${REPORT_PATH}`);
  console.log("=================================================================");

  if (totalPassed !== testResults.length || testResults.length !== 5) {
    process.exit(1);
  }
}

runOrderNotificationE2E().catch((err) => {
  console.error("❌ Lỗi nghiêm trọng khi chạy E2E Order Notification:", err);
  process.exit(1);
});
