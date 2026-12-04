import { NextResponse } from "next/server";
import { getOrdersByFilter } from "@/lib/googleSheets";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const telegramId = searchParams.get("telegramId") || "";
    const trackCodesParam = searchParams.get("trackCodes") || "";
    const trackCodes = trackCodesParam
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    if (!telegramId && trackCodes.length === 0) {
      return NextResponse.json({ orders: [] });
    }

    const orders = await getOrdersByFilter(telegramId, trackCodes);
    return NextResponse.json({ orders });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
