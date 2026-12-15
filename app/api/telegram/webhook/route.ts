import { NextResponse } from "next/server";
import {
  addOrderToSheet,
  getOrdersByTelegramId,
  updateOrderStatusInSheet,
} from "@/lib/googleSheets";
import { formatOrderStatus, OrderStatusKey } from "@/lib/orderStatus";
import {
  answerTelegramCallback,
  buildClientContactLinks,
  editTelegramMessageText,
  escapeHtml,
  getAdminChatIds,
  getPublicBaseUrl,
  sendTelegramToChat,
} from "@/lib/telegram";

export async function GET() {
  return NextResponse.json({ ok: true });
}

function parseOrderFromText(text: string) {
  const name = text.match(/Имя:\s*(.+)/)?.[1]?.trim() || "";
  const phone = text.match(/Телефон:\s*(.+)/)?.[1]?.trim() || "";
  const telegramId = text.match(/Telegram ID:\s*(.+)/)?.[1]?.trim() || "";
  const usernameMatch = text.match(/Username:\s*(@\S+)/)?.[1]?.trim() || "";
  const trackCode = text.match(/Трек-код:\s*(TP-\d+)/)?.[1]?.trim() || "";

  const totalText = text.match(/Итого:\s*([\d\s\u00A0]+)/)?.[1] || "0";
  const total = Number(totalText.replace(/[\s\u00A0]/g, ""));

  const itemsBlock = text
    .split("\n")
    .filter((line) => /^\d+\.\s/.test(line))
    .join(", ");

  const cleanTgId = /^\d+$/.test(telegramId) ? telegramId : "";
  const contact = buildClientContactLinks({
    username: usernameMatch,
    phone,
    telegramId: cleanTgId,
  });

  return {
    trackCode,
    form: { name, phone },
    items: [{ title: itemsBlock, qty: 1 }],
    totalPrice: total,
    telegramId: cleanTgId,
    username: contact.usernameTag || (contact.tgIdUrl ? "Без username" : ""),
    primaryLink: contact.primaryLink,
    phoneLink: contact.phoneUrl,
  };
}

function updateStatusInMessage(text: string, statusText: string) {
  if (text.includes("Статус:")) {
    return text.replace(/Статус:.*/g, `Статус: ${statusText}`);
  }
  return `${text}\n\nСтатус: ${statusText}`;
}

function formatAdminHtmlText(plainText: string, telegramId: string): string {
  let html = escapeHtml(plainText);
  if (/^\d+$/.test(telegramId)) {
    html = html.replace(
      /💬 Открыть профиль в Telegram/g,
      `<a href="tg://user?id=${telegramId}">💬 Открыть профиль в Telegram</a>`
    );
  }
  html = html.replace(
    /(💡 Чтобы написать клиенту от имени бота.*)/g,
    "<i>$1</i>"
  );
  return html;
}

const ACTION_MAP: Record<
  string,
  { statusKey: OrderStatusKey; label: string; customerNotice: string }
> = {
  accept_order: {
    statusKey: "accepted",
    label: "✅ Заказ принят",
    customerNotice: "✅ Ваш заказ подтверждён! Мы скоро приступим к сборке.",
  },
  reject_order: {
    statusKey: "cancelled",
    label: "❌ Заказ отклонён",
    customerNotice:
      "❌ К сожалению, заказ отклонён. Свяжитесь с менеджером для уточнения деталей.",
  },
  status_packing: {
    statusKey: "packing",
    label: "📦 Собирается",
    customerNotice: "📦 Ваш заказ сейчас собирается и готовится к отправке.",
  },
  status_delivery: {
    statusKey: "delivery",
    label: "🚚 В доставке",
    customerNotice: "🚚 Ваш заказ передан в доставку! Скоро с вами свяжутся.",
  },
  status_done: {
    statusKey: "done",
    label: "✅ Завершён",
    customerNotice: "✅ Заказ завершён. Спасибо за покупку в TechPoint!",
  },
};

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const baseUrl = getPublicBaseUrl();

    if (body.message) {
      const text = String(body.message.text || "").trim();
      const chatId = body.message.chat.id;
      const fromId = String(body.message.from?.id || "");
      const adminIds = getAdminChatIds();
      const isAdmin =
        adminIds.includes(String(chatId)) || (fromId && adminIds.includes(fromId));

      // 💬 Ответ админа клиенту через Reply на сообщение о заказе
      if (isAdmin && body.message.reply_to_message && text) {
        const repliedText = String(
          body.message.reply_to_message.text ||
            body.message.reply_to_message.caption ||
            ""
        );
        const customerTgId =
          repliedText.match(/Telegram ID:\s*(\d+)/)?.[1]?.trim() || "";
        const trackCode =
          repliedText.match(/Трек-код:\s*(TP-\d+)/)?.[1]?.trim() || "";

        if (customerTgId) {
          const customerMsg =
            `💬 <b>Сообщение от магазина TechPoint${trackCode ? ` (${trackCode})` : ""}:</b>\n\n` +
            escapeHtml(text);

          const sendRes = await sendTelegramToChat(customerTgId, customerMsg, {
            parse_mode: "HTML",
          });

          const replyConfirm = sendRes.ok
            ? `✅ Сообщение отправлено клиенту${trackCode ? ` (${trackCode})` : ""}.`
            : `❌ Не удалось отправить клиенту: ${sendRes.json?.description || "возможно, бот заблокирован пользователем"}`;

          await sendTelegramToChat(chatId, replyConfirm, {
            reply_to_message_id: body.message.message_id,
          });

          return NextResponse.json({ ok: true });
        }
      }

      if (text.startsWith("/start")) {
        const fromUser = body.message.from;
        const usernameParam = fromUser?.username
          ? `&tguser=${encodeURIComponent(String(fromUser.username))}`
          : "";
        const shopUrl = baseUrl
          ? `${baseUrl}/?tgid=${encodeURIComponent(String(chatId))}${usernameParam}`
          : "";

        const welcomeText =
          "👋 Добро пожаловать в <b>TechPoint</b>!\n\n" +
          "Здесь вы можете выбрать технику, комплектующие и аксессуары, оформить заказ и отслеживать его статус.";

        await sendTelegramToChat(chatId, welcomeText, {
          parse_mode: "HTML",
          reply_markup: {
            keyboard: [
              [
                ...(shopUrl
                  ? [{ text: "🛍 Открыть магазин", web_app: { url: shopUrl } }]
                  : []),
                { text: "📦 Мои заказы" },
              ],
            ],
            resize_keyboard: true,
          },
        });

        if (shopUrl) {
          await sendTelegramToChat(
            chatId,
            "Нажмите кнопку ниже, чтобы открыть каталог:",
            {
              reply_markup: {
                inline_keyboard: [
                  [
                    {
                      text: "🛍 Перейти в каталог TechPoint",
                      web_app: { url: shopUrl },
                    },
                  ],
                  [
                    {
                      text: "🔎 Проверить статус заказа",
                      web_app: { url: `${baseUrl}/order-status` },
                    },
                  ],
                ],
              },
            }
          );
        }

        return NextResponse.json({ ok: true });
      }

      if (text === "📦 Мои заказы" || text === "/orders") {
        const orders = await getOrdersByTelegramId(chatId);

        const ordersText = !orders.length
          ? "❌ У вас пока нет заказов."
          : "📦 Ваши заказы:\n\n" +
            orders
              .slice(0, 10)
              .map(
                (o, i) =>
                  `${i + 1}. <b>${o.trackCode}</b>\nСтатус: ${formatOrderStatus(o.status)}\nСумма: ${o.total} сум`
              )
              .join("\n\n");

        await sendTelegramToChat(chatId, ordersText, {
          parse_mode: "HTML",
          ...(baseUrl
            ? {
                reply_markup: {
                  inline_keyboard: [
                    [
                      {
                        text: "🔎 Проверить по трек-коду",
                        web_app: { url: `${baseUrl}/order-status` },
                      },
                    ],
                  ],
                },
              }
            : {}),
        });

        return NextResponse.json({ ok: true });
      }
    }

    const callback = body.callback_query;
    if (!callback) return NextResponse.json({ ok: true });

    const action = String(callback.data || "");
    const mapping = ACTION_MAP[action];

    if (!mapping) {
      await answerTelegramCallback(callback.id, "Неизвестное действие");
      return NextResponse.json({ ok: true });
    }

    const chatId = callback.message.chat.id;
    const messageId = callback.message.message_id;
    const oldText = String(callback.message.text || "");
    const parsed = parseOrderFromText(oldText);

    let trackCode = parsed.trackCode;
    let customerTelegramId = parsed.telegramId;
    let newText = updateStatusInMessage(oldText, mapping.label);

    if (trackCode) {
      const sheetRes = await updateOrderStatusInSheet(trackCode, mapping.statusKey);
      if (!sheetRes.updated && action === "accept_order") {
        trackCode = await addOrderToSheet({
          ...parsed,
          trackCode,
          status: mapping.statusKey,
        });
      }
      if (!customerTelegramId && sheetRes.telegramId) {
        customerTelegramId = sheetRes.telegramId;
      }
    } else if (action === "accept_order") {
      trackCode = await addOrderToSheet({
        ...parsed,
        status: mapping.statusKey,
      });
      newText += `\n\n🔎 Трек-код: ${trackCode}`;
    }

    const isTerminal =
      mapping.statusKey === "done" || mapping.statusKey === "cancelled";

    const nextKeyboard = isTerminal
      ? { inline_keyboard: [] }
      : {
          inline_keyboard: [
            [
              { text: "📦 Сборка", callback_data: "status_packing" },
              { text: "🚚 Доставка", callback_data: "status_delivery" },
              { text: "✅ Завершить", callback_data: "status_done" },
            ],
          ],
        };

    await editTelegramMessageText(
      chatId,
      messageId,
      formatAdminHtmlText(newText, customerTelegramId),
      nextKeyboard,
      { parse_mode: "HTML", disable_web_page_preview: true }
    );

    if (/^\d+$/.test(customerTelegramId)) {
      const trackLine = trackCode ? `\nТрек-код: ${trackCode}` : "";
      await sendTelegramToChat(
        customerTelegramId,
        `${mapping.customerNotice}${trackLine}`,
        {
          ...(baseUrl && trackCode
            ? {
                reply_markup: {
                  inline_keyboard: [
                    [
                      {
                        text: "🔎 Статус заказа",
                        web_app: {
                          url: `${baseUrl}/order-status?trackCode=${trackCode}`,
                        },
                      },
                    ],
                  ],
                },
              }
            : {}),
        }
      ).catch((err) => {
        console.error("Failed to notify customer on status change:", err);
      });
    }

    await answerTelegramCallback(callback.id, mapping.label);

    return NextResponse.json({ ok: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
