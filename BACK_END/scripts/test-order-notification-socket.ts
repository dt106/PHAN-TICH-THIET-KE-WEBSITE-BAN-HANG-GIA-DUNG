import path from "path";
import http from "http";
import type { AddressInfo } from "net";
import dotenv from "dotenv";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import { io as ioClient, Socket as ClientSocket } from "socket.io-client";

import app from "../app";
import connectDatabase, { disconnectDatabase } from "../src/config/database";
import { initSocket } from "../src/socket";
import { generateToken } from "../src/utils/jwt";
import {
  Cart,
  Category,
  Notification,
  Order,
  OrderItem,
  Payment,
  Product,
  ProductVariant,
  User,
} from "../src/models";
import * as paymentService from "../src/services/payment.service";
import * as orderService from "../src/services/order.service";

dotenv.config({ path: path.resolve(__dirname, "../.env") });
dotenv.config();

let passed = 0;
let failed = 0;

const expectCase = (name: string, condition: boolean, detail: string): void => {
  if (condition) {
    passed += 1;
    console.log(`PASS | ${name} | ${detail}`);
  } else {
    failed += 1;
    console.error(`FAIL | ${name} | ${detail}`);
  }
};

interface ApiResult {
  status: number;
  json: any;
}

const callApi = async (
  baseUrl: string,
  method: string,
  urlPath: string,
  token?: string,
  body?: Record<string, unknown>
): Promise<ApiResult> => {
  const response = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const json = await response.json().catch(() => ({}));
  return { status: response.status, json };
};

const connectSocketClient = (
  baseUrl: string,
  token: string
): Promise<ClientSocket> => {
  return new Promise((resolve, reject) => {
    const client = ioClient(baseUrl, {
      transports: ["websocket", "polling"],
      reconnection: false,
      timeout: 5000,
      auth: { token },
    });

    const timer = setTimeout(() => {
      client.disconnect();
      reject(new Error("Timeout kết nối Socket Client"));
    }, 5000);

    client.on("connected", () => {
      clearTimeout(timer);
      resolve(client);
    });

    client.on("connect_error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
};

const waitForEvent = <T = any>(
  socket: ClientSocket,
  eventName: string,
  predicate?: (payload: T) => boolean,
  timeoutMs = 3000
): Promise<{ payload: T; elapsedMs: number }> => {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const timer = setTimeout(() => {
      socket.off(eventName, handler);
      reject(new Error(`Timeout chờ event "${eventName}" (${timeoutMs}ms)`));
    }, timeoutMs);

    const handler = (payload: T) => {
      if (!predicate || predicate(payload)) {
        const elapsedMs = Date.now() - startedAt;
        clearTimeout(timer);
        socket.off(eventName, handler);
        resolve({ payload, elapsedMs });
      }
    };

    socket.on(eventName, handler);
  });
};

const run = async (): Promise<void> => {
  const tag = `ORD_NOTIF_${Date.now()}`;
  let httpServer: http.Server | null = null;
  const activeSockets: ClientSocket[] = [];
  const createdUserIds: mongoose.Types.ObjectId[] = [];
  const createdOrderIds: mongoose.Types.ObjectId[] = [];
  let createdCategoryId: mongoose.Types.ObjectId | null = null;
  let createdProductId: mongoose.Types.ObjectId | null = null;
  let createdVariantId: mongoose.Types.ObjectId | null = null;

  try {
    await connectDatabase();

    httpServer = http.createServer(app);
    initSocket(httpServer);

    await new Promise<void>((resolve, reject) => {
      httpServer!.listen(0, "127.0.0.1", () => resolve());
      httpServer!.on("error", reject);
    });

    const address = httpServer.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // 1. Khởi tạo User (Customer + Admin) và sản phẩm test (stockQuantity = 6 -> mua 2 còn 4 <= 5)
    const passwordHash = await bcrypt.hash("TestPass@123", 6);
    const customer = await User.create({
      name: `Khách ${tag}`,
      email: `cust.${Date.now()}@test.local`,
      password: passwordHash,
      phone: "0901112223",
      role: "customer",
      status: "active",
    });
    const admin = await User.create({
      name: `Admin ${tag}`,
      email: `adm.${Date.now()}@test.local`,
      password: passwordHash,
      phone: "0904445556",
      role: "admin",
      status: "active",
    });
    createdUserIds.push(customer._id, admin._id);

    const customerToken = generateToken({
      userId: customer._id.toString(),
      role: "customer",
      name: customer.name,
    });
    const adminToken = generateToken({
      userId: admin._id.toString(),
      role: "admin",
      name: admin.name,
    });

    const category = await Category.create({
      name: `Danh mục ${tag}`,
      slug: `cat-${tag.toLowerCase()}`,
    });
    createdCategoryId = category._id;

    const product = await Product.create({
      categoryId: category._id,
      name: "Nồi chiên không dầu Test",
      slug: `noi-chien-${tag.toLowerCase()}`,
      sku: `SKU-${tag}`,
      basePrice: 1500000,
      isActive: true,
    });
    createdProductId = product._id;

    const variant = await ProductVariant.create({
      productId: product._id,
      sku: `VAR-${tag}`,
      price: 1500000,
      stockQuantity: 6,
      isActive: true,
    });
    createdVariantId = variant._id;

    // 2. Kết nối 2 Socket Clients (Customer + Admin)
    const [socketCustomer, socketAdmin] = await Promise.all([
      connectSocketClient(baseUrl, customerToken),
      connectSocketClient(baseUrl, adminToken),
    ]);
    activeSockets.push(socketCustomer, socketAdmin);

    // =========================================================================
    // TEST 1: Customer placeOrder -> Admin nhận notification:new + order:created + stock warning (< 300ms)
    //         Customer nhận notification:new xác nhận đặt hàng
    // =========================================================================
    await Cart.create({
      userId: customer._id,
      productId: product._id,
      variantId: variant._id,
      quantity: 2,
    });

    const waitAdminOrderNotif = waitForEvent<any>(
      socketAdmin,
      "notification:new",
      (p) => p?.type === "order" && String(p?.title).includes("Đơn hàng mới #")
    );
    const waitAdminStockNotif = waitForEvent<any>(
      socketAdmin,
      "notification:new",
      (p) =>
        p?.type === "stock" &&
        p?.referenceType === "product" &&
        p?.referenceId === product._id.toString()
    );
    const waitAdminOrderCreated = waitForEvent<any>(
      socketAdmin,
      "order:created",
      (p) => p?.customerName === customer.name
    );
    const waitCustomerOrderNotif = waitForEvent<any>(
      socketCustomer,
      "notification:new",
      (p) => p?.type === "order" && String(p?.title).includes("Đặt hàng thành công #")
    );

    const checkoutRes = await callApi(baseUrl, "POST", "/api/checkout", customerToken, {
      paymentMethod: "COD",
      customerName: customer.name,
      customerPhone: "0901112223",
      shippingAddress: "123 Đường Gia Dụng, Quận 1, TP.HCM",
    });

    const order1 = checkoutRes.json?.data?.order;
    const order1Id = String(order1?.id ?? order1?._id ?? "");
    if (mongoose.Types.ObjectId.isValid(order1Id)) {
      createdOrderIds.push(new mongoose.Types.ObjectId(order1Id));
    }

    const [
      adminOrderNotifEv,
      adminStockNotifEv,
      adminOrderCreatedEv,
      customerOrderNotifEv,
    ] = await Promise.all([
      waitAdminOrderNotif,
      waitAdminStockNotif,
      waitAdminOrderCreated,
      waitCustomerOrderNotif,
    ]);

    const dbOrder1Notifs = await Notification.find({
      referenceType: "order",
      referenceId: new mongoose.Types.ObjectId(order1Id),
    }).lean();

    expectCase(
      "placeOrder -> Admin nhận notification:new + order:created + low stock (< 300ms)",
      checkoutRes.status === 201 &&
        Boolean(order1Id) &&
        adminOrderNotifEv.elapsedMs < 300 &&
        adminOrderCreatedEv.elapsedMs < 300 &&
        adminOrderNotifEv.payload?.referenceId === order1Id &&
        adminOrderNotifEv.payload?.actionUrl === `/orders/${order1Id}` &&
        adminOrderNotifEv.payload?.content?.includes("3.000.000đ") &&
        adminOrderCreatedEv.payload?.orderId === order1Id &&
        adminOrderCreatedEv.payload?.orderNumber === order1.orderNumber &&
        adminStockNotifEv.payload?.actionUrl === "/product-variants" &&
        adminStockNotifEv.payload?.content?.includes("chỉ còn 4 sản phẩm"),
      `HTTP=${checkoutRes.status}, adminNotifMs=${adminOrderNotifEv.elapsedMs}, orderCreatedMs=${adminOrderCreatedEv.elapsedMs}`
    );

    expectCase(
      "placeOrder -> Customer nhận notification:new xác nhận đặt hàng & DB-First",
      customerOrderNotifEv.elapsedMs < 300 &&
        customerOrderNotifEv.payload?.senderId === null &&
        customerOrderNotifEv.payload?.senderName === "Hệ thống" &&
        customerOrderNotifEv.payload?.referenceId === order1Id &&
        customerOrderNotifEv.payload?.actionUrl === `/orders/${order1Id}` &&
        dbOrder1Notifs.some((n) => n.userId.toString() === customer._id.toString()) &&
        dbOrder1Notifs.some((n) => n.userId.toString() === admin._id.toString()),
      `custNotifMs=${customerOrderNotifEv.elapsedMs}, dbCount=${dbOrder1Notifs.length}`
    );

    // =========================================================================
    // TEST 2: Admin gọi PUT /api/admin/orders/:id/status -> Customer nhận notification:new + order:status_updated (< 300ms)
    // =========================================================================
    const waitCustConfirmedNotif = waitForEvent<any>(
      socketCustomer,
      "notification:new",
      (p) =>
        p?.referenceId === order1Id &&
        String(p?.title).includes("đã được xác nhận")
    );
    const waitCustConfirmedStatus = waitForEvent<any>(
      socketCustomer,
      "order:status_updated",
      (p) => p?.orderId === order1Id && p?.status === "confirmed"
    );
    const waitAdminConfirmedStatus = waitForEvent<any>(
      socketAdmin,
      "order:status_updated",
      (p) => p?.orderId === order1Id && p?.status === "confirmed"
    );

    const confirmRes = await callApi(
      baseUrl,
      "PUT",
      `/api/admin/orders/${order1Id}/status`,
      adminToken,
      { status: "confirmed" }
    );

    const [custConfNotifEv, custConfStatusEv, adminConfStatusEv] = await Promise.all([
      waitCustConfirmedNotif,
      waitCustConfirmedStatus,
      waitAdminConfirmedStatus,
    ]);

    expectCase(
      "Admin PUT /status (confirmed) -> Customer nhận notification:new + order:status_updated (< 300ms)",
      confirmRes.status === 200 &&
        custConfNotifEv.elapsedMs < 300 &&
        custConfStatusEv.elapsedMs < 300 &&
        custConfNotifEv.payload?.senderId === admin._id.toString() &&
        custConfNotifEv.payload?.senderName === admin.name &&
        custConfNotifEv.payload?.actionUrl === `/orders/${order1Id}` &&
        custConfStatusEv.payload?.previousStatus === "pending" &&
        custConfStatusEv.payload?.actorRole === "admin" &&
        adminConfStatusEv.payload?.status === "confirmed",
      `notifMs=${custConfNotifEv.elapsedMs}, statusMs=${custConfStatusEv.elapsedMs}, sender=${custConfNotifEv.payload?.senderName}`
    );

    // Đưa đơn 1 qua processing -> shipping -> delivered
    for (const nextStatus of ["processing", "shipping", "delivered"] as const) {
      const waitNotif = waitForEvent<any>(
        socketCustomer,
        "notification:new",
        (p) => p?.referenceId === order1Id && p?.type === "order"
      );
      const waitStatus = waitForEvent<any>(
        socketCustomer,
        "order:status_updated",
        (p) => p?.orderId === order1Id && p?.status === nextStatus
      );
      const stepRes = await callApi(
        baseUrl,
        "PUT",
        `/api/admin/orders/${order1Id}/status`,
        adminToken,
        { status: nextStatus }
      );
      const [, statusEv] = await Promise.all([waitNotif, waitStatus]);
      if (nextStatus === "delivered") {
        expectCase(
          "Admin chuyển delivered (COD) -> Customer nhận notification + paymentStatus=paid",
          stepRes.status === 200 &&
            statusEv.payload?.status === "delivered" &&
            statusEv.payload?.paymentStatus === "paid",
          `status=${statusEv.payload?.status}, paymentStatus=${statusEv.payload?.paymentStatus}`
        );
      }
    }

    // =========================================================================
    // TEST 3: Customer confirmDeliveryByCustomer -> Admin nhận notification:new + order:status_updated
    // =========================================================================
    const waitAdminCompletedNotif = waitForEvent<any>(
      socketAdmin,
      "notification:new",
      (p) =>
        p?.referenceId === order1Id &&
        p?.type === "order" &&
        String(p?.title).includes("đã hoàn tất")
    );
    const waitAdminCompletedStatus = waitForEvent<any>(
      socketAdmin,
      "order:status_updated",
      (p) => p?.orderId === order1Id && p?.status === "completed"
    );

    const confirmDeliveryRes = await callApi(
      baseUrl,
      "PUT",
      `/api/orders/${order1Id}/confirm-delivery`,
      customerToken
    );

    const [adminCompNotifEv, adminCompStatusEv] = await Promise.all([
      waitAdminCompletedNotif,
      waitAdminCompletedStatus,
    ]);

    expectCase(
      "confirmDeliveryByCustomer -> Admin nhận notification:new + order:status_updated",
      confirmDeliveryRes.status === 200 &&
        adminCompNotifEv.elapsedMs < 300 &&
        adminCompStatusEv.elapsedMs < 300 &&
        adminCompNotifEv.payload?.senderId === customer._id.toString() &&
        adminCompNotifEv.payload?.actionUrl === `/orders/${order1Id}` &&
        adminCompStatusEv.payload?.previousStatus === "delivered" &&
        adminCompStatusEv.payload?.actorRole === "customer",
      `notifMs=${adminCompNotifEv.elapsedMs}, statusMs=${adminCompStatusEv.elapsedMs}, title="${adminCompNotifEv.payload?.title}"`
    );

    // =========================================================================
    // TEST 4: Customer cancelMyOrder -> Admin nhận notification:new + order:status_updated
    // =========================================================================
    await Cart.create({
      userId: customer._id,
      productId: product._id,
      variantId: variant._id,
      quantity: 1,
    });

    const waitOrder2Created = waitForEvent<any>(
      socketAdmin,
      "order:created",
      (p) => p?.customerName === customer.name
    );
    const checkout2Res = await callApi(baseUrl, "POST", "/api/checkout", customerToken, {
      paymentMethod: "COD",
      customerName: customer.name,
      customerPhone: "0901112223",
      shippingAddress: "456 Đường Gia Dụng, Quận 3, TP.HCM",
    });
    const order2 = checkout2Res.json?.data?.order;
    const order2Id = String(order2?.id ?? order2?._id ?? "");
    if (mongoose.Types.ObjectId.isValid(order2Id)) {
      createdOrderIds.push(new mongoose.Types.ObjectId(order2Id));
    }
    await waitOrder2Created;

    const waitAdminCancelNotif = waitForEvent<any>(
      socketAdmin,
      "notification:new",
      (p) =>
        p?.referenceId === order2Id &&
        p?.type === "order" &&
        String(p?.title).includes("Khách đã hủy đơn #")
    );
    const waitAdminCancelStatus = waitForEvent<any>(
      socketAdmin,
      "order:status_updated",
      (p) => p?.orderId === order2Id && p?.status === "cancelled"
    );

    const cancelRes = await callApi(
      baseUrl,
      "PUT",
      `/api/orders/${order2Id}/cancel`,
      customerToken
    );

    const [adminCancelNotifEv, adminCancelStatusEv] = await Promise.all([
      waitAdminCancelNotif,
      waitAdminCancelStatus,
    ]);

    expectCase(
      "cancelMyOrder -> Admin nhận notification:new + order:status_updated",
      cancelRes.status === 200 &&
        adminCancelNotifEv.elapsedMs < 300 &&
        adminCancelStatusEv.elapsedMs < 300 &&
        adminCancelNotifEv.payload?.senderId === customer._id.toString() &&
        adminCancelNotifEv.payload?.actionUrl === `/orders/${order2Id}` &&
        adminCancelStatusEv.payload?.previousStatus === "pending" &&
        adminCancelStatusEv.payload?.actorRole === "customer",
      `notifMs=${adminCancelNotifEv.elapsedMs}, statusMs=${adminCancelStatusEv.elapsedMs}, title="${adminCancelNotifEv.payload?.title}"`
    );

    // =========================================================================
    // TEST 5: Payment gateway callback + refundPaymentAdmin + null userId safety
    // =========================================================================
    const onlineOrder = await Order.create({
      orderNumber: `DH-PAY-${Date.now()}`,
      userId: customer._id,
      customerName: customer.name,
      customerEmail: customer.email,
      customerPhone: "0901112223",
      shippingAddress: "789 Đường Thanh Toán",
      subtotal: 1500000,
      discountAmount: 0,
      shippingFee: 0,
      taxAmount: 0,
      totalAmount: 1500000,
      paymentMethod: "MOMO",
      paymentStatus: "pending",
      status: "pending",
    });
    createdOrderIds.push(onlineOrder._id);
    const onlineOrderId = onlineOrder._id.toString();

    const waitCustPayNotif = waitForEvent<any>(
      socketCustomer,
      "notification:new",
      (p) => p?.referenceId === onlineOrderId && p?.type === "payment"
    );
    const waitAdminPayNotif = waitForEvent<any>(
      socketAdmin,
      "notification:new",
      (p) => p?.referenceId === onlineOrderId && p?.type === "payment"
    );
    const waitCustPayStatus = waitForEvent<any>(
      socketCustomer,
      "order:status_updated",
      (p) => p?.orderId === onlineOrderId && p?.paymentStatus === "paid"
    );

    const gatewayRes = await paymentService.applyGatewayResult({
      gateway: "MOMO",
      transactionCode: `MOMO-TX-${Date.now()}`,
      orderNumber: onlineOrder.orderNumber,
      amount: 1500000,
      success: true,
      message: "Success",
      rawPayload: { resultCode: 0 },
    });

    const [custPayNotifEv, adminPayNotifEv, custPayStatusEv] = await Promise.all([
      waitCustPayNotif,
      waitAdminPayNotif,
      waitCustPayStatus,
    ]);

    expectCase(
      "applyGatewayResult -> Customer & Admin nhận notification payment + order:status_updated (system)",
      !gatewayRes.alreadyProcessed &&
        custPayNotifEv.payload?.type === "payment" &&
        adminPayNotifEv.payload?.type === "payment" &&
        custPayStatusEv.payload?.actorRole === "system" &&
        custPayStatusEv.payload?.paymentStatus === "paid",
      `custTitle="${custPayNotifEv.payload?.title}", adminTitle="${adminPayNotifEv.payload?.title}"`
    );

    const waitCustRefundNotif = waitForEvent<any>(
      socketCustomer,
      "notification:new",
      (p) =>
        p?.referenceId === onlineOrderId &&
        p?.type === "payment" &&
        String(p?.title).includes("Đã hoàn tiền")
    );
    const waitCustRefundStatus = waitForEvent<any>(
      socketCustomer,
      "order:status_updated",
      (p) => p?.orderId === onlineOrderId && p?.paymentStatus === "refunded"
    );

    const refundRes = await callApi(
      baseUrl,
      "POST",
      `/api/admin/payments/${gatewayRes.payment._id.toString()}/refund`,
      adminToken,
      { reason: "Khách yêu cầu hủy trước khi giao" }
    );

    const [custRefundNotifEv, custRefundStatusEv] = await Promise.all([
      waitCustRefundNotif,
      waitCustRefundStatus,
    ]);

    expectCase(
      "refundPaymentAdmin -> Customer nhận notification hoàn tiền (sender=admin) + order:status_updated",
      refundRes.status === 200 &&
        custRefundNotifEv.payload?.senderId === admin._id.toString() &&
        custRefundNotifEv.payload?.senderName === admin.name &&
        custRefundNotifEv.payload?.content?.includes("1.500.000đ") &&
        custRefundStatusEv.payload?.paymentStatus === "refunded" &&
        custRefundStatusEv.payload?.actorRole === "admin",
      `HTTP=${refundRes.status}, title="${custRefundNotifEv.payload?.title}"`
    );

    // Admin hủy đơn đã thanh toán (paid) -> bắn cả notification order + notification payment hoàn tiền
    const paidCancelOrder = await Order.create({
      orderNumber: `DH-PAIDCXL-${Date.now()}`,
      userId: customer._id,
      customerName: customer.name,
      customerEmail: customer.email,
      customerPhone: "0901112223",
      shippingAddress: "790 Đường Thanh Toán",
      subtotal: 900000,
      discountAmount: 0,
      shippingFee: 0,
      taxAmount: 0,
      totalAmount: 900000,
      paymentMethod: "MOMO",
      paymentStatus: "paid",
      status: "confirmed",
    });
    createdOrderIds.push(paidCancelOrder._id);
    await Payment.create({
      orderId: paidCancelOrder._id,
      paymentMethod: "MOMO",
      transactionCode: `MOMO-PAIDCXL-${Date.now()}`,
      amount: 900000,
      status: "paid",
      paidAt: new Date(),
    });
    const paidCancelOrderId = paidCancelOrder._id.toString();

    const waitCancelOrderNotif = waitForEvent<any>(
      socketCustomer,
      "notification:new",
      (p) =>
        p?.referenceId === paidCancelOrderId &&
        p?.type === "order" &&
        String(p?.title).includes("đã bị hủy")
    );
    const waitCancelRefundNotif = waitForEvent<any>(
      socketCustomer,
      "notification:new",
      (p) =>
        p?.referenceId === paidCancelOrderId &&
        p?.type === "payment" &&
        String(p?.title).includes("Đã hoàn tiền")
    );
    const waitCancelPaidStatus = waitForEvent<any>(
      socketCustomer,
      "order:status_updated",
      (p) =>
        p?.orderId === paidCancelOrderId &&
        p?.status === "cancelled" &&
        p?.paymentStatus === "refunded"
    );

    const paidCancelRes = await callApi(
      baseUrl,
      "PUT",
      `/api/admin/orders/${paidCancelOrderId}/status`,
      adminToken,
      { status: "cancelled" }
    );

    const [cancelOrdNotifEv, cancelRefNotifEv, cancelPaidStatusEv] = await Promise.all([
      waitCancelOrderNotif,
      waitCancelRefundNotif,
      waitCancelPaidStatus,
    ]);

    expectCase(
      "Admin hủy đơn đã paid -> Customer nhận 2 notification (order + payment refund)",
      paidCancelRes.status === 200 &&
        cancelOrdNotifEv.payload?.type === "order" &&
        cancelRefNotifEv.payload?.type === "payment" &&
        cancelRefNotifEv.payload?.content?.includes("900.000đ") &&
        cancelPaidStatusEv.payload?.paymentStatus === "refunded",
      `HTTP=${paidCancelRes.status}, orderTitle="${cancelOrdNotifEv.payload?.title}", refundTitle="${cancelRefNotifEv.payload?.title}"`
    );

    // Kiểm tra đơn có userId = null không bị lỗi khi đổi trạng thái
    const guestOrder = await Order.create({
      orderNumber: `DH-GUEST-${Date.now()}`,
      userId: null,
      customerName: "Khách vãng lai",
      customerEmail: "guest@test.local",
      customerPhone: "0909998887",
      shippingAddress: "100 Đường Khách Lẻ",
      subtotal: 500000,
      discountAmount: 0,
      shippingFee: 0,
      taxAmount: 0,
      totalAmount: 500000,
      paymentMethod: "COD",
      paymentStatus: "pending",
      status: "pending",
    });
    createdOrderIds.push(guestOrder._id);

    const updatedGuestOrder = await orderService.updateOrderStatusAdmin(
      guestOrder._id.toString(),
      "confirmed",
      admin._id.toString()
    );
    const guestNotifCount = await Notification.countDocuments({
      referenceType: "order",
      referenceId: guestOrder._id,
    });

    expectCase(
      "order.userId = null không gọi notifyUser và không làm lỗi luồng chính",
      updatedGuestOrder.status === "confirmed" && guestNotifCount === 0,
      `status=${updatedGuestOrder.status}, notifCount=${guestNotifCount}`
    );
  } finally {
    for (const sock of activeSockets) {
      try {
        sock.disconnect();
      } catch {
        // ignore
      }
    }

    if (mongoose.connection.readyState === 1) {
      if (createdOrderIds.length > 0) {
        await Notification.deleteMany({
          referenceType: "order",
          referenceId: { $in: createdOrderIds },
        }).catch(() => {});
        await Payment.deleteMany({ orderId: { $in: createdOrderIds } }).catch(() => {});
        await OrderItem.deleteMany({ orderId: { $in: createdOrderIds } }).catch(() => {});
        await Order.deleteMany({ _id: { $in: createdOrderIds } }).catch(() => {});
      }
      if (createdProductId) {
        await Notification.deleteMany({
          referenceType: "product",
          referenceId: createdProductId,
        }).catch(() => {});
      }
      if (createdUserIds.length > 0) {
        await Notification.deleteMany({
          $or: [
            { userId: { $in: createdUserIds } },
            { senderId: { $in: createdUserIds } },
          ],
        }).catch(() => {});
        await Cart.deleteMany({ userId: { $in: createdUserIds } }).catch(() => {});
        await User.deleteMany({ _id: { $in: createdUserIds } }).catch(() => {});
      }
      if (createdVariantId) {
        await ProductVariant.deleteOne({ _id: createdVariantId }).catch(() => {});
      }
      if (createdProductId) {
        await Product.deleteOne({ _id: createdProductId }).catch(() => {});
      }
      if (createdCategoryId) {
        await Category.deleteOne({ _id: createdCategoryId }).catch(() => {});
      }
    }

    if (httpServer) {
      await new Promise<void>((resolve) => {
        httpServer!.close(() => resolve());
      });
    }

    await disconnectDatabase().catch(() => {});
  }

  console.log(
    `\nTỔNG KẾT TEST ORDER NOTIFICATION SOCKET: PASS=${passed} | FAIL=${failed}`
  );
  process.exit(failed > 0 ? 1 : 0);
};

run().catch((err) => {
  console.error("Lỗi chạy test-order-notification-socket:", err);
  process.exit(1);
});
