import { NextResponse } from "next/server";
import { getOrderByTrackCode } from "@/lib/googleSheets";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const trackCode = searchParams.get("trackCode");

    if (!trackCode) {
      return NextResponse.json({ error: "No trackCode" }, { status: 400 });
    }

    const order = await getOrderByTrackCode(trackCode);

    if (!order) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json({
      trackCode: order.trackCode,
      createdAt: order.createdAt,
      name: order.name,
      phone: order.phone,
      items: order.items,
      total: order.total,
      status: order.status,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
