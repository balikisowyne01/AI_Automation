import { NextResponse } from "next/server";
import { triageBatchTickets } from "../../../../../lib/server/backend";

export async function POST(request) {
  try {
    const body = await request.json();
    const tickets = Array.isArray(body?.tickets) ? body.tickets : [];
    const valid = tickets
      .map((t) => ({
        message: String(t?.message || "").trim(),
        customer_email: t?.customer_email || null,
      }))
      .filter((t) => t.message.length >= 5);

    if (valid.length === 0 || valid.length > 25) {
      return NextResponse.json(
        { detail: "Provide between 1 and 25 tickets (5+ characters each)." },
        { status: 422 }
      );
    }

    const result = await triageBatchTickets(valid);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { detail: err.message || "Batch triage failed." },
      { status: err.status || 503 }
    );
  }
}
