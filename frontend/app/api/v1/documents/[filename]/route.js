import { NextResponse } from "next/server";
import { deleteDocument } from "../../../../../lib/server/backend";

export async function DELETE(_request, context) {
  try {
    const { filename } = await context.params;
    const decoded = decodeURIComponent(filename);
    const result = await deleteDocument(decoded);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { detail: err.message || "Failed to delete document." },
      { status: err.status || 503 }
    );
  }
}
