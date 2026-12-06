import { Types } from "mongoose";
import { AppError } from "../utils/appError";
import Coupon from "../models/Coupon.model";
import CouponUsage from "../models/CouponUsage.model";
import Order, { IOrder, OrderStatus } from "../models/Order.model";
import OrderItem from "../models/OrderItem.model";
import ProductReview from "../models/ProductReview.model";
import ProductVariant from "../models/ProductVariant.model";
import { syncProductReviewStatistics } from "./admin/admin.review.service";
import { emitOrderStatusUpdated } from "../socket/socketEmitter";
import {
  formatCurrencyVnd,
  notifyAdmins,
  notifyUser,
  runNotificationSafely,
} from "./notification.service";
import { recordCodPayment, refundPaidPaymentForOrder } from "./payment.service";

type NotifiableOrderStatus = Exclude<OrderStatus, "pending">;

const ORDER_STATUS_NOTIFICATION_COPY: Record<
  NotifiableOrderStatus,
  (orderNumber: string) => { title: string; content: string }
> = {
  confirmed: (orderNumber) => ({
    title: `Đơn hàng #${orderNumber} đã được xác nhận`,
    content: "Cửa hàng đã xác nhận đơn hàng và đang chuẩn bị hàng.",
  }),
  processing: (orderNumber) => ({
    title: `Đơn hàng #${orderNumber} đang được đóng gói`,
    content: `Sản phẩm trong đơn #${orderNumber} đang được đóng gói.`,
  }),
  shipping: (orderNumber) => ({
    title: `Đơn hàng #${orderNumber} đang được giao`,
    content: "Đơn hàng đã bàn giao đơn vị vận chuyển. Vui lòng chú ý điện thoại.",
  }),
  delivered: (orderNumber) => ({
    title: `Đơn hàng #${orderNumber} đã giao thành công`,
    content: 'Vui lòng kiểm tra sản phẩm và bấm "Đã nhận hàng" để hoàn tất.',
  }),
  completed: (orderNumber) => ({
    title: `Đơn hàng #${orderNumber} đã hoàn tất`,
    content: "Cảm ơn bạn đã mua sắm tại cửa hàng!",
  }),
  cancelled: (orderNumber) => ({
    title: `Đơn hàng #${orderNumber} đã bị hủy`,
    content: `Đơn hàng #${orderNumber} đã bị hủy bởi quản trị viên.`,
  }),
  returned: (orderNumber) => ({
    title: `Xác nhận hoàn trả đơn #${orderNumber}`,
    content: `Yêu cầu hoàn trả cho đơn hàng #${orderNumber} đã được xử lý.`,
  }),
};

const emitOrderStatusChange = (
  order: IOrder,
  previousStatus: OrderStatus,
  actorRole: "admin" | "customer"
): void => {
  emitOrderStatusUpdated(order.userId?.toString(), {
    orderId: order._id.toString(),
    orderNumber: order.orderNumber,
    status: order.status,
    previousStatus,
    paymentStatus: order.paymentStatus,
    updatedAt: (order.updatedAt ?? new Date()).toISOString(),
    actorRole,
  });
};

export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["processing", "cancelled"],
  processing: ["shipping", "cancelled"],
  shipping: ["delivered", "completed", "cancelled"],
  delivered: ["completed", "returned"],
  completed: ["returned"],
  cancelled: [],
  returned: [],
};

export interface OrderPaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

const createHttpError = (statusCode: number, message: string): Error =>
  new AppError(statusCode, message);

const buildPaginationMeta = (
  page: number,
  limit: number,
  total: number
): OrderPaginationMeta => ({
  page,
  limit,
  total,
  totalPages: Math.max(1, Math.ceil(total / limit)),
});

export const getMyOrders = async (
  userId: string,
  query: { status?: string; page?: number; limit?: number }
): Promise<{ orders: IOrder[]; pagination: OrderPaginationMeta }> => {
  const page = query.page && query.page > 0 ? query.page : 1;
  const limit = query.limit && query.limit > 0 ? query.limit : 10;

  const filter: any = {
    userId: new Types.ObjectId(userId),
  };
  if (query.status) {
    filter.status = query.status;
  }

  const [orders, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    Order.countDocuments(filter),
  ]);

  return { orders, pagination: buildPaginationMeta(page, limit, total) };
};

export const getOrderDetailForUser = async (
  userId: string,
  orderId: string
): Promise<IOrder> => {
  const order = await Order.findOne({
    _id: new Types.ObjectId(orderId),
    userId: new Types.ObjectId(userId),
  });

  if (!order) {
    throw createHttpError(404, "Đơn hàng không tồn tại hoặc không thuộc về bạn.");
  }

  return order;
};

const restockOrderItems = async (orderId: Types.ObjectId): Promise<void> => {
  const items = await OrderItem.find({ orderId }).select("variantId quantity");

  for (const item of items) {
    if (item.variantId) {
      await ProductVariant.updateOne(
        { _id: item.variantId },
        { $inc: { stockQuantity: item.quantity } }
      );
    }
  }
};

const rollbackCouponUsage = async (order: IOrder): Promise<void> => {
  if (!order.couponId) {
    return;
  }

  const deleted = await CouponUsage.deleteMany({ orderId: order._id });

  if (deleted.deletedCount > 0) {
    await Coupon.updateOne(
      { _id: order.couponId },
      { $inc: { usedCount: -deleted.deletedCount } }
    );
  }
};

export const confirmDeliveryByCustomer = async (
  userId: string,
  orderId: string
): Promise<IOrder> => {
  const order = await getOrderDetailForUser(userId, orderId);

  if (order.status !== "delivered") {
    throw createHttpError(
      400,
      "Chỉ đơn hàng ở trạng thái 'delivered' mới có thể xác nhận đã nhận hàng."
    );
  }

  // COD đã được ghi nhận tiền ngay khi vào delivered; bước này chỉ chốt
  // khách xác nhận không có vấn đề và đóng đơn.
  const previousStatus = order.status;
  order.status = "completed";
  order.completedAt = new Date();
  await order.save();

  const orderIdStr = order._id.toString();
  await runNotificationSafely(`confirmDelivery.notifyAdmins(${orderIdStr})`, () =>
    notifyAdmins({
      senderId: userId,
      type: "order",
      title: `Đơn #${order.orderNumber} đã hoàn tất`,
      content: `Khách hàng ${order.customerName} đã xác nhận nhận hàng.`,
      referenceType: "order",
      referenceId: orderIdStr,
      actionUrl: `/orders/${orderIdStr}`,
    })
  );
  await runNotificationSafely(`confirmDelivery.emit(${orderIdStr})`, () => {
    emitOrderStatusChange(order, previousStatus, "customer");
  });

  return order;
};

export const cancelMyOrder = async (
  userId: string,
  orderId: string
): Promise<IOrder> => {
  const order = await getOrderDetailForUser(userId, orderId);

  if (!["pending", "confirmed"].includes(order.status)) {
    throw createHttpError(
      400,
      "Đơn hàng đã vào quy trình xử lý, không thể hủy. Vui lòng liên hệ tổng đài."
    );
  }

  if (order.paymentStatus === "paid") {
    throw createHttpError(
      400,
      "Đơn hàng đã được thanh toán, không thể hủy trực tiếp."
    );
  }

  const previousStatus = order.status;
  order.status = "cancelled";
  order.cancelledAt = new Date();
  await order.save();

  await restockOrderItems(order._id);
  await rollbackCouponUsage(order);

  const orderIdStr = order._id.toString();
  await runNotificationSafely(`cancelMyOrder.notifyAdmins(${orderIdStr})`, () =>
    notifyAdmins({
      senderId: userId,
      type: "order",
      title: `Khách đã hủy đơn #${order.orderNumber}`,
      content: `${order.customerName} đã tự hủy đơn hàng.`,
      referenceType: "order",
      referenceId: orderIdStr,
      actionUrl: `/orders/${orderIdStr}`,
    })
  );
  await runNotificationSafely(`cancelMyOrder.emit(${orderIdStr})`, () => {
    emitOrderStatusChange(order, previousStatus, "customer");
  });

  return order;
};

export const getAllOrdersAdmin = async (query: {
  search?: string;
  status?: string;
  paymentStatus?: string;
  paymentMethod?: string;
  userId?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}): Promise<{ orders: IOrder[]; pagination: OrderPaginationMeta }> => {
  const page = query.page && query.page > 0 ? query.page : 1;
  const limit = query.limit && query.limit > 0 ? query.limit : 10;

  const filter: any = {};

  if (query.search) {
    const escaped = query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [
      { orderNumber: { $regex: escaped, $options: "i" } },
      { customerName: { $regex: escaped, $options: "i" } },
      { customerEmail: { $regex: escaped, $options: "i" } },
    ];
  }
  if (query.status) {
    filter.status = query.status;
  }
  if (query.paymentStatus) {
    filter.paymentStatus = query.paymentStatus;
  }
  if (query.paymentMethod) {
    filter.paymentMethod = query.paymentMethod;
  }
  if (query.userId) {
    filter.userId = new Types.ObjectId(query.userId);
  }
  if (query.from || query.to) {
    filter.createdAt = {};
    if (query.from) {
      filter.createdAt.$gte = new Date(query.from);
    }
    if (query.to) {
      filter.createdAt.$lte = new Date(query.to);
    }
  }

  const [orders, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    Order.countDocuments(filter),
  ]);

  return { orders, pagination: buildPaginationMeta(page, limit, total) };
};

export const getOrderByIdAdmin = async (
  orderId: string
): Promise<{ order: IOrder; itemCount: number }> => {
  const order = await Order.findById(new Types.ObjectId(orderId));

  if (!order) {
    throw createHttpError(404, "Đơn hàng không tồn tại.");
  }

  const itemCount = await OrderItem.countDocuments({ orderId: order._id });

  return { order, itemCount };
};

export const updateOrderStatusAdmin = async (
  orderId: string,
  nextStatus: OrderStatus,
  adminId?: string | null
): Promise<IOrder> => {
  const order = await Order.findById(new Types.ObjectId(orderId));

  if (!order) {
    throw createHttpError(404, "Đơn hàng không tồn tại.");
  }

  const allowedTargets = ORDER_STATUS_TRANSITIONS[order.status];

  if (!allowedTargets.includes(nextStatus)) {
    throw createHttpError(
      400,
      `Không thể chuyển đơn hàng từ trạng thái '${order.status}' sang '${nextStatus}'.`
    );
  }

  const previousStatus = order.status;

  if (order.status === "pending" && nextStatus === "confirmed") {
    order.confirmedAt = new Date();
  }
  if (nextStatus === "shipping") {
    order.shippedAt = new Date();
  }
  if (nextStatus === "delivered") {
    order.deliveredAt = new Date();
  }
  if (nextStatus === "completed") {
    order.completedAt = new Date();
  }

  order.status = nextStatus;

  // COD: ghi nhận tiền ngay khi giao hàng (delivered) — "completed" chỉ là
  // khách xác nhận không có vấn đề. Giữ nhánh completed cho đường rút ngắn
  // shipping -> completed; recordCodPayment tự chống ghi trùng (idempotent).
  if (
    (nextStatus === "delivered" || nextStatus === "completed") &&
    order.paymentMethod === "COD"
  ) {
    await recordCodPayment(order);
  }

  let autoRefunded = false;

  if (nextStatus === "cancelled") {
    order.cancelledAt = new Date();
    await order.save();
    await restockOrderItems(order._id);
    await rollbackCouponUsage(order);
    // Admin hủy đơn đã thanh toán → tự hoàn tiền đầy đủ (Payment + Order).
    if (order.paymentStatus === "paid") {
      order.paymentStatus = "refunded";
      await order.save();
      await refundPaidPaymentForOrder(order._id, "Đơn hàng bị hủy bởi quản trị viên.");
      autoRefunded = true;
    }
  } else if (nextStatus === "returned") {
    await order.save();
    await restockOrderItems(order._id);
    await rollbackCouponUsage(order);
    if (order.paymentStatus === "paid") {
      order.paymentStatus = "refunded";
      await order.save();
      // Ghi bản ghi hoàn tiền trên Payment (trước đây chỉ sửa Order).
      await refundPaidPaymentForOrder(order._id, "Đơn hàng bị hoàn trả.");
      autoRefunded = true;
    }
  } else {
    await order.save();
  }

  const orderIdStr = order._id.toString();
  const actionUrl = `/orders/${orderIdStr}`;

  if (order.userId && nextStatus !== "pending") {
    const copy = ORDER_STATUS_NOTIFICATION_COPY[nextStatus](order.orderNumber);
    await runNotificationSafely(`updateOrderStatusAdmin.notifyUser(${orderIdStr})`, () =>
      notifyUser({
        userId: order.userId!.toString(),
        senderId: adminId ?? null,
        type: "order",
        title: copy.title,
        content: copy.content,
        referenceType: "order",
        referenceId: orderIdStr,
        actionUrl,
      })
    );
  }

  if (order.userId && autoRefunded) {
    await runNotificationSafely(`updateOrderStatusAdmin.notifyRefund(${orderIdStr})`, () =>
      notifyUser({
        userId: order.userId!.toString(),
        senderId: adminId ?? null,
        type: "payment",
        title: `Đã hoàn tiền đơn #${order.orderNumber}`,
        content: `Khoản thanh toán ${formatCurrencyVnd(order.totalAmount)} cho đơn #${order.orderNumber} đã được hoàn lại.`,
        referenceType: "order",
        referenceId: orderIdStr,
        actionUrl,
      })
    );
  }

  await runNotificationSafely(`updateOrderStatusAdmin.emit(${orderIdStr})`, () => {
    emitOrderStatusChange(order, previousStatus, "admin");
  });

  return order;
};

/**
 * Đánh giá của khách cho các sản phẩm trong đơn.
 * Mỗi khách chỉ có một đánh giá cho mỗi sản phẩm (unique productId + userId),
 * nên tra theo sản phẩm chứ không theo orderId.
 */
export const getMyOrderReviews = async (userId: string, orderId: string) => {
  const order = await getOrderDetailForUser(userId, orderId);
  const productIds = await OrderItem.distinct("productId", { orderId: order._id });
  return ProductReview.find({
    userId: new Types.ObjectId(userId),
    productId: { $in: productIds },
  });
};

/**
 * Khách đánh giá một sản phẩm trong đơn đã hoàn thành. Gửi lại = sửa đánh giá cũ.
 */
export const reviewOrderProduct = async (
  userId: string,
  orderId: string,
  input: { productId: string; rating: number; content?: string }
) => {
  const order = await getOrderDetailForUser(userId, orderId);
  if (order.status !== "completed") {
    throw createHttpError(400, "Chỉ có thể đánh giá khi đơn hàng đã hoàn thành.");
  }

  const productId = new Types.ObjectId(input.productId);
  if (!(await OrderItem.exists({ orderId: order._id, productId }))) {
    throw createHttpError(400, "Sản phẩm không thuộc đơn hàng này.");
  }

  const review = await ProductReview.findOneAndUpdate(
    { productId, userId: new Types.ObjectId(userId) },
    {
      $set: {
        rating: input.rating,
        content: input.content?.trim() || null,
        orderId: order._id,
        isVerifiedPurchase: true,
      },
    },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
  );

  await syncProductReviewStatistics(productId);
  return review;
};
