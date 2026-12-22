import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";
import { recordAiLog } from "@/lib/ai";
import { logError } from "@/lib/logger";
import { ensureActiveTerm } from "@/lib/terms";

const THREAD_INCLUDE = {
  subject: { select: { id: true, name: true, code: true, color: true } },
  module: {
    select: {
      id: true,
      name: true,
      topics: {
        orderBy: { order: "asc" as const },
        select: { id: true, name: true, isCompleted: true, order: true },
      },
    },
  },
  topic: { select: { id: true, name: true, isCompleted: true, order: true } },
  messages: {
    orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }],
  },
};

const openedNoteSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  fileName: z.string(),
  subjectName: z.string().nullable(),
});

const webSourceSchema = z.object({
  title: z.string(),
  url: z.string(),
  snippet: z.string().optional(),
});

const turnAttachmentMetaSchema = z.object({
  id: z.string(),
  kind: z.string(),
  fileName: z.string(),
  noteId: z.string().optional(),
});

const saveChatSchema = z.object({
  status: z.enum(["SUCCESS", "ERROR", "STOPPED"]).optional().default("SUCCESS"),
  existingThreadId: z.string().nullable().optional(),
  termId: z.string().optional(),
  isGlobalMode: z.boolean().optional().default(false),
  threadTitle: z.string().max(160).optional().default("AI Tutor Chat"),
  serializedAttachmentsJson: z.string().nullable().optional(),
  turnAttachmentMeta: z
    .array(turnAttachmentMetaSchema)
    .max(8)
    .optional()
    .default([]),
  userDisplayMessage: z.string().max(10000).optional().default(""),
  action: z
    .enum(["chat", "explain", "quiz", "mock", "regenerate"])
    .optional()
    .default("chat"),
  reply: z.string().max(250000).optional().default(""),
  thinking: z.string().max(250000).nullable().optional(),
  model: z.string().max(160).optional().default("local-llm"),
  durationMs: z.number().nonnegative().optional().default(0),
  errorMessage: z.string().max(4000).nullable().optional(),
  inputPromptForLog: z.string().max(200000).optional().default(""),
  openedNotes: z.array(openedNoteSchema).max(40).optional(),
  baseMetadata: z
    .object({
      action: z.string().optional(),
      subjectId: z.string().nullable().optional(),
      subjectName: z.string().nullable().optional(),
      moduleId: z.string().nullable().optional(),
      moduleName: z.string().nullable().optional(),
      topicId: z.string().nullable().optional(),
      topicName: z.string().nullable().optional(),
      openedNotes: z.array(openedNoteSchema).optional().default([]),
      webSources: z.array(webSourceSchema).optional().default([]),
    })
    .optional(),
});

export async function POST(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const parsed = saveChatSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid save payload" },
        { status: 400 },
      );
    }

    const d = parsed.data;
    const reply = d.reply.trim();

    await recordAiLog({
      userId: user.id,
      feature: `chat_${d.action}`,
      model: d.model,
      durationMs: d.durationMs,
      status: d.status,
      inputPrompt: d.inputPromptForLog || d.userDisplayMessage,
      thinking: d.thinking?.trim() || null,
      rawOutput: reply || null,
      errorMessage: d.errorMessage || null,
    });

    if (d.status !== "SUCCESS") {
      return NextResponse.json({ ok: true, logged: true });
    }

    if (!reply) {
      return NextResponse.json(
        { error: "Assistant reply cannot be empty" },
        { status: 400 },
      );
    }

    const termRow = d.termId
      ? await prisma.academicTerm.findFirst({
          where: { id: d.termId, userId: user.id },
          select: { id: true },
        })
      : null;
    const activeTermId = termRow?.id || (await ensureActiveTerm(user.id)).id;

    const baseMeta = d.baseMetadata || {
      action: d.action,
      subjectId: null,
      subjectName: null,
      moduleId: null,
      moduleName: null,
      topicId: null,
      topicName: null,
      openedNotes: [],
      webSources: [],
    };

    let thread = d.existingThreadId
      ? await prisma.chatThread.findFirst({
          where: { id: d.existingThreadId, userId: user.id },
        })
      : null;

    if (!thread) {
      thread = await prisma.chatThread.create({
        data: {
          userId: user.id,
          termId: activeTermId,
          subjectId: d.isGlobalMode ? null : baseMeta.subjectId || null,
          moduleId: d.isGlobalMode ? null : baseMeta.moduleId || null,
          topicId: d.isGlobalMode ? null : baseMeta.topicId || null,
          mode: d.isGlobalMode
            ? "GLOBAL"
            : baseMeta.topicId
              ? "TOPIC_STUDY"
              : "COURSE",
          title: d.threadTitle || "AI Tutor Chat",
          attachmentsJson: d.serializedAttachmentsJson ?? null,
        },
      });
    } else {
      await prisma.chatThread.update({
        where: { id: thread.id },
        data: {
          subjectId: d.isGlobalMode
            ? null
            : (baseMeta.subjectId ?? thread.subjectId),
          moduleId: d.isGlobalMode
            ? null
            : (baseMeta.moduleId ?? thread.moduleId),
          topicId: d.isGlobalMode ? null : (baseMeta.topicId ?? thread.topicId),
          mode: d.isGlobalMode
            ? "GLOBAL"
            : baseMeta.topicId
              ? "TOPIC_STUDY"
              : thread.mode,
          ...(d.serializedAttachmentsJson !== undefined &&
          d.serializedAttachmentsJson !== null
            ? { attachmentsJson: d.serializedAttachmentsJson }
            : {}),
        },
      });
    }

    const finalOpenedNotes = d.openedNotes ?? baseMeta.openedNotes ?? [];
    const msgMeta = JSON.stringify({
      ...baseMeta,
      action: d.action,
      openedNotes: finalOpenedNotes,
      model: d.model,
    });

    const userCreatedAt = new Date();
    const assistantCreatedAt = new Date(userCreatedAt.getTime() + 1);

    await prisma.chatMessage.createMany({
      data: [
        {
          threadId: thread.id,
          role: "user",
          content: d.userDisplayMessage,
          createdAt: userCreatedAt,
          metadata: JSON.stringify({
            action: d.action,
            topicId: baseMeta.topicId || null,
            topicName: baseMeta.topicName || null,
            ...(d.turnAttachmentMeta.length > 0
              ? { attachments: d.turnAttachmentMeta }
              : {}),
          }),
        },
        {
          threadId: thread.id,
          role: "assistant",
          content: reply,
          createdAt: assistantCreatedAt,
          metadata: msgMeta,
        },
      ],
    });

    const updatedThread = await prisma.chatThread.update({
      where: { id: thread.id },
      data: { updatedAt: new Date() },
      include: THREAD_INCLUDE,
    });

    return NextResponse.json({
      thread: updatedThread,
      model: d.model,
      openedNotes: finalOpenedNotes,
      webSources: baseMeta.webSources || [],
    });
  } catch (err) {
    logError("ai_chat_save", "save_failed", {
      userId: user.id,
      error: err,
    });
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to save AI chat response",
      },
      { status: 400 },
    );
  }
}
