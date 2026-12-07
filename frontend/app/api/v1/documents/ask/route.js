import { NextResponse } from "next/server";
import { askPgvectorDocs } from "../../../../../lib/server/backend";

export async function POST(request) {
  try {
    const body = await request.json();
    const question = String(body?.question || "").trim();
    const topK = Math.min(10, Math.max(1, Number(body?.top_k ?? 5)));
    if (question.length < 3) {
      return NextResponse.json(
        { detail: "Question must be at least 3 characters long." },
        { status: 422 }
      );
    }
    const result = await askPgvectorDocs(question, topK);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { detail: err.message || "PDF RAG query failed." },
      { status: err.status || 503 }
    );
  }
}
