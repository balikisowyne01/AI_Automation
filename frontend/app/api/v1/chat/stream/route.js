import { NextResponse } from "next/server";
import { createChatStream } from "../../../../../lib/server/backend";

export async function POST(request) {
  try {
    const body = await request.json();
    const prompt = String(body?.prompt || "").trim();
    if (prompt.length < 2) {
      return NextResponse.json(
        { detail: "Prompt must be at least 2 characters long." },
        { status: 422 }
      );
    }
    const stream = await createChatStream({
      prompt,
      system_instruction: body?.system_instruction || null,
      temperature: body?.temperature ?? 0.4,
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { detail: err.message || "Streaming chat failed." },
      { status: err.status || 503 }
    );
  }
}
