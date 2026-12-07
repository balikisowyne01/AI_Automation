import { NextResponse } from "next/server";
import { runSupportAgentDetailed } from "../../../../lib/server/backend";

export async function POST(request) {
  try {
    const body = await request.json();
    const question = String(body?.question || "").trim();
    if (question.length < 2) {
      return NextResponse.json(
        { detail: "Question must be at least 2 characters long." },
        { status: 422 }
      );
    }
    const result = await runSupportAgentDetailed(question);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { detail: err.message || "Support agent failed." },
      { status: err.status || 503 }
    );
  }
}
