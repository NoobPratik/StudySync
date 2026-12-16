import { NextRequest, NextResponse } from "next/server";
import path from "path";
import fs from "fs/promises";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";
import { extractTextFromBuffer } from "@/lib/document-parser";
import { ensureActiveTerm } from "@/lib/terms";
import { stripNulBytesOrNull } from "@/lib/text-sanitize";

const UPLOAD_ROOT = path.resolve(
  process.cwd(),
  process.env.UPLOAD_DIR || "./uploads",
);
const MAX_DOC_SIZE = 25 * 1024 * 1024; // 25 MB
const MAX_IMAGE_SIZE = 8 * 1024 * 1024; // 8 MB

function countPages(text: string | null): number | null {
  if (!text) return null;
  const matches = text.match(/\[(?:Page|Slide)\s+\d+\]/gi);
  return matches ? matches.length : null;
}

export async function POST(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const saveToNotes = String(formData.get("saveToNotes") || "") === "true";
    const subjectIdRaw = formData.get("subjectId");
    const subjectId =
      typeof subjectIdRaw === "string" &&
      subjectIdRaw.trim() &&
      subjectIdRaw !== "AUTO"
        ? subjectIdRaw.trim()
        : null;

    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "File is required" }, { status: 400 });
    }
    if (file.size === 0) {
      return NextResponse.json({ error: "File is empty" }, { status: 400 });
    }

    const ext = path.extname(file.name).toLowerCase();
    const mime = (file.type || "").toLowerCase();
    const isImage =
      mime.startsWith("image/") ||
      [".png", ".jpg", ".jpeg", ".webp", ".gif"].includes(ext);

    if (isImage) {
      if (file.size > MAX_IMAGE_SIZE) {
        return NextResponse.json(
          { error: "Image must be 8 MB or smaller" },
          { status: 400 },
        );
      }
      const bytes = Buffer.from(await file.arrayBuffer());
      const safeMime =
        mime && mime.startsWith("image/")
          ? mime
          : ext === ".png"
            ? "image/png"
            : ext === ".webp"
              ? "image/webp"
              : ext === ".gif"
                ? "image/gif"
                : "image/jpeg";
      const imageDataUrl = `data:${safeMime};base64,${bytes.toString("base64")}`;

      return NextResponse.json({
        attachment: {
          id: `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          kind: "image" as const,
          fileName: file.name,
          mimeType: safeMime,
          charCount: 0,
          pageCount: null,
          imageDataUrl,
        },
      });
    }

    if (file.size > MAX_DOC_SIZE) {
      return NextResponse.json(
        { error: "Document must be 25 MB or smaller" },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const extractedText = await extractTextFromBuffer(
      buffer,
      file.name,
      file.type,
    );

    if (!extractedText) {
      return NextResponse.json(
        {
          error:
            "Could not extract text from this file. Supported formats: PDF, DOCX, PPTX, TXT, MD, CSV, ODT, RTF, or Images.",
        },
        { status: 400 },
      );
    }

    let createdNoteId: string | undefined;
    if (saveToNotes) {
      const activeTerm = await ensureActiveTerm(user.id);
      const userDir = path.join(UPLOAD_ROOT, user.id);
      await fs.mkdir(userDir, { recursive: true });
      const safeName = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      const absPath = path.join(userDir, safeName);
      await fs.writeFile(absPath, buffer);
      const relPath = path.relative(UPLOAD_ROOT, absPath);
      const cleanTitle = file.name.replace(/\.[^.]+$/, "").slice(0, 140);

      const note = await prisma.note.create({
        data: {
          userId: user.id,
          termId: activeTerm.id,
          subjectId,
          title: cleanTitle || file.name,
          fileName: file.name,
          fileType: file.type || ext.replace(".", "") || "application/octet-stream",
          fileSize: file.size,
          filePath: relPath,
          extractedText: stripNulBytesOrNull(extractedText),
        },
        select: { id: true },
      });
      createdNoteId = note.id;
    }

    return NextResponse.json({
      attachment: {
        id: `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        kind: createdNoteId ? ("note" as const) : ("document" as const),
        fileName: file.name,
        mimeType: file.type || "application/octet-stream",
        charCount: extractedText.length,
        pageCount: countPages(extractedText),
        extractedText: createdNoteId ? undefined : extractedText,
        noteId: createdNoteId,
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Failed to process attachment" },
      { status: 500 },
    );
  }
}
