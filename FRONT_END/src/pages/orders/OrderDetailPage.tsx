import { Star } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Button, ButtonLink, PageState, StatusBadge, showToast } from "../../components/common/index.ts";
import { PageBanner } from "../../components/layout/PageBanner.tsx";
import { PriceSummary } from "../../components/order/PriceSummary.tsx";
import { useAction } from "../../hooks/useAction.ts";
import { useRequest } from "../../hooks/useRequest.ts";
import { formatAddress, formatMoney } from "../../lib/format.ts";
import { ORDER_STATUSES, orderStatusLabel, orderStatusTone, paymentMethodLabel, paymentStatusLabel } from "../../lib/orderLabel.ts";
import { orderService } from "../../services/order.service.ts";
import { paymentService } from "../../services/payment.service.ts";
import { getSocket } from "../../services/socket/socketClient.ts";
import type { ProductReview } from "../../types/api.ts";
import styles from "./OrderDetailPage.module.css";

const flow = ORDER_STATUSES.filter((item) => item.value !== "cancelled" && item.value !== "returned");

const QUICK_REVIEWS = [
  "Sản phẩm chất lượng tốt",
  "Đúng với mô tả",
  "Giao hàng nhanh",
  "Đóng gói cẩn thận",
  "Đáng tiền",
];

function ReviewForm({
  orderId,
  productId,
  productName,
  review,
  onSaved,
}: {
  orderId: string;
  productId: string;
  productName: string;
  review?: ProductReview;
  onSaved: () => void;
}) {
  const [busy, run] = useAction();
  const [rating, setRating] = useState(review?.rating ?? 0);
  const [content, setContent] = useState(review?.content ?? "");
  const fieldId = `review-${productId}`;

  return (
    <form
      className={styles.review}
      onSubmit={(event) => {
        event.preventDefault();
        if (!rating) {
          showToast("Vui lòng chọn số sao.", "error");
          return;
        }
        void run(async () => {
          await orderService.reviewProduct(orderId, { productId, rating, content });
          showToast(review ? "Đã cập nhật đánh giá." : "Cảm ơn bạn đã đánh giá.", "success");
          onSaved();
        });
      }}
    >
      <strong>{productName}</strong>
      <div className={styles.stars} role="radiogroup" aria-label={`Số sao cho ${productName}`}>
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={rating === value}
            aria-label={`${value} sao`}
            className={value <= rating ? styles.starOn : undefined}
            onClick={() => setRating(value)}
          >
            <Star size={26} fill={value <= rating ? "currentColor" : "none"} aria-hidden="true" />
          </button>
        ))}
      </div>
      <div className={styles.quick}>
        {QUICK_REVIEWS.map((text) => (
          <button
            key={text}
            type="button"
            onClick={() =>
              setContent((current) => (current.includes(text) ? current : current ? `${current.trimEnd()}. ${text}` : text))
            }
          >
            {text}
          </button>
        ))}
      </div>
      <label htmlFor={fieldId} className="muted">Nhận xét của bạn</label>
      <textarea
        id={fieldId}
        rows={3}
        maxLength={1000}
        placeholder="Chia sẻ cảm nhận về sản phẩm…"
        value={content}
        onChange={(event) => setContent(event.target.value)}
      />
      <div>
        <Button type="submit" variant="primary" loading={busy}>
          {review ? "Cập nhật đánh giá" : "Gửi đánh giá"}
        </Button>
      </div>
    </form>
  );
}

export function OrderDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [busy, run] = useAction();
  const { data, error, loading, reload } = useRequest(async () => {
    const [orderResult, itemResult, reviewResult] = await Promise.all([
      orderService.getOrder(id),
      orderService.getOrderItems(id),
      orderService.getOrderReviews(id),
    ]);
    return { order: orderResult.data, items: itemResult.data, reviews: reviewResult.data };
  }, [id]);

  useEffect(() => {
    if (!id) return;
    const socket = getSocket();
    const handleOrderStatusUpdated = (payload: { orderId?: string }) => {
      if (payload?.orderId && String(payload.orderId) === String(id)) {
        reload();
      }
    };

    socket.on("order:status_updated", handleOrderStatusUpdated);
    return () => {
      socket.off("order:status_updated", handleOrderStatusUpdated);
    };
  }, [id, reload]);

  const order = data?.order;
  const items = data?.items ?? [];
  const reviews = data?.reviews ?? [];
  // Đánh giá theo sản phẩm: gộp các dòng cùng sản phẩm (khác biến thể).
  const reviewItems = items.filter(
    (item, index) => items.findIndex((other) => other.productId === item.productId) === index,
  );
  if (!order) {
    return (
      <div className="wrap section">
        <PageState loading={loading} error={error} backTo="/orders" backLabel="Danh sách đơn" />
      </div>
    );
  }

  const step = flow.findIndex((item) => item.value === order.status);
  const unpaid = (order.status === "pending" || order.status === "confirmed") && order.paymentStatus !== "paid";
  const canPay = unpaid && order.paymentMethod === "MOMO";
  const canCancel = unpaid;

  return (
    <>
      <PageBanner title={order.orderNumber} />
      <div className={`wrap ${styles.page}`}>
        {step >= 0 ? (
          <ol className="steps">
            {flow.map((item, index) => (
              <li key={item.value} className={index <= step ? "stepDone" : undefined}>
                <span>{index + 1}</span>
                {item.label}
              </li>
            ))}
          </ol>
        ) : null}

        <div className={styles.meta}>
          <StatusBadge tone={orderStatusTone(order.status)}>{orderStatusLabel(order.status)}</StatusBadge>
          <StatusBadge tone={orderStatusTone(order.paymentStatus)}>{paymentStatusLabel(order.paymentStatus)}</StatusBadge>
          <span>{paymentMethodLabel(order.paymentMethod)}</span>
        </div>

        {canPay ? (
          <div className={styles.payBanner}>
            <div>
              <strong>Chờ thanh toán MoMo</strong>
              <p>Đơn chưa được thanh toán. Bấm bên cạnh để mở cổng MoMo.</p>
            </div>
            <Button
              variant="primary"
              loading={busy}
              onClick={() =>
                void run(async () => {
                  const next = await paymentService.startPayment(order.id, order.orderNumber);
                  if (next) navigate(next.path);
                })
              }
            >
              Thanh toán MoMo
            </Button>
          </div>
        ) : null}

        <section className={`card ${styles.block}`}>
          <h2>Giao tới</h2>
          <p>
            {order.customerName} · {order.customerPhone}
          </p>
          <p>
            {formatAddress([
              order.shippingAddress,
              order.shippingWard,
              order.shippingDistrict,
              order.shippingProvince,
            ])}
          </p>
        </section>

        <table className={styles.table}>
          <thead>
            <tr>
              <th>Sản phẩm</th>
              <th>Số lượng</th>
              <th>Thành tiền</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>
                  {item.productImage ? (
                    <img className={styles.mark} src={item.productImage} alt="" />
                  ) : (
                    <span className={styles.mark} aria-hidden="true">{item.productName.slice(0, 1)}</span>
                  )}
                  {item.productName}
                </td>
                <td>{item.quantity}</td>
                <td>{formatMoney(item.totalPrice)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <PriceSummary
          subtotal={order.subtotal}
          discount={order.discountAmount}
          shipping={order.shippingFee}
          total={order.totalAmount}
        />

        {order.status === "completed" ? (
          <section className={`card ${styles.block}`}>
            <h2>Đánh giá sản phẩm</h2>
            {reviewItems.map((item) => {
              const review = reviews.find((entry) => entry.productId === item.productId);
              return (
                <ReviewForm
                  key={`${item.productId}-${review?.id ?? "new"}`}
                  orderId={order.id}
                  productId={item.productId}
                  productName={item.productName}
                  review={review}
                  onSaved={reload}
                />
              );
            })}
          </section>
        ) : null}

        <div className={styles.actions}>
          {canCancel ? (
            <Button
              variant="outline"
              loading={busy}
              onClick={() =>
                void run(async () => {
                  await orderService.cancelOrder(order.id);
                  showToast("Đã hủy đơn.", "success");
                  reload();
                })
              }
            >
              Hủy đơn
            </Button>
          ) : null}
          {order.status === "delivered" ? (
            <Button
              variant="primary"
              loading={busy}
              onClick={() =>
                void run(async () => {
                  await orderService.confirmDelivery(order.id);
                  showToast("Đã xác nhận nhận hàng.", "success");
                  reload();
                })
              }
            >
              Đã nhận hàng
            </Button>
          ) : null}
          <ButtonLink to="/orders" variant="ghost">Tất cả đơn</ButtonLink>
        </div>
      </div>
    </>
  );
}
