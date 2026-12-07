import { NextResponse } from "next/server";
import {
  addKnowledgeEntry,
  listKnowledgeBase,
} from "../../../../lib/server/backend";

export const dynamic = "force-dynamic";

export async function GET() {
  const items = listKnowledgeBase();
  return NextResponse.json({ total: items.length, items });
}

export async function POST(request) {
  try {
    const body = await request.json();
    const entry = addKnowledgeEntry(body?.content);
    return NextResponse.json(entry);
  } catch (err) {
    return NextResponse.json(
      { detail: err.message || "Invalid policy entry." },
      { status: 400 }
    );
  }
}
