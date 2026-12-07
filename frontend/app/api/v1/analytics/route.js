import { NextResponse } from "next/server";
import { getAnalytics } from "../../../../lib/server/backend";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(getAnalytics());
}
