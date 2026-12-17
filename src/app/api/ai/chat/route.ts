import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";
import {
  buildCourseStudyContext,
  buildGlobalWorkspaceSnapshot,
  callAiChat,
  callAiChatStream,
  compactChatHistory,
  computeAiBudgets,
  ensureNoteText,
  formatMessagesForLog,
  getStudentProfileContext,
  getUserAiConfig,
  type AiMessageContent,
} from "@/lib/ai";
import { AI_PROMPTS } from "@/lib/ai-prompts";
import { ensureActiveTerm } from "@/lib/terms";
import { formatSearchResultsForPrompt, searchWebTool } from "@/lib/web-search";
import { createNoteToolExecutor, MATH_COMPUTE_TOOL, NOTE_READER_TOOLS } from "@/lib/note-tools";
import { cleanExtractedDocumentText } from "@/lib/text-sanitize";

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
  messages: { orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }] },
};

export async function GET() {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const activeTerm = await ensureActiveTerm(user.id);
  const threads = await prisma.chatThread.findMany({
    where: { userId: user.id, termId: activeTerm.id },
    include: THREAD_INCLUDE,
    orderBy: { updatedAt: "desc" },
  });

  return NextResponse.json({ threads });
}

const chatAttachmentSchema = z.object({
  id: z.string().min(1).max(120),
  kind: z.enum(["document", "image", "note"]),
  fileName: z.string().min(1).max(240),
  mimeType: z.string().max(120).optional(),
  charCount: z.number().int().nonnegative().optional(),
  pageCount: z.number().int().nonnegative().nullable().optional(),
  extractedText: z.string().max(160000).optional(),
  imageDataUrl: z.string().max(12000000).optional(),
  noteId: z.string().optional(),
});

type PersistedThreadAttachment = {
  id: string;
  kind: "document" | "note";
  fileName: string;
  charCount: number;
  pageCount?: number | null;
  extractedText?: string;
  noteId?: string;
};

function parseThreadAttachments(raw?: string | null): PersistedThreadAttachment[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr) ? (arr as PersistedThreadAttachment[]) : [];
  } catch {
    return [];
  }
}

const sendMessageSchema = z.object({
  threadId: z.string().optional().nullable(),
  subjectId: z.string().optional().nullable(),
  moduleId: z.string().optional().nullable(),
  topicId: z.string().optional().nullable(),
  action: z
    .enum(["chat", "explain", "quiz", "mock", "regenerate"])
    .optional()
    .default("chat"),
  message: z.string().max(4000).optional().default(""),
  attachments: z.array(chatAttachmentSchema).max(8).optional().default([]),
  useWebSearch: z.boolean().optional().default(false),
  think: z.boolean().optional(),
  stream: z.boolean().optional().default(false),
});

export async function POST(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const parsed = sendMessageSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid request" },
        { status: 400 },
      );
    }

    const {
      threadId,
      subjectId: reqSubjectId,
      moduleId: reqModuleId,
      topicId: reqTopicId,
      action,
      message: rawMessage,
      attachments: reqAttachments,
      useWebSearch,
      think,
      stream,
    } = parsed.data;

    let thread = threadId
      ? await prisma.chatThread.findFirst({
          where: { id: threadId, userId: user.id },
          include: {
            messages: {
              orderBy: [{ createdAt: "desc" }, { id: "desc" }],
              take: 100,
            },
          },
        })
      : null;

    const chronologicalMessages = thread
      ? [...thread.messages].reverse()
      : [];

    // Enforce single-topic / mode thread isolation: if user switched topics or
    // switched between Global Chat and a specific subject/topic, start a fresh thread.
    if (thread && chronologicalMessages.length > 0) {
      const switchedTopic =
        (reqTopicId !== undefined &&
          reqTopicId !== null &&
          reqTopicId !== thread.topicId) ||
        (reqTopicId === null && thread.topicId !== null);
      const switchedSubjectScope =
        (reqSubjectId === null && thread.subjectId !== null) ||
        (reqSubjectId !== undefined &&
          reqSubjectId !== null &&
          thread.subjectId === null &&
          thread.mode === "GLOBAL");
      if (switchedTopic || switchedSubjectScope) {
        thread = null;
      }
    }

    const activeChronologicalMessages = thread ? chronologicalMessages : [];
    const effectiveSubjectId =
      reqSubjectId !== undefined ? reqSubjectId : thread?.subjectId ?? null;
    const effectiveModuleId =
      reqModuleId !== undefined ? reqModuleId : thread?.moduleId ?? null;
    const effectiveTopicId =
      reqTopicId !== undefined ? reqTopicId : thread?.topicId ?? null;

    const queryText = rawMessage.trim();
    if (action === "chat" && !queryText && reqAttachments.length === 0) {
      return NextResponse.json(
        { error: "Message or attachment is required" },
        { status: 400 },
      );
    }

    const activeTerm = await ensureActiveTerm(user.id);
    const [cfg, studentProfile] = await Promise.all([
      getUserAiConfig(user.id),
      getStudentProfileContext(user.id),
    ]);
    const budgets = computeAiBudgets(cfg.contextWindow);

    // Enrich retrieval query for short conversational follow-ups (e.g. "ok give me the answers")
    // when no topicId is pinned so note search stays anchored to the chat's subject/concept.
    const isShortFollowUp =
      activeChronologicalMessages.length > 0 &&
      (queryText.length < 70 ||
        /\b(answer|answers|hint|hints|solution|solutions|check|grade|again|q\d+)\b/i.test(
          queryText,
        ));
    const retrievalQuery =
      !effectiveTopicId && isShortFollowUp
        ? [
            queryText,
            ...activeChronologicalMessages
              .slice(-4)
              .map((m) => m.content.slice(0, 180)),
          ].join(" ")
        : queryText || "explain topic";

    const isGlobalMode =
      action === "chat" &&
      !effectiveSubjectId &&
      !effectiveModuleId &&
      !effectiveTopicId;

    const [studyCtx, globalSnapshot] = await Promise.all([
      buildCourseStudyContext({
        userId: user.id,
        query: retrievalQuery,
        subjectId: effectiveSubjectId,
        moduleId: effectiveModuleId,
        topicId: effectiveTopicId,
        maxMaterialChars: budgets.tutorMaterialChars,
        skipPreloadExcerptsIfNotesExist: true,
        disableAutoScope: isGlobalMode,
      }),
      isGlobalMode ? buildGlobalWorkspaceSnapshot(user.id) : Promise.resolve(null),
    ]);

    if ((action === "explain" || action === "quiz" || action === "mock" || action === "regenerate") && !studyCtx.topic) {
      return NextResponse.json(
        { error: "Select a valid topic to study first." },
        { status: 400 },
      );
    }

    // Build user display prompt and AI request payload
    let userDisplayMessage = queryText;
    let aiRequest: ReturnType<typeof AI_PROMPTS.courseChat>;
    let webSources: Array<{ title: string; url: string; snippet: string }> = [];

    const historyMessages = compactChatHistory(
      activeChronologicalMessages.map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      })),
      {
        maxChars: budgets.tutorHistoryChars,
        maxMessages: budgets.tutorHistoryMaxMessages,
        minRecentVerbatim: 8,
      },
    );

    const effectiveNotesInventory =
      isGlobalMode && globalSnapshot
        ? globalSnapshot.notesInventory
        : studyCtx.notesInventory;
    const hasUploadedNotes = effectiveNotesInventory.length > 0;
    const notesInventoryText = effectiveNotesInventory
      .map(
        (n) =>
          `- noteId="${n.id}" | "${n.title}"${n.subjectName ? ` [${n.subjectName}]` : ""} (${n.fileName}${n.totalPages ? `, ${n.totalPages} pages` : ""}, ${n.charCount} chars)`,
      )
      .join("\n");
    const pageHintText =
      studyCtx.topic?.startPage != null
        ? `Pages ${studyCtx.topic.startPage}${studyCtx.topic.endPage != null && studyCtx.topic.endPage !== studyCtx.topic.startPage ? `–${studyCtx.topic.endPage}` : ""}${studyCtx.topic.sourceNoteId ? ` (noteId="${studyCtx.topic.sourceNoteId}")` : ""}`
        : null;

    // Resolve persisted + newly attached context documents/notes/images
    const existingThreadAttachments = thread
      ? parseThreadAttachments(thread.attachmentsJson)
      : [];
    const mergedAttachmentsMap = new Map<string, PersistedThreadAttachment>();
    for (const att of existingThreadAttachments) {
      mergedAttachmentsMap.set(att.id, att);
    }

    const imageAttachments: Array<{ fileName: string; imageDataUrl: string }> = [];
    const noteIdsToLoad: string[] = [];

    for (const att of reqAttachments) {
      if (att.kind === "image" && att.imageDataUrl) {
        imageAttachments.push({
          fileName: att.fileName,
          imageDataUrl: att.imageDataUrl,
        });
      } else if (att.kind === "note" && att.noteId) {
        noteIdsToLoad.push(att.noteId);
        mergedAttachmentsMap.set(att.id, {
          id: att.id,
          kind: "note",
          fileName: att.fileName,
          charCount: att.charCount || 0,
          pageCount: att.pageCount ?? null,
          noteId: att.noteId,
        });
      } else if (att.kind === "document" && att.extractedText) {
        mergedAttachmentsMap.set(att.id, {
          id: att.id,
          kind: "document",
          fileName: att.fileName,
          charCount: att.extractedText.length,
          pageCount: att.pageCount ?? null,
          extractedText: att.extractedText.slice(0, 80000),
        });
      }
    }

    for (const att of mergedAttachmentsMap.values()) {
      if (att.kind === "note" && att.noteId && !noteIdsToLoad.includes(att.noteId)) {
        noteIdsToLoad.push(att.noteId);
      }
    }

    const loadedNoteTextById = new Map<string, string>();
    if (noteIdsToLoad.length > 0) {
      const dbNotes = await prisma.note.findMany({
        where: { id: { in: noteIdsToLoad }, userId: user.id },
      });
      for (const n of dbNotes) {
        const text = (await ensureNoteText(n)) || "";
        if (text) loadedNoteTextById.set(n.id, text);
      }
    }

    const persistedThreadAttachments = Array.from(mergedAttachmentsMap.values()).slice(0, 8);
    const attachmentBudget = Math.min(Math.max(budgets.tutorMaterialChars, 12000), 28000);
    let remainingAttBudget = attachmentBudget;
    const attachmentPromptSections: string[] = [];

    for (const att of persistedThreadAttachments) {
      if (remainingAttBudget < 400) break;
      const fullText =
        att.kind === "note" && att.noteId
          ? loadedNoteTextById.get(att.noteId) || ""
          : att.extractedText || "";
      if (!fullText) continue;
      const perItemLimit = Math.min(
        remainingAttBudget,
        Math.round(attachmentBudget / Math.max(1, persistedThreadAttachments.length)),
      );
      const clipped =
        fullText.length > perItemLimit
          ? `${fullText.slice(0, perItemLimit)}\n...[clipped for context budget]`
          : fullText;
      attachmentPromptSections.push(
        `[Attached ${att.kind === "note" ? "Course Note" : "File"}: ${att.fileName}]\n${clipped}`,
      );
      remainingAttBudget -= clipped.length;
    }

    const attachmentsBlock =
      attachmentPromptSections.length > 0
        ? `\n\n=== ADDITIONAL ATTACHED DOCUMENTS & CONTEXT ===\n${attachmentPromptSections.join("\n\n---\n\n")}`
        : "";

    let webBlock = "";
    if (useWebSearch) {
      const searchQuery = [
        studyCtx.subject?.name,
        studyCtx.topic?.name,
        queryText || studyCtx.topic?.name,
      ]
        .filter(Boolean)
        .join(" ");
      if (searchQuery) {
        webSources = await searchWebTool(searchQuery, 4);
        if (webSources.length > 0) {
          webBlock = `\n\n--- WEB SEARCH RESULTS ---\n${formatSearchResultsForPrompt(webSources)}`;
        }
      }
    }

    const effectiveUserPromptText =
      queryText ||
      (imageAttachments.length > 0
        ? "Analyze the attached image(s) in the context of this course."
        : "Summarize and explain the attached document(s) in the context of this course.");

    const userContentForAi: AiMessageContent =
      imageAttachments.length > 0
        ? [
            { type: "text", text: effectiveUserPromptText },
            ...imageAttachments.map((img) => ({
              type: "image_url" as const,
              image_url: { url: img.imageDataUrl },
            })),
          ]
        : effectiveUserPromptText;

    if (
      (action === "explain" || action === "regenerate") &&
      studyCtx.topic &&
      studyCtx.module &&
      studyCtx.subject
    ) {
      userDisplayMessage =
        action === "regenerate"
          ? `Re-explain: ${studyCtx.topic.name}`
          : `Explain: ${studyCtx.topic.name}`;

      aiRequest = AI_PROMPTS.explainTopic({
        subjectName: studyCtx.subject.name,
        moduleName: studyCtx.module.name,
        topicName: studyCtx.topic.name,
        topicIndex: studyCtx.topic.index,
        totalTopics: studyCtx.topic.total,
        moduleRoadmap: studyCtx.moduleRoadmap,
        materialExcerpts: studyCtx.materialExcerpts,
        notesInventory: notesInventoryText,
        pageHint: pageHintText,
        hasUploadedNotes,
        regenerateHint: action === "regenerate",
        customInstructions: cfg.customInstructions,
        attachmentsBlock,
        webBlock,
        history: historyMessages,
        think,
      });
    } else if (
      action === "quiz" &&
      studyCtx.topic &&
      studyCtx.module &&
      studyCtx.subject
    ) {
      userDisplayMessage = `Quiz me on: ${studyCtx.topic.name}`;
      aiRequest = AI_PROMPTS.quizTopic({
        subjectName: studyCtx.subject.name,
        moduleName: studyCtx.module.name,
        topicName: studyCtx.topic.name,
        materialExcerpts: studyCtx.materialExcerpts,
        notesInventory: notesInventoryText,
        hasUploadedNotes,
        customInstructions: cfg.customInstructions,
        attachmentsBlock,
        history: historyMessages,
        think,
      });
    } else if (
      action === "mock" &&
      studyCtx.topic &&
      studyCtx.module &&
      studyCtx.subject
    ) {
      userDisplayMessage = `Mock exam questions: ${studyCtx.topic.name}`;

      // Pull compact PYQ Question Archetypes matching this topic/module without filling context with raw papers
      let pyqArchetypesBlock = "";
      const subjectArchetypes = await prisma.questionArchetype.findMany({
        where: { userId: user.id, subjectId: studyCtx.subject.id },
        orderBy: [{ frequency: "desc" }, { updatedAt: "desc" }],
        take: 40,
      });

      if (subjectArchetypes.length > 0) {
        const topicWords = studyCtx.topic.name
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, " ")
          .split(/\s+/)
          .filter((w) => w.length >= 3);

        const rankedArch = subjectArchetypes
          .map((arch) => {
            let sc = arch.moduleId === studyCtx.module!.id ? 25 : 0;
            const hay = `${arch.title} ${arch.topicTags} ${arch.cognitiveAction}`.toLowerCase();
            for (const w of topicWords) {
              if (hay.includes(w)) sc += 12;
            }
            return { arch, sc };
          })
          .sort((a, b) => b.sc - a.sc || b.arch.frequency - a.arch.frequency);

        const matched = rankedArch.filter((x) => x.sc > 0).slice(0, 6);
        const chosen = matched.length > 0 ? matched : rankedArch.slice(0, 4);

        const styleCounts = new Map<string, number>();
        for (const a of subjectArchetypes) {
          styleCounts.set(a.questionStyle, (styleCounts.get(a.questionStyle) || 0) + a.frequency);
        }
        const styleSummary = Array.from(styleCounts.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([st, cnt]) => `${st}: ${cnt}`)
          .join(", ");

        pyqArchetypesBlock = [
          `Subject PYQ Style Distribution: ${styleSummary}`,
          ...chosen.map(
            ({ arch }, i) =>
              `${i + 1}. [${arch.questionStyle}, ~${arch.typicalMarks}M, seen ${arch.frequency}x] ${arch.title}\n   Action: ${arch.cognitiveAction}\n   Pattern: ${arch.templateStructure}\n   Example: ${arch.examplePrompt.slice(0, 260)}`,
          ),
        ].join("\n");
      } else {
        const fallbackSample = await prisma.samplePaper.findFirst({
          where: { userId: user.id, subjectId: studyCtx.subject.id },
          orderBy: { createdAt: "desc" },
          select: { title: true, extractedText: true },
        });
        if (fallbackSample?.extractedText) {
          const cleanedSample = cleanExtractedDocumentText(fallbackSample.extractedText);
          pyqArchetypesBlock = `Sample Paper Excerpt (${fallbackSample.title} — match this question-solving style):\n${cleanedSample.slice(0, 1800)}`;
        }
      }

      aiRequest = AI_PROMPTS.mockTopicQuestions({
        subjectName: studyCtx.subject.name,
        moduleName: studyCtx.module.name,
        topicName: studyCtx.topic.name,
        pageHint: pageHintText,
        materialExcerpts: studyCtx.materialExcerpts,
        notesInventory: notesInventoryText,
        hasUploadedNotes,
        pyqArchetypesBlock,
        customInstructions: cfg.customInstructions,
        attachmentsBlock,
        history: historyMessages,
        think,
      });
    } else if (isGlobalMode && globalSnapshot) {
      userDisplayMessage = effectiveUserPromptText;
      aiRequest = AI_PROMPTS.globalChat({
        studentProfileLine: studentProfile.summaryLine,
        customInstructions: cfg.customInstructions,
        workspaceSnapshot: globalSnapshot.snapshotText,
        notesInventory: notesInventoryText,
        hasUploadedNotes,
        attachmentsBlock,
        webBlock,
        history: historyMessages,
        message: effectiveUserPromptText,
        userContent: userContentForAi,
        think,
      });
    } else {
      userDisplayMessage = effectiveUserPromptText;
      aiRequest = AI_PROMPTS.courseChat({
        subjectLabel: studyCtx.subject
          ? `${studyCtx.subject.name}${studyCtx.subject.code ? ` (${studyCtx.subject.code})` : ""}`
          : "General Course Material",
        moduleLabel: studyCtx.module?.name || null,
        topicLabel: studyCtx.topic?.name || null,
        pageHint: pageHintText,
        studentProfileLine: studentProfile.summaryLine,
        customInstructions: cfg.customInstructions,
        syllabusContext: studyCtx.syllabusContext,
        materialExcerpts: studyCtx.materialExcerpts,
        notesInventory: notesInventoryText,
        hasUploadedNotes,
        attachmentsBlock,
        webBlock,
        history: historyMessages,
        message: effectiveUserPromptText,
        userContent: userContentForAi,
        think,
      });
    }

    const buildToolFallbackMessages = async () => {
      if (!hasUploadedNotes) return null;
      const fallbackCtx = await buildCourseStudyContext({
        userId: user.id,
        query: retrievalQuery,
        subjectId: effectiveSubjectId,
        moduleId: effectiveModuleId,
        topicId: effectiveTopicId,
        maxMaterialChars: Math.min(budgets.tutorMaterialChars, 9000),
        skipPreloadExcerptsIfNotesExist: false,
      });
      if (!fallbackCtx.materialExcerpts) return null;
      const sysMsg = aiRequest.messages[0];
      if (!sysMsg || sysMsg.role !== "system" || typeof sysMsg.content !== "string") {
        return null;
      }
      const patchedMessages = [...aiRequest.messages];
      patchedMessages[0] = {
        ...sysMsg,
        content: `${sysMsg.content}\n\n=== FALLBACK COURSE EXCERPTS (tools unavailable on this endpoint) ===\n${fallbackCtx.materialExcerpts}`,
      };
      return patchedMessages;
    };

    const serializedAttachmentsJson =
      persistedThreadAttachments.length > 0
        ? JSON.stringify(persistedThreadAttachments)
        : null;

    const turnAttachmentMeta = reqAttachments.map((a) => ({
      id: a.id,
      kind: a.kind,
      fileName: a.fileName,
      noteId: a.noteId,
    }));

    const subjectTag = studyCtx.subject
      ? studyCtx.subject.code || studyCtx.subject.name
      : null;
    const threadTitle = studyCtx.topic
      ? `${studyCtx.topic.name}${subjectTag ? ` — ${subjectTag}` : ""}`.slice(0, 80)
      : studyCtx.module && studyCtx.subject
        ? `${studyCtx.subject.code || studyCtx.subject.name} — ${studyCtx.module.name}`.slice(0, 80)
        : studyCtx.subject
          ? `${studyCtx.subject.name}: ${userDisplayMessage}`.slice(0, 80)
          : userDisplayMessage.slice(0, 72);

    if (!thread) {
      thread = await prisma.chatThread.create({
        data: {
          userId: user.id,
          termId: activeTerm.id,
          subjectId: isGlobalMode ? null : studyCtx.subject?.id || null,
          moduleId: isGlobalMode ? null : studyCtx.module?.id || null,
          topicId: isGlobalMode ? null : studyCtx.topic?.id || null,
          mode: isGlobalMode
            ? "GLOBAL"
            : studyCtx.topic
              ? "TOPIC_STUDY"
              : "COURSE",
          title: threadTitle,
          attachmentsJson: serializedAttachmentsJson,
        },
        include: { messages: true },
      });
    } else {
      await prisma.chatThread.update({
        where: { id: thread.id },
        data: {
          subjectId: isGlobalMode ? null : studyCtx.subject?.id ?? thread.subjectId,
          moduleId: isGlobalMode ? null : studyCtx.module?.id ?? thread.moduleId,
          topicId: isGlobalMode ? null : studyCtx.topic?.id ?? thread.topicId,
          mode: isGlobalMode
            ? "GLOBAL"
            : studyCtx.topic
              ? "TOPIC_STUDY"
              : thread.mode,
          ...(serializedAttachmentsJson !== null
            ? { attachmentsJson: serializedAttachmentsJson }
            : {}),
        },
      });
    }

    const baseMetadata = {
      action,
      subjectId: studyCtx.subject?.id || null,
      subjectName: studyCtx.subject?.name || null,
      moduleId: studyCtx.module?.id || null,
      moduleName: studyCtx.module?.name || null,
      topicId: studyCtx.topic?.id || null,
      topicName: studyCtx.topic?.name || null,
      openedNotes: studyCtx.openedNotes,
      webSources,
    };

    if (stream) {
      const encoder = new TextEncoder();
      const activeThreadId = thread.id;
      const userId = user.id;

      const sseStream = new ReadableStream({
        async start(controller) {
          const sendEvent = (event: string, data: unknown) => {
            controller.enqueue(
              encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
            );
          };

          try {
            sendEvent("meta", {
              threadId: activeThreadId,
              subject: studyCtx.subject,
              module: studyCtx.module,
              topic: studyCtx.topic,
              nextTopic: studyCtx.nextTopic,
              prevTopic: studyCtx.prevTopic,
              openedNotes: studyCtx.openedNotes,
              webSources,
              debugMode: cfg.debugMode,
              model: cfg.model,
              promptPreview: cfg.debugMode
                ? formatMessagesForLog(aiRequest.messages)
                : undefined,
            });

            const tutorToolsList = hasUploadedNotes
              ? [...NOTE_READER_TOOLS, MATH_COMPUTE_TOOL]
              : [MATH_COMPUTE_TOOL];

            const noteTools = createNoteToolExecutor({
              userId,
              termId: studyCtx.termId,
              subjectId: studyCtx.subject?.id || null,
              initialOpenedNotes: studyCtx.openedNotes,
              onProgress: (line) => sendEvent("thinking", { text: `${line}\n` }),
            });

            const { content: reply, model } = await callAiChatStream({
              userId,
              logFeature: `chat_${action}`,
              signal: request.signal,
              ...aiRequest,
              tools: tutorToolsList,
              onToolCall: noteTools.execute,
              onToolsUnsupported: hasUploadedNotes ? buildToolFallbackMessages : undefined,
              maxToolRounds: 5,
              onThinking: (text) => sendEvent("thinking", { text }),
              onToken: (text) => sendEvent("token", { text }),
            });

            const finalOpenedNotes = hasUploadedNotes
              ? noteTools.getOpenedNotes()
              : studyCtx.openedNotes;

            const msgMeta = JSON.stringify({
              ...baseMetadata,
              openedNotes: finalOpenedNotes,
              model,
            });

            const userCreatedAt = new Date();
            const assistantCreatedAt = new Date(userCreatedAt.getTime() + 1);

            await prisma.chatMessage.createMany({
              data: [
                {
                  threadId: activeThreadId,
                  role: "user",
                  content: userDisplayMessage,
                  createdAt: userCreatedAt,
                  metadata: JSON.stringify({
                    action,
                    topicId: studyCtx.topic?.id || null,
                    topicName: studyCtx.topic?.name || null,
                    ...(turnAttachmentMeta.length > 0
                      ? { attachments: turnAttachmentMeta }
                      : {}),
                  }),
                },
                {
                  threadId: activeThreadId,
                  role: "assistant",
                  content: reply,
                  createdAt: assistantCreatedAt,
                  metadata: msgMeta,
                },
              ],
            });

            const updatedThread = await prisma.chatThread.update({
              where: { id: activeThreadId },
              data: { updatedAt: new Date() },
              include: THREAD_INCLUDE,
            });

            sendEvent("done", {
              thread: updatedThread,
              model,
              openedNotes: finalOpenedNotes,
              webSources,
              topic: studyCtx.topic,
              nextTopic: studyCtx.nextTopic,
            });
          } catch (err) {
            sendEvent("error", {
              error:
                err instanceof Error ? err.message : "AI stream request failed",
            });
          } finally {
            controller.close();
          }
        },
      });

      return new Response(sseStream, {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        },
      });
    }

    const syncTutorToolsList = hasUploadedNotes
      ? [...NOTE_READER_TOOLS, MATH_COMPUTE_TOOL]
      : [MATH_COMPUTE_TOOL];

    const syncNoteTools = createNoteToolExecutor({
      userId: user.id,
      termId: studyCtx.termId,
      subjectId: studyCtx.subject?.id || null,
      initialOpenedNotes: studyCtx.openedNotes,
    });

    const { content: reply, model } = await callAiChat({
      userId: user.id,
      logFeature: `chat_${action}`,
      ...aiRequest,
      tools: syncTutorToolsList,
      onToolCall: syncNoteTools.execute,
      onToolsUnsupported: hasUploadedNotes ? buildToolFallbackMessages : undefined,
      maxToolRounds: 5,
    });

    const finalOpenedNotes = hasUploadedNotes
      ? syncNoteTools.getOpenedNotes()
      : studyCtx.openedNotes;

    const userCreatedAt = new Date();
    const assistantCreatedAt = new Date(userCreatedAt.getTime() + 1);

    await prisma.chatMessage.createMany({
      data: [
        {
          threadId: thread.id,
          role: "user",
          content: userDisplayMessage,
          createdAt: userCreatedAt,
          metadata: JSON.stringify({
            action,
            topicId: studyCtx.topic?.id || null,
            topicName: studyCtx.topic?.name || null,
            ...(turnAttachmentMeta.length > 0
              ? { attachments: turnAttachmentMeta }
              : {}),
          }),
        },
        {
          threadId: thread.id,
          role: "assistant",
          content: reply,
          createdAt: assistantCreatedAt,
          metadata: JSON.stringify({
            ...baseMetadata,
            openedNotes: finalOpenedNotes,
            model,
          }),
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
      model,
      openedNotes: finalOpenedNotes,
      webSources,
      topic: studyCtx.topic,
      nextTopic: studyCtx.nextTopic,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "AI chat request failed",
      },
      { status: 400 },
    );
  }
}

const patchThreadSchema = z.object({
  threadId: z.string().min(1),
  subjectId: z.string().nullable().optional(),
  moduleId: z.string().nullable().optional(),
  topicId: z.string().nullable().optional(),
  attachments: z.array(chatAttachmentSchema).max(8).optional(),
});

export async function PATCH(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const parsed = patchThreadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const existing = await prisma.chatThread.findFirst({
      where: { id: parsed.data.threadId, userId: user.id },
    });
    if (!existing) {
      return NextResponse.json({ error: "Thread not found" }, { status: 404 });
    }

    const updated = await prisma.chatThread.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.subjectId !== undefined
          ? { subjectId: parsed.data.subjectId }
          : {}),
        ...(parsed.data.moduleId !== undefined
          ? { moduleId: parsed.data.moduleId }
          : {}),
        ...(parsed.data.topicId !== undefined
          ? { topicId: parsed.data.topicId }
          : {}),
        ...(parsed.data.attachments !== undefined
          ? {
              attachmentsJson:
                parsed.data.attachments.length > 0
                  ? JSON.stringify(parsed.data.attachments)
                  : null,
            }
          : {}),
      },
      include: THREAD_INCLUDE,
    });

    return NextResponse.json({ thread: updated });
  } catch {
    return NextResponse.json(
      { error: "Failed to update thread scope" },
      { status: 500 },
    );
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const threadId = new URL(request.url).searchParams.get("threadId");
  if (!threadId) {
    return NextResponse.json({ error: "threadId is required" }, { status: 400 });
  }

  await prisma.chatThread.deleteMany({
    where: { id: threadId, userId: user.id },
  });

  return NextResponse.json({ success: true });
}
