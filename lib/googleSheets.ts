import { google } from "googleapis";

export function getCatalogSpreadsheetId(): string {
  return (
    process.env.GOOGLE_SHEETS_SPREADSHEET_ID ||
    process.env.GOOGLE_SHEET_ID ||
    ""
  );
}

export function getOrdersSpreadsheetId(): string {
  return (
    process.env.GOOGLE_SHEET_ID ||
    process.env.GOOGLE_SHEETS_SPREADSHEET_ID ||
    ""
  );
}

export const getSpreadsheetId = getCatalogSpreadsheetId;

function getGoogleAuth(readonly = false) {
  const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const privateKey = process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (!clientEmail || !privateKey) {
    throw new Error("Missing Google service account credentials");
  }

  return new google.auth.JWT({
    email: clientEmail,
    key: privateKey,
    scopes: [
      readonly
        ? "https://www.googleapis.com/auth/spreadsheets.readonly"
        : "https://www.googleapis.com/auth/spreadsheets",
    ],
  });
}

export type SheetOrderInput = {
  trackCode?: string;
  form?: {
    name?: string;
    phone?: string;
  };
  items?: Array<{ title: string; qty: number }>;
  totalPrice?: number;
  status?: string;
  telegramId?: string | number;
  username?: string;
  primaryLink?: string;
  phoneLink?: string;
};

export type SheetOrderRecord = {
  trackCode: string;
  createdAt: string;
  name: string;
  phone: string;
  items: string;
  total: string;
  status: string;
  telegramId: string;
};

export async function addOrderToSheet(order: SheetOrderInput): Promise<string> {
  const spreadsheetId = getOrdersSpreadsheetId();
  if (!spreadsheetId) {
    throw new Error("Missing GOOGLE_SHEET_ID / GOOGLE_SHEETS_SPREADSHEET_ID");
  }

  const sheets = google.sheets({ version: "v4", auth: getGoogleAuth(false) });
  const trackCode = order.trackCode || `TP-${Date.now()}`;

  const itemsText = Array.isArray(order.items)
    ? order.items.map((i) => `${i.title} x${i.qty}`).join(", ")
    : "";

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: "orders!A:K",
    valueInputOption: "USER_ENTERED",
    requestBody: {
      values: [
        [
          trackCode,
          new Date().toISOString(),
          order.form?.name || "",
          order.form?.phone || "",
          itemsText,
          order.totalPrice || 0,
          order.status || "accepted",
          order.telegramId ? String(order.telegramId) : "",
          order.username || "",
          order.primaryLink || "",
          order.phoneLink || "",
        ],
      ],
    },
  });

  return trackCode;
}

export async function updateOrderStatusInSheet(
  trackCode: string,
  status: string
): Promise<{ updated: boolean; telegramId: string }> {
  const spreadsheetId = getOrdersSpreadsheetId();
  if (!spreadsheetId || !trackCode) {
    return { updated: false, telegramId: "" };
  }

  const sheets = google.sheets({ version: "v4", auth: getGoogleAuth(false) });
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "orders!A:H",
  });

  const rows = res.data.values || [];
  const idx = rows.findIndex(
    (row) => String(row[0] || "").trim() === trackCode.trim()
  );

  if (idx === -1) {
    return { updated: false, telegramId: "" };
  }

  const rowNumber = idx + 1;
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `orders!G${rowNumber}`,
    valueInputOption: "USER_ENTERED",
    requestBody: {
      values: [[status]],
    },
  });

  return {
    updated: true,
    telegramId: String(rows[idx]?.[7] || "").trim(),
  };
}

export async function getOrderByTrackCode(
  trackCode: string
): Promise<SheetOrderRecord | null> {
  const spreadsheetId = getOrdersSpreadsheetId();
  if (!spreadsheetId || !trackCode) return null;

  const sheets = google.sheets({ version: "v4", auth: getGoogleAuth(true) });
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "orders!A:H",
  });

  const rows = res.data.values || [];
  const order = rows.find(
    (row) => String(row[0] || "").trim().toUpperCase() === trackCode.trim().toUpperCase()
  );

  if (!order) return null;

  return {
    trackCode: String(order[0] || ""),
    createdAt: String(order[1] || ""),
    name: String(order[2] || ""),
    phone: String(order[3] || ""),
    items: String(order[4] || ""),
    total: String(order[5] || ""),
    status: String(order[6] || ""),
    telegramId: String(order[7] || ""),
  };
}

export async function getOrdersByTelegramId(
  telegramId: string | number
): Promise<SheetOrderRecord[]> {
  return getOrdersByFilter(String(telegramId || ""), []);
}

export async function getOrdersByFilter(
  telegramId?: string,
  trackCodes: string[] = []
): Promise<SheetOrderRecord[]> {
  const spreadsheetId = getOrdersSpreadsheetId();
  const targetId = String(telegramId || "").trim();
  const codeSet = new Set(
    trackCodes.map((c) => c.trim().toUpperCase()).filter(Boolean)
  );

  if (!spreadsheetId || (!targetId && codeSet.size === 0)) return [];

  const sheets = google.sheets({ version: "v4", auth: getGoogleAuth(true) });
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: "orders!A:H",
  });

  const rows = res.data.values || [];

  return rows
    .filter((row) => {
      const rowCode = String(row[0] || "").trim().toUpperCase();
      const rowTgId = String(row[7] || "").trim();
      return (
        (targetId && rowTgId === targetId) ||
        (rowCode && codeSet.has(rowCode))
      );
    })
    .map((row) => ({
      trackCode: String(row[0] || ""),
      createdAt: String(row[1] || ""),
      name: String(row[2] || ""),
      phone: String(row[3] || ""),
      items: String(row[4] || ""),
      total: String(row[5] || ""),
      status: String(row[6] || ""),
      telegramId: String(row[7] || ""),
    }))
    .reverse();
}
