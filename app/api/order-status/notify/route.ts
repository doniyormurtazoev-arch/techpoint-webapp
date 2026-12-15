import { NextResponse } from "next/server";
import { getOrderByTrackCode } from "@/lib/googleSheets";
import { formatOrderStatus } from "@/lib/orderStatus";
import {
  getBotToken,
  getPublicBaseUrl,
  sendTelegramToChat,
} from "@/lib/telegram";

const STATUS_NOTICES: Record<string, string> = {
  accepted: "✅ Ваш заказ подтверждён! Мы скоро приступим к сборке.",
  packing: "📦 Ваш заказ сейчас собирается и готовится к отправке.",
  delivery: "🚚 Ваш заказ передан в доставку! Скоро с вами свяжутся.",
  done: "✅ Заказ завершён. Спасибо за покупку в TechPoint!",
  cancelled:
    "❌ К сожалению, заказ отклонён. Свяжитесь с менеджером для уточнения деталей.",
};

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const token = getBotToken();
    const expectedSecret =
      process.env.SHEETS_WEBHOOK_SECRET || token.slice(-12);

    const providedSecret = String(
      body.secret || req.headers.get("x-notify-secret") || ""
    );

    if (!expectedSecret || providedSecret !== expectedSecret) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const trackCode = String(body.trackCode || "").trim();
    const status = String(body.status || "").trim();

    if (!trackCode || !status) {
      return NextResponse.json(
        { error: "Missing trackCode or status" },
        { status: 400 }
      );
    }

    let telegramId = String(body.telegramId || "").trim();
    if (!telegramId) {
      const order = await getOrderByTrackCode(trackCode);
      telegramId = String(order?.telegramId || "").trim();
    }

    if (!/^\d+$/.test(telegramId)) {
      return NextResponse.json({
        ok: true,
        notified: false,
        reason: "No numeric telegramId for this order",
      });
    }

    const baseUrl = getPublicBaseUrl();
    const headline =
      STATUS_NOTICES[status] ||
      `🔄 Статус вашего заказа обновлён: ${formatOrderStatus(status)}`;

    const text = `${headline}\n\nТрек-код: ${trackCode}\nСтатус: ${formatOrderStatus(status)}`;

    const res = await sendTelegramToChat(telegramId, text, {
      ...(baseUrl
        ? {
            reply_markup: {
              inline_keyboard: [
                [
                  {
                    text: "🔎 Статус заказа",
                    web_app: {
                      url: `${baseUrl}/order-status?trackCode=${encodeURIComponent(trackCode)}`,
                    },
                  },
                ],
              ],
            },
          }
        : {}),
    });

    return NextResponse.json({ ok: res.ok, notified: res.ok });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
