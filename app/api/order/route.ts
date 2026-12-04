import { NextResponse } from "next/server";
import { addOrderToSheet } from "@/lib/googleSheets";
import {
  getAdminChatIds,
  getBotToken,
  getPublicBaseUrl,
  sendTelegramToChat,
} from "@/lib/telegram";

type OrderItemInput = {
  id?: string;
  title: string;
  price: number;
  qty: number;
};

export async function POST(req: Request) {
  try {
    const body = await req.json();

    const botToken = getBotToken();
    const adminChatIds = getAdminChatIds();

    if (!botToken || adminChatIds.length === 0) {
      return NextResponse.json(
        {
          error: "Missing Telegram env vars",
          botTokenExists: Boolean(botToken),
          adminChatIdExists: adminChatIds.length > 0,
        },
        { status: 500 }
      );
    }

    const items: OrderItemInput[] = Array.isArray(body.items) ? body.items : [];
    const customerName = String(body.form?.name || "").trim();
    const customerPhone = String(body.form?.phone || "").trim();

    if (items.length === 0 || !customerName || !customerPhone) {
      return NextResponse.json(
        { error: "Заполните корзину, имя и телефон" },
        { status: 400 }
      );
    }

    const formatPrice = (price: number) =>
      `${new Intl.NumberFormat("ru-RU").format(price)} сум`;

    const totalItems = items.reduce(
      (sum, item) => sum + Math.max(1, Number(item.qty || 1)),
      0
    );
    const totalPrice = items.reduce(
      (sum, item) =>
        sum + Number(item.price || 0) * Math.max(1, Number(item.qty || 1)),
      0
    );

    const itemsText = items
      .map(
        (item, index) =>
          `${index + 1}. ${item.title} x${Math.max(1, Number(item.qty || 1))} — ${formatPrice(
            Number(item.price || 0) * Math.max(1, Number(item.qty || 1))
          )}`
      )
      .join("\n");

    const telegramId = String(body.customer?.id || "").trim();
    const username = String(body.customer?.username || "").trim();
    const deliveryMethod =
      String(body.form?.delivery || "").trim() || "Доставка по городу";
    const paymentMethod =
      String(body.form?.payment || "").trim() ||
      "50% предоплата / 50% при получении";
    const comment = String(body.form?.comment || "").trim() || "-";

    const trackCode = `TP-${Date.now()}`;

    try {
      await addOrderToSheet({
        trackCode,
        form: { name: customerName, phone: customerPhone },
        items: items.map((i) => ({
          title: i.title,
          qty: Math.max(1, Number(i.qty || 1)),
        })),
        totalPrice,
        status: "new",
        telegramId,
      });
    } catch (sheetErr) {
      console.error("Failed to save initial order to Google Sheets:", sheetErr);
    }

    const message =
      `🛒 Новый заказ TechPoint\n\n` +
      `🔎 Трек-код: ${trackCode}\n` +
      `Имя: ${customerName}\n` +
      `Телефон: ${customerPhone}\n` +
      `Telegram ID: ${telegramId || "-"}\n` +
      (username ? `Username: @${username}\n` : "") +
      `Доставка: ${deliveryMethod}\n` +
      `Оплата: ${paymentMethod}\n` +
      `Комментарий: ${comment}\n\n` +
      `${itemsText}\n\n` +
      `Всего товаров: ${totalItems}\n` +
      `Итого: ${formatPrice(totalPrice)}\n\n` +
      `Статус: 🆕 Новый`;

    const adminReplyMarkup = {
      inline_keyboard: [
        [
          { text: "✅ Принять", callback_data: "accept_order" },
          { text: "❌ Отклонить", callback_data: "reject_order" },
        ],
        [
          { text: "📦 Сборка", callback_data: "status_packing" },
          { text: "🚚 Доставка", callback_data: "status_delivery" },
          { text: "✅ Завершить", callback_data: "status_done" },
        ],
      ],
    };

    const sendResults = await Promise.all(
      adminChatIds.map((chatId) =>
        sendTelegramToChat(chatId, message, { reply_markup: adminReplyMarkup })
      )
    );

    const anySent = sendResults.some((r) => r.ok);
    if (!anySent) {
      return NextResponse.json(
        {
          error: "Telegram error",
          telegramJson: sendResults[0]?.json,
        },
        { status: 500 }
      );
    }

    if (/^\d+$/.test(telegramId)) {
      const baseUrl = getPublicBaseUrl();
      const customerText =
        `🛍 Заказ ${trackCode} принят в обработку!\n\n` +
        `Мы получили вашу заявку на сумму ${formatPrice(totalPrice)}.\n` +
        `Менеджер скоро подтвердит заказ, а статус всегда можно проверить по кнопке «📦 Мои заказы».`;

      await sendTelegramToChat(telegramId, customerText, {
        ...(baseUrl
          ? {
              reply_markup: {
                inline_keyboard: [
                  [
                    {
                      text: "🔎 Отследить заказ",
                      web_app: {
                        url: `${baseUrl}/order-status?trackCode=${trackCode}`,
                      },
                    },
                  ],
                ],
              },
            }
          : {}),
      }).catch((err) => {
        console.error("Failed to notify customer:", err);
      });
    }

    return NextResponse.json({ ok: true, trackCode });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      {
        error: "Server error",
        message,
      },
      { status: 500 }
    );
  }
}
