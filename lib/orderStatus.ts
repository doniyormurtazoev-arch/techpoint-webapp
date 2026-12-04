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

export function parseAmount(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const cleaned = String(value ?? "")
    .replace(/[\s\u00A0\u202F]+/g, "")
    .replace(/[^\d.-]/g, "");
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

export function formatSum(value: unknown): string {
  const num = parseAmount(value);
  return `${new Intl.NumberFormat("ru-RU").format(num)} сум`;
}
