import { NextRequest, NextResponse } from "next/server";
import path from "path";
import fs from "fs/promises";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";
import { ensureActiveTerm } from "@/lib/terms";
import { extractTextFromBuffer } from "@/lib/document-parser";
import { stripNulBytesOrNull } from "@/lib/text-sanitize";
import { reindexUserNotes } from "@/lib/vector-search";

const UPLOAD_ROOT = path.resolve(
  process.cwd(),
  process.env.UPLOAD_DIR || "./uploads",
);

const reindexBodySchema = z.object({
  noteId: z.string().min(1).optional(),
  subjectId: z.string().min(1).optional(),
  force: z.boolean().optional(),
  reparse: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let rawBody: unknown = {};
  try {
    const text = await request.text();
    rawBody = text.trim() ? JSON.parse(text) : {};
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = reindexBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid reindex request" },
      { status: 400 },
    );
  }

  const { noteId, subjectId, force = true, reparse = false } = parsed.data;
  const activeTerm = noteId ? null : await ensureActiveTerm(user.id);

  if (noteId) {
    const owned = await prisma.note.findFirst({
      where: { id: noteId, userId: user.id },
      select: { id: true },
    });
    if (!owned) {
      return NextResponse.json({ error: "Note not found" }, { status: 404 });
    }
  }

  if (reparse) {
    const notesToReparse = await prisma.note.findMany({
      where: {
        userId: user.id,
        ...(noteId ? { id: noteId } : {}),
        ...(activeTerm ? { termId: activeTerm.id } : {}),
        ...(subjectId ? { subjectId } : {}),
      },
      select: {
        id: true,
        fileName: true,
        fileType: true,
        filePath: true,
      },
    });

    for (const note of notesToReparse) {
      const fullPath = path.resolve(UPLOAD_ROOT, note.filePath);
      if (!fullPath.startsWith(UPLOAD_ROOT)) continue;
      const buffer = await fs.readFile(fullPath).catch(() => null);
      if (!buffer) continue;
      const extracted = await extractTextFromBuffer(
        buffer,
        note.fileName,
        note.fileType,
      );
      if (extracted) {
        await prisma.note.update({
          where: { id: note.id },
          data: { extractedText: stripNulBytesOrNull(extracted) },
        });
      }
    }
  }

  const summary = await reindexUserNotes(user.id, {
    noteId,
    subjectId,
    termId: activeTerm?.id,
    force: reparse ? true : force,
  });

  return NextResponse.json({
    success: true,
    ...summary,
  });
}
