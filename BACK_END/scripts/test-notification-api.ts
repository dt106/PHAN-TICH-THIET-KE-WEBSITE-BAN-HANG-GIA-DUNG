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
import {
  emitNotificationToUser,
  emitOrderCreatedToAdmins,
  emitOrderStatusUpdated,
} from "../src/socket/socketEmitter";
import { generateToken } from "../src/utils/jwt";
import { Notification, User } from "../src/models";
import * as notificationService from "../src/services/notification.service";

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
  token?: string
): Promise<ApiResult> => {
  const response = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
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
): Promise<T> => {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, handler);
      reject(new Error(`Timeout chờ event "${eventName}"`));
    }, timeoutMs);

    const handler = (payload: T) => {
      if (!predicate || predicate(payload)) {
        clearTimeout(timer);
        socket.off(eventName, handler);
        resolve(payload);
      }
    };

    socket.on(eventName, handler);
  });
};

const run = async (): Promise<void> => {
  const testRunTag = `NOTIF_TEST_${Date.now()}`;
  let httpServer: http.Server | null = null;
  const activeSockets: ClientSocket[] = [];
  const createdUserIds: mongoose.Types.ObjectId[] = [];
  const createdNotificationIds: mongoose.Types.ObjectId[] = [];

  try {
    // 1. Fail-safe check trước khi initSocket
    const failSafeNotif = emitNotificationToUser("user-temp", { id: "1" });
    const failSafeOrderCreated = emitOrderCreatedToAdmins({ orderId: "1" });
    const failSafeOrderStatus = emitOrderStatusUpdated("user-temp", {
      orderId: "1",
      orderNumber: "DH-001",
      status: "confirmed",
      paymentStatus: "pending",
      updatedAt: new Date().toISOString(),
      actorRole: "admin",
    });
    expectCase(
      "SocketEmitter fail-safe khi chưa initSocket",
      failSafeNotif === false &&
        failSafeOrderCreated === false &&
        failSafeOrderStatus === false,
      `notif=${failSafeNotif}, orderCreated=${failSafeOrderCreated}, orderStatus=${failSafeOrderStatus}`
    );

    // 2. Kết nối DB + khởi tạo HTTP/Socket Server ephemeral
    await connectDatabase();

    httpServer = http.createServer(app);
    initSocket(httpServer);

    await new Promise<void>((resolve, reject) => {
      httpServer!.listen(0, "127.0.0.1", () => resolve());
      httpServer!.on("error", reject);
    });

    const address = httpServer.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${address.port}`;

    // 3. Tạo dữ liệu user test
    const passwordHash = await bcrypt.hash("TestPass@123", 6);
    const customerA = await User.create({
      name: `Customer A ${testRunTag}`,
      email: `customera.${Date.now()}@test.local`,
      password: passwordHash,
      role: "customer",
      status: "active",
    });
    const customerB = await User.create({
      name: `Customer B ${testRunTag}`,
      email: `customerb.${Date.now()}@test.local`,
      password: passwordHash,
      role: "customer",
      status: "active",
    });
    const adminUser = await User.create({
      name: `Admin ${testRunTag}`,
      email: `admin.${Date.now()}@test.local`,
      password: passwordHash,
      role: "admin",
      status: "active",
    });
    createdUserIds.push(customerA._id, customerB._id, adminUser._id);

    const tokenA = generateToken({
      userId: customerA._id.toString(),
      role: "customer",
      name: customerA.name,
    });
    const tokenB = generateToken({
      userId: customerB._id.toString(),
      role: "customer",
      name: customerB.name,
    });
    const adminToken = generateToken({
      userId: adminUser._id.toString(),
      role: "admin",
      name: adminUser.name,
    });

    // 4. Chưa đăng nhập bị 401
    const unauthList = await callApi(baseUrl, "GET", "/api/notifications");
    const unauthCount = await callApi(
      baseUrl,
      "GET",
      "/api/notifications/unread-count"
    );
    const unauthAdmin = await callApi(
      baseUrl,
      "GET",
      "/api/admin/notifications"
    );
    expectCase(
      "Chưa đăng nhập bị 401",
      unauthList.status === 401 &&
        unauthCount.status === 401 &&
        unauthAdmin.status === 401,
      `list=${unauthList.status}, count=${unauthCount.status}, admin=${unauthAdmin.status}`
    );

    // 5. Kết nối Socket client cho Customer A và Admin
    const socketA = await connectSocketClient(baseUrl, tokenA);
    const socketAdmin = await connectSocketClient(baseUrl, adminToken);
    activeSockets.push(socketA, socketAdmin);

    // 5a. notifyUser (senderId = null -> "Hệ thống") + nhận notification:new qua socket
    const waitNotif1 = waitForEvent<any>(
      socketA,
      "notification:new",
      (p) => p?.title === `[${testRunTag}] Đặt hàng thành công`
    );
    const notifA1 = await notificationService.notifyUser({
      userId: customerA._id.toString(),
      senderId: null,
      type: "order",
      title: `[${testRunTag}] Đặt hàng thành công`,
      content: "Đơn hàng #DH-1001 đã được ghi nhận.",
      referenceType: "order",
      actionUrl: "/orders/1001",
    });
    const socketPayload1 = await waitNotif1;
    createdNotificationIds.push(new mongoose.Types.ObjectId(notifA1.id));

    expectCase(
      "notifyUser (system) lưu DB + phát socket notification:new",
      notifA1.senderId === null &&
        notifA1.senderName === "Hệ thống" &&
        notifA1.isRead === false &&
        socketPayload1.id === notifA1.id &&
        socketPayload1.senderName === "Hệ thống",
      `id=${notifA1.id}, senderName=${notifA1.senderName}`
    );

    // 5b. notifyUser (có senderId) -> populate senderName
    const notifA2 = await notificationService.notifyUser({
      userId: customerA._id.toString(),
      senderId: adminUser._id.toString(),
      type: "order",
      title: `[${testRunTag}] Đơn hàng đã xác nhận`,
      content: "Cửa hàng đã xác nhận đơn hàng.",
      referenceType: "order",
      actionUrl: "/orders/1001",
    });
    createdNotificationIds.push(new mongoose.Types.ObjectId(notifA2.id));

    const notifA3 = await notificationService.notifyUser({
      userId: customerA._id.toString(),
      senderId: null,
      type: "payment",
      title: `[${testRunTag}] Thanh toán MOMO thành công`,
      content: "Giao dịch đã hoàn tất.",
      referenceType: "order",
      actionUrl: "/orders/1001",
    });
    createdNotificationIds.push(new mongoose.Types.ObjectId(notifA3.id));

    const notifB1 = await notificationService.notifyUser({
      userId: customerB._id.toString(),
      senderId: null,
      type: "order",
      title: `[${testRunTag}] Thông báo của Customer B`,
      content: "Nội dung riêng của B.",
    });
    createdNotificationIds.push(new mongoose.Types.ObjectId(notifB1.id));

    expectCase(
      "notifyUser (có senderId) trả đúng senderName",
      notifA2.senderId === adminUser._id.toString() &&
        notifA2.senderName === adminUser.name,
      `senderId=${notifA2.senderId}, senderName=${notifA2.senderName}`
    );

    // 5c. notifyAdmins + emitOrderCreatedToAdmins + emitOrderStatusUpdated
    const waitAdminNotif = waitForEvent<any>(
      socketAdmin,
      "notification:new",
      (p) => p?.title === `[${testRunTag}] Đơn hàng mới #DH-1001`
    );
    const adminNotifs = await notificationService.notifyAdmins({
      senderId: customerA._id.toString(),
      type: "order",
      title: `[${testRunTag}] Đơn hàng mới #DH-1001`,
      content: `${customerA.name} vừa đặt đơn mới.`,
      referenceType: "order",
      actionUrl: "/orders/1001",
    });
    for (const item of adminNotifs) {
      createdNotificationIds.push(new mongoose.Types.ObjectId(item.id));
    }
    const adminSocketNotif = await waitAdminNotif;
    const myAdminNotif = adminNotifs.find(
      (n) => n.userId === adminUser._id.toString()
    );

    expectCase(
      "notifyAdmins tạo bản ghi riêng từng Admin + emit notification:new",
      Boolean(myAdminNotif) &&
        myAdminNotif?.senderName === customerA.name &&
        adminSocketNotif.id === myAdminNotif?.id,
      `adminsNotified=${adminNotifs.length}, adminNotifId=${myAdminNotif?.id}`
    );

    const waitOrderCreated = waitForEvent<any>(
      socketAdmin,
      "order:created",
      (p) => p?.orderNumber === "DH-1001"
    );
    const emittedCreated = emitOrderCreatedToAdmins({
      orderId: "1001",
      orderNumber: "DH-1001",
      status: "pending",
      totalAmount: 500000,
    });
    const orderCreatedPayload = await waitOrderCreated;

    const waitStatusAdmin = waitForEvent<any>(
      socketAdmin,
      "order:status_updated",
      (p) => p?.orderId === "1001" && p?.status === "confirmed"
    );
    const waitStatusCustomer = waitForEvent<any>(
      socketA,
      "order:status_updated",
      (p) => p?.orderId === "1001" && p?.status === "confirmed"
    );
    const emittedStatus = emitOrderStatusUpdated(customerA._id.toString(), {
      orderId: "1001",
      orderNumber: "DH-1001",
      status: "confirmed",
      previousStatus: "pending",
      paymentStatus: "pending",
      updatedAt: new Date().toISOString(),
      actorRole: "admin",
    });
    const [statusAdminPayload, statusCustomerPayload] = await Promise.all([
      waitStatusAdmin,
      waitStatusCustomer,
    ]);

    expectCase(
      "emitOrderCreatedToAdmins & emitOrderStatusUpdated phát đúng room",
      emittedCreated &&
        emittedStatus &&
        orderCreatedPayload?.orderNumber === "DH-1001" &&
        statusAdminPayload?.status === "confirmed" &&
        statusCustomerPayload?.status === "confirmed",
      `orderCreated=${orderCreatedPayload?.orderNumber}, status=${statusCustomerPayload?.status}`
    );

    // 6. Customer A lấy danh sách & unreadCount
    const unreadRes = await callApi(
      baseUrl,
      "GET",
      "/api/notifications/unread-count",
      tokenA
    );
    const listRes = await callApi(
      baseUrl,
      "GET",
      "/api/notifications?page=1&limit=2",
      tokenA
    );
    const filterPaymentRes = await callApi(
      baseUrl,
      "GET",
      "/api/notifications?type=payment&isRead=false&search=MOMO",
      tokenA
    );
    const badQueryRes = await callApi(
      baseUrl,
      "GET",
      "/api/notifications?type=unknown_type",
      tokenA
    );

    expectCase(
      "Customer lấy danh sách, lọc & unreadCount",
      unreadRes.status === 200 &&
        unreadRes.json?.data?.unreadCount === 3 &&
        listRes.status === 200 &&
        listRes.json?.data?.length === 2 &&
        listRes.json?.pagination?.total === 3 &&
        listRes.json?.pagination?.totalPages === 2 &&
        listRes.json?.unreadCount === 3 &&
        filterPaymentRes.status === 200 &&
        filterPaymentRes.json?.data?.length === 1 &&
        filterPaymentRes.json?.data?.[0]?.id === notifA3.id &&
        badQueryRes.status === 400,
      `unread=${unreadRes.json?.data?.unreadCount}, page1Len=${listRes.json?.data?.length}, filterLen=${filterPaymentRes.json?.data?.length}, badQuery=${badQueryRes.status}`
    );

    // 7. PATCH /:id/read giảm unreadCount
    const readOneRes = await callApi(
      baseUrl,
      "PATCH",
      `/api/notifications/${notifA1.id}/read`,
      tokenA
    );
    const readAgainRes = await callApi(
      baseUrl,
      "PATCH",
      `/api/notifications/${notifA1.id}/read`,
      tokenA
    );
    const invalidIdRes = await callApi(
      baseUrl,
      "PATCH",
      "/api/notifications/invalid-id/read",
      tokenA
    );
    expectCase(
      "PATCH /:id/read cập nhật isRead, readAt và giảm unreadCount",
      readOneRes.status === 200 &&
        readOneRes.json?.data?.isRead === true &&
        Boolean(readOneRes.json?.data?.readAt) &&
        readOneRes.json?.unreadCount === 2 &&
        readAgainRes.status === 200 &&
        readAgainRes.json?.data?.readAt === readOneRes.json?.data?.readAt &&
        readAgainRes.json?.unreadCount === 2 &&
        invalidIdRes.status === 400,
      `unreadAfter=${readOneRes.json?.unreadCount}, invalidId=${invalidIdRes.status}`
    );

    // 8. IDOR: Customer B đọc/xóa thông báo của Customer A bị 404
    const idorReadRes = await callApi(
      baseUrl,
      "PATCH",
      `/api/notifications/${notifA2.id}/read`,
      tokenB
    );
    const idorDeleteRes = await callApi(
      baseUrl,
      "DELETE",
      `/api/notifications/${notifA2.id}`,
      tokenB
    );
    const checkAUnreadAfterIdor = await callApi(
      baseUrl,
      "GET",
      "/api/notifications/unread-count",
      tokenA
    );
    expectCase(
      "IDOR: Customer B đọc/xóa thông báo của Customer A bị 404",
      idorReadRes.status === 404 &&
        idorDeleteRes.status === 404 &&
        checkAUnreadAfterIdor.json?.data?.unreadCount === 2,
      `idorRead=${idorReadRes.status}, idorDelete=${idorDeleteRes.status}, aUnread=${checkAUnreadAfterIdor.json?.data?.unreadCount}`
    );

    // 9. PATCH /read-all
    const readAllRes = await callApi(
      baseUrl,
      "PATCH",
      "/api/notifications/read-all",
      tokenA
    );
    const bUnreadRes = await callApi(
      baseUrl,
      "GET",
      "/api/notifications/unread-count",
      tokenB
    );
    expectCase(
      "PATCH /read-all đánh dấu tất cả của Customer A, không ảnh hưởng Customer B",
      readAllRes.status === 200 &&
        readAllRes.json?.data?.modifiedCount === 2 &&
        readAllRes.json?.unreadCount === 0 &&
        bUnreadRes.json?.data?.unreadCount === 1,
      `modifiedCount=${readAllRes.json?.data?.modifiedCount}, aUnread=${readAllRes.json?.unreadCount}, bUnread=${bUnreadRes.json?.data?.unreadCount}`
    );

    // 10. DELETE /clear-read & DELETE /:id
    const notifA4 = await notificationService.notifyUser({
      userId: customerA._id.toString(),
      senderId: null,
      type: "promotion",
      title: `[${testRunTag}] Khuyến mãi mới`,
    });
    createdNotificationIds.push(new mongoose.Types.ObjectId(notifA4.id));

    const clearReadRes = await callApi(
      baseUrl,
      "DELETE",
      "/api/notifications/clear-read",
      tokenA
    );
    const deleteOneRes = await callApi(
      baseUrl,
      "DELETE",
      `/api/notifications/${notifA4.id}`,
      tokenA
    );
    const deleteAgainRes = await callApi(
      baseUrl,
      "DELETE",
      `/api/notifications/${notifA4.id}`,
      tokenA
    );
    expectCase(
      "DELETE /clear-read và DELETE /:id hoạt động đúng",
      clearReadRes.status === 200 &&
        clearReadRes.json?.data?.deletedCount === 3 &&
        clearReadRes.json?.unreadCount === 1 &&
        deleteOneRes.status === 200 &&
        deleteOneRes.json?.data?.id === notifA4.id &&
        deleteOneRes.json?.unreadCount === 0 &&
        deleteAgainRes.status === 404,
      `cleared=${clearReadRes.json?.data?.deletedCount}, remainingUnread=${clearReadRes.json?.unreadCount}, delAgain=${deleteAgainRes.status}`
    );

    // 11. Admin endpoint & RBAC (Customer bị 403, Admin thành công)
    const customerForbiddenList = await callApi(
      baseUrl,
      "GET",
      "/api/admin/notifications",
      tokenA
    );
    const customerForbiddenCount = await callApi(
      baseUrl,
      "GET",
      "/api/admin/notifications/unread-count",
      tokenA
    );
    const adminListRes = await callApi(
      baseUrl,
      "GET",
      "/api/admin/notifications",
      adminToken
    );
    const adminCountRes = await callApi(
      baseUrl,
      "GET",
      "/api/admin/notifications/unread-count",
      adminToken
    );
    const adminReadRes = await callApi(
      baseUrl,
      "PATCH",
      `/api/admin/notifications/${myAdminNotif!.id}/read`,
      adminToken
    );
    const adminClearRes = await callApi(
      baseUrl,
      "DELETE",
      "/api/admin/notifications/clear-read",
      adminToken
    );

    expectCase(
      "RBAC & API Admin /api/admin/notifications",
      customerForbiddenList.status === 403 &&
        customerForbiddenCount.status === 403 &&
        adminListRes.status === 200 &&
        adminListRes.json?.data?.some((n: any) => n.id === myAdminNotif!.id) &&
        adminCountRes.status === 200 &&
        adminCountRes.json?.data?.unreadCount >= 1 &&
        adminReadRes.status === 200 &&
        adminReadRes.json?.data?.isRead === true &&
        adminClearRes.status === 200 &&
        adminClearRes.json?.data?.deletedCount >= 1,
      `cust403=${customerForbiddenList.status}/${customerForbiddenCount.status}, adminList=${adminListRes.status}, adminRead=${adminReadRes.status}, adminClear=${adminClearRes.status}`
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
      if (createdNotificationIds.length > 0) {
        await Notification.deleteMany({
          _id: { $in: createdNotificationIds },
        }).catch(() => {});
      }
      if (createdUserIds.length > 0) {
        await Notification.deleteMany({
          $or: [
            { userId: { $in: createdUserIds } },
            { senderId: { $in: createdUserIds } },
          ],
        }).catch(() => {});
        await User.deleteMany({ _id: { $in: createdUserIds } }).catch(() => {});
      }
    }

    if (httpServer) {
      await new Promise<void>((resolve) => {
        httpServer!.close(() => resolve());
      });
    }

    await disconnectDatabase().catch(() => {});
  }

  console.log(`\nTỔNG KẾT TEST NOTIFICATION API: PASS=${passed} | FAIL=${failed}`);
  process.exit(failed > 0 ? 1 : 0);
};

run().catch((err) => {
  console.error("Lỗi chạy test-notification-api:", err);
  process.exit(1);
});
