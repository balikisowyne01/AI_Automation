import { NextResponse } from "next/server";
import { getSystemStatus } from "../../../../lib/server/backend";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(getSystemStatus());
}
