import { NextResponse } from "next/server";
import { ingestPdf } from "../../../../../lib/server/backend";

export async function POST(request) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");
    if (!file || typeof file === "string") {
      return NextResponse.json(
        { detail: "Please attach a PDF file." },
        { status: 400 }
      );
    }
    const filename = file.name || "document.pdf";
    if (!filename.toLowerCase().endsWith(".pdf")) {
      return NextResponse.json(
        { detail: "Only PDF files are supported." },
        { status: 400 }
      );
    }
    const arrayBuffer = await file.arrayBuffer();
    if (!arrayBuffer.byteLength) {
      return NextResponse.json(
        { detail: "Uploaded PDF file is empty." },
        { status: 400 }
      );
    }
    const result = await ingestPdf(new Uint8Array(arrayBuffer), filename);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { detail: err.message || "PDF upload failed." },
      { status: err.status || 503 }
    );
  }
}
