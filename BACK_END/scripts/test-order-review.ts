/**
 * E2E: đánh giá sản phẩm trong đơn đã hoàn thành.
 * Cần server đang chạy. Tạo đơn tạm (sao từ một đơn có sẵn) cho user giả rồi dọn sạch.
 */
import assert from "node:assert/strict";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

import connectDatabase from "../src/config/database";
import Order from "../src/models/Order.model";
import OrderItem from "../src/models/OrderItem.model";
import Product from "../src/models/Product.model";
import ProductReview from "../src/models/ProductReview.model";

dotenv.config();

const BASE_URL = `http://127.0.0.1:${process.env.PORT || 5000}`;
const userId = new mongoose.Types.ObjectId();
const token = jwt.sign({ userId: userId.toString(), role: "customer" }, process.env.JWT_SECRET as string, {
  expiresIn: "1h",
});

const call = async (method: string, path: string, body?: unknown) => {
  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, json: (await response.json().catch(() => ({}))) as any };
};

const main = async () => {
  await connectDatabase();
  const sourceItem = await OrderItem.findOne().lean();
  assert(sourceItem, "Cần ít nhất một đơn hàng có sẵn trong DB để sao chép");
  const sourceOrder = await Order.findById(sourceItem.orderId).lean();
  assert(sourceOrder);

  const { _id: _o, ...orderData } = sourceOrder;
  const order = await Order.create({
    ...orderData,
    userId,
    orderNumber: `TEST-REVIEW-${Date.now()}`,
    status: "delivered",
  });
  const { _id: _i, ...itemData } = sourceItem;
  await OrderItem.create({ ...itemData, orderId: order._id });
  const productId = String(sourceItem.productId);
  const path = `/api/orders/${order._id}/reviews`;
  // Dữ liệu seed có averageRating/totalReviews không đi kèm review thật: lưu lại để trả về nguyên trạng.
  const before = await Product.findById(productId).select("averageRating totalReviews").lean();

  try {
    let res = await call("POST", path, { productId, rating: 5 });
    assert.equal(res.status, 400, "đơn chưa hoàn thành phải bị từ chối");

    await Order.updateOne({ _id: order._id }, { status: "completed" });

    res = await call("POST", path, { productId, rating: 6 });
    assert.equal(res.status, 400, "rating > 5 phải bị từ chối");

    res = await call("POST", path, { productId: new mongoose.Types.ObjectId().toString(), rating: 5 });
    assert.equal(res.status, 400, "sản phẩm ngoài đơn phải bị từ chối");

    res = await call("POST", path, { productId, rating: 4, content: " Tốt " });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.equal(res.json.data.rating, 4);
    assert.equal(res.json.data.content, "Tốt");
    assert.equal(res.json.data.isVerifiedPurchase, true);

    res = await call("POST", path, { productId, rating: 2, content: "" });
    assert.equal(res.status, 200, "gửi lại = cập nhật");

    res = await call("GET", path);
    assert.equal(res.json.data.length, 1, "không tạo trùng đánh giá");
    assert.equal(res.json.data[0].rating, 2);
    assert.equal(String(res.json.data[0].productId), productId);

    const product = await Product.findById(productId).lean();
    assert(product && product.totalReviews === 1 && product.averageRating === 2, "thống kê sản phẩm phải được đồng bộ");
    console.log("✅ test-order-review: tất cả đều đạt");
  } finally {
    await ProductReview.deleteMany({ userId });
    await OrderItem.deleteMany({ orderId: order._id });
    await Order.deleteOne({ _id: order._id });
    await Product.updateOne({ _id: productId }, { $set: { averageRating: before?.averageRating, totalReviews: before?.totalReviews } });
    await mongoose.disconnect();
  }
};

main().catch((error) => {
  console.error("❌ test-order-review:", error.message);
  process.exit(1);
});
