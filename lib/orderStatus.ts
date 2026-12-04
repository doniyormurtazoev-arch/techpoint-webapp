export type OrderStatusKey =
  | "new"
  | "accepted"
  | "packing"
  | "delivery"
  | "done"
  | "cancelled";

export const ORDER_STATUS_LABELS: Record<string, string> = {
  new: "🆕 Новый",
  accepted: "✅ Заказ принят",
  packing: "📦 Собирается",
  delivery: "🚚 В доставке",
  done: "✅ Завершён",
  cancelled: "❌ Отклонён",
};

export function formatOrderStatus(status?: string | null): string {
  if (!status) return ORDER_STATUS_LABELS.new;
  return ORDER_STATUS_LABELS[status] || status;
}
