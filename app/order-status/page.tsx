"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatOrderStatus } from "@/lib/orderStatus";

type OrderStatusData = {
  trackCode: string;
  createdAt?: string;
  name?: string;
  phone?: string;
  items?: string;
  total?: string | number;
  status: string;
};

export default function OrderStatusPage() {
  const [code, setCode] = useState("");
  const [data, setData] = useState<OrderStatusData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const fetchOrder = useCallback(async (trackCode: string) => {
    const trimmed = trackCode.trim();
    if (!trimmed) return;

    setError("");
    setData(null);
    setLoading(true);

    try {
      const res = await fetch(
        `/api/order-status?trackCode=${encodeURIComponent(trimmed)}`,
        { cache: "no-store" }
      );
      const json = await res.json();

      if (!res.ok) {
        setError(
          res.status === 404
            ? "Заказ не найден. Проверьте трек-код."
            : json?.error || "Ошибка сервера при проверке заказа."
        );
        return;
      }

      setData(json);
    } catch {
      setError("Ошибка проверки заказа.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialCode = params.get("trackCode");
    if (initialCode) {
      setCode(initialCode);
      fetchOrder(initialCode);
    }
  }, [fetchOrder]);

  const totalText = data?.total
    ? `${new Intl.NumberFormat("ru-RU").format(Number(data.total) || 0) || data.total} сум`
    : "-";

  return (
    <main
      style={{
        minHeight: "100vh",
        background:
          "linear-gradient(180deg, #0b0b0c 0%, #141414 45%, #1c1c1f 100%)",
        color: "white",
        padding: "24px 16px",
        fontFamily:
          "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
      }}
    >
      <div
        style={{
          maxWidth: 520,
          margin: "0 auto",
          background: "rgba(255,255,255,0.06)",
          border: "1px solid rgba(255,255,255,0.1)",
          borderRadius: 24,
          padding: 22,
          boxShadow: "0 20px 60px rgba(0,0,0,0.35)",
        }}
      >
        <div style={{ marginBottom: 16 }}>
          <Link
            href="/"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              color: "#d4d4d8",
              textDecoration: "none",
              fontSize: 14,
              fontWeight: 700,
            }}
          >
            ← Вернуться в магазин
          </Link>
        </div>

        <div style={{ textAlign: "center", marginBottom: 22 }}>
          <div style={{ fontSize: 42 }}>📦</div>
          <h1 style={{ fontSize: 26, fontWeight: 900, margin: "8px 0" }}>
            Проверка заказа
          </h1>
          <p style={{ color: "#a1a1aa", fontSize: 14, margin: 0 }}>
            Введите трек-код, который вы получили после оформления заказа
          </p>
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") fetchOrder(code);
            }}
            placeholder="TP-1777463472496"
            style={{
              flex: 1,
              padding: 14,
              borderRadius: 14,
              border: "1px solid #27272a",
              background: "#ffffff",
              color: "#111827",
              fontSize: 15,
              outline: "none",
              minWidth: 0,
            }}
          />

          <button
            onClick={() => fetchOrder(code)}
            disabled={loading || !code.trim()}
            style={{
              padding: "14px 18px",
              borderRadius: 14,
              border: "none",
              background: "#ffffff",
              color: "#111827",
              fontWeight: 800,
              cursor: "pointer",
              opacity: loading || !code.trim() ? 0.6 : 1,
            }}
          >
            {loading ? "..." : "Проверить"}
          </button>
        </div>

        {error && (
          <div
            style={{
              marginTop: 18,
              padding: 14,
              borderRadius: 14,
              background: "#7f1d1d",
              color: "#fecaca",
              fontWeight: 700,
            }}
          >
            {error}
          </div>
        )}

        {data && (
          <div
            style={{
              marginTop: 20,
              background: "#ffffff",
              color: "#111827",
              borderRadius: 18,
              padding: 18,
              display: "grid",
              gap: 8,
            }}
          >
            <div>
              <b>Трек-код:</b> {data.trackCode}
            </div>
            <div>
              <b>Статус:</b> {formatOrderStatus(data.status)}
            </div>
            <div>
              <b>Имя:</b> {data.name || "-"}
            </div>
            <div>
              <b>Телефон:</b> {data.phone || "-"}
            </div>
            <div>
              <b>Товары:</b> {data.items || "-"}
            </div>
            <div style={{ fontSize: 20, fontWeight: 900, marginTop: 4 }}>
              Сумма: {totalText}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
