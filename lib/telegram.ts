export function getBotToken(): string {
  return process.env.BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN || "";
}

export function getAdminChatIds(): string[] {
  const raw = process.env.ADMIN_CHAT_ID || process.env.TELEGRAM_ADMIN_IDS || "";
  return raw
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

export function getPublicBaseUrl(): string {
  const explicit = process.env.MINI_APP_URL || process.env.BASE_URL;
  if (explicit) return explicit.replace(/\/+$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return "";
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export type ClientContactInfo = {
  usernameTag: string;
  usernameUrl: string;
  phoneUrl: string;
  tgIdUrl: string;
  primaryLink: string;
};

export function buildClientContactLinks(params: {
  username?: string;
  phone?: string;
  telegramId?: string | number;
}): ClientContactInfo {
  const cleanUsername = String(params.username || "")
    .trim()
    .replace(/^@+/, "");
  const usernameTag = cleanUsername ? `@${cleanUsername}` : "";
  const usernameUrl = cleanUsername ? `https://t.me/${cleanUsername}` : "";

  const digits = String(params.phone || "").replace(/\D/g, "");
  let normalizedPhone = "";
  if (digits.length === 9) {
    normalizedPhone = `+998${digits}`;
  } else if (digits.length >= 10) {
    normalizedPhone = `+${digits}`;
  }
  const phoneUrl = normalizedPhone ? `https://t.me/${normalizedPhone}` : "";

  const cleanTgId = String(params.telegramId || "").trim();
  const tgIdUrl = /^\d+$/.test(cleanTgId) ? `tg://user?id=${cleanTgId}` : "";

  const primaryLink = usernameUrl || phoneUrl || tgIdUrl || "";

  return {
    usernameTag,
    usernameUrl,
    phoneUrl,
    tgIdUrl,
    primaryLink,
  };
}

async function callTelegram(method: string, payload: Record<string, unknown>) {
  const token = getBotToken();
  if (!token) {
    throw new Error("Missing BOT_TOKEN / TELEGRAM_BOT_TOKEN");
  }

  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const json = await res.json();
  return { ok: res.ok && Boolean(json.ok), status: res.status, json };
}

export async function sendTelegramToChat(
  chatId: string | number,
  text: string,
  extra?: Record<string, unknown>
) {
  return callTelegram("sendMessage", {
    chat_id: chatId,
    text,
    ...extra,
  });
}

export async function sendTelegramMessage(text: string) {
  const adminIds = getAdminChatIds();
  const results = [];
  for (const chatId of adminIds) {
    results.push(
      await sendTelegramToChat(chatId, text, { parse_mode: "HTML" })
    );
  }
  return results;
}

export async function editTelegramMessageText(
  chatId: string | number,
  messageId: number,
  text: string,
  replyMarkup?: Record<string, unknown>,
  extra?: Record<string, unknown>
) {
  return callTelegram("editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    ...extra,
  });
}

export async function answerTelegramCallback(
  callbackQueryId: string,
  text: string
) {
  return callTelegram("answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    text,
  });
}
