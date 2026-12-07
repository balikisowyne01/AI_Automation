import { NextResponse } from "next/server";
import { getAvailableTools } from "../../../../../lib/server/backend";

export async function GET() {
  return NextResponse.json({ tools: getAvailableTools() });
}
