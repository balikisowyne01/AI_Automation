import { NextResponse } from "next/server";
import { deleteKnowledgeEntry } from "../../../../../lib/server/backend";

export async function DELETE(_request, context) {
  try {
    const { index } = await context.params;
    const result = deleteKnowledgeEntry(Number(index));
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { detail: err.message || "Failed to delete entry." },
      { status: err.status || 404 }
    );
  }
}
