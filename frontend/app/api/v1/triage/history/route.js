import { NextResponse } from "next/server";
import {
  clearTriageHistory,
  getTriageHistory,
} from "../../../../../lib/server/backend";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const limit = Number(searchParams.get("limit") || 50);
  return NextResponse.json(getTriageHistory(limit));
}

export async function DELETE() {
  return NextResponse.json(clearTriageHistory());
}
