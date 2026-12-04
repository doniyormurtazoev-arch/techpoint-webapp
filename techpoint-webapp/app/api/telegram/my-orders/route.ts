import { NextResponse } from "next/server";
import { getOrdersByTelegramId } from "@/lib/googleSheets";
import { formatOrderStatus } from "@/lib/orderStatus";
import { sendTelegramToChat } from "@/lib/telegram";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const chatId = body?.message?.chat?.id;

    if (!chatId) {
      return NextResponse.json({ error: "Missing chat.id" }, { status: 400 });
    }

    const orders = await getOrdersByTelegramId(chatId);

    let text = "📦 Ваши заказы:\n\n";

    if (!orders.length) {
      text = "❌ У вас пока нет заказов";
    } else {
      text += orders
        .slice(0, 10)
        .map(
          (o, i) =>
            `${i + 1}. ${o.trackCode}\nСтатус: ${formatOrderStatus(o.status)}\nСумма: ${o.total} сум`
        )
        .join("\n\n");
    }

    await sendTelegramToChat(chatId, text);

    return NextResponse.json({ ok: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
