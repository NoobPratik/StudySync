import { NextRequest, NextResponse } from "next/server";
import { getApiUser } from "@/lib/session";
import { extractTextFromBuffer } from "@/lib/document-parser";
import { stripNulBytes } from "@/lib/text-sanitize";

const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25 MB
const MAX_ASSIGNMENT_CHARS = 60000;

export async function POST(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const fd = await request.formData();
    const file = fd.get("file");

    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json(
        { error: "Please select a valid non-empty document file." },
        { status: 400 },
      );
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: "File exceeds the 25 MB upload limit." },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const extracted = await extractTextFromBuffer(
      buffer,
      file.name,
      file.type || "application/octet-stream",
    );

    if (!extracted || !extracted.trim()) {
      return NextResponse.json(
        {
          error: `Could not extract readable text from "${file.name}". Supported formats: PDF (text-based), DOCX, ODT, PPTX, RTF, TXT, MD. If this is a scanned PDF or legacy binary .doc, save it as .docx / text-PDF or paste the text directly.`,
        },
        { status: 400 },
      );
    }

    const trimmed = stripNulBytes(extracted).trim();
    const truncated = trimmed.length > MAX_ASSIGNMENT_CHARS;
    const text = trimmed.slice(0, MAX_ASSIGNMENT_CHARS);
    const wordCount = text.split(/\s+/).filter(Boolean).length;
    const pageMatches = text.match(/^\[(?:Page|Slide)\s+\d+\]/gm);
    const pageCount = pageMatches ? pageMatches.length : null;

    return NextResponse.json({
      text,
      fileName: stripNulBytes(file.name),
      charCount: text.length,
      wordCount,
      pageCount,
      truncated,
    });
  } catch (err) {
    console.error("POST /api/deadlines/parse error:", err);
    return NextResponse.json(
      { error: "Failed to parse assignment document." },
      { status: 500 },
    );
  }
}
