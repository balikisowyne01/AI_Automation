import { NextResponse } from "next/server";
import {
  isPgvectorConfigured,
  listDocuments,
} from "../../../../lib/server/backend";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isPgvectorConfigured()) {
    return NextResponse.json({ configured: false, documents: [] });
  }
  try {
    const documents = await listDocuments();
    return NextResponse.json({ configured: true, documents });
  } catch (err) {
    return NextResponse.json(
      { detail: err.message || "Failed to list documents." },
      { status: 503 }
    );
  }
}
