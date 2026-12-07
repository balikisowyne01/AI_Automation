import { NextResponse } from "next/server";
import { triageSingleTicket } from "../../../../lib/server/backend";

export async function POST(request) {
  try {
    const body = await request.json();
    const message = String(body?.message || "").trim();
    if (message.length < 5) {
      return NextResponse.json(
        { detail: "Message must be at least 5 characters long." },
        { status: 422 }
      );
    }
    const result = await triageSingleTicket({
      message,
      customer_email: body?.customer_email || null,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { detail: err.message || "Triage request failed." },
      { status: err.status || 503 }
    );
  }
}
