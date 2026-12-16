import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";
import {
  buildCourseStudyContext,
  callAiChat,
  callAiChatStream,
  compactChatHistory,
  computeAiBudgets,
  formatMessagesForLog,
  getStudentProfileContext,
  getUserAiConfig,
} from "@/lib/ai";
import { AI_PROMPTS } from "@/lib/ai-prompts";
import { ensureActiveTerm } from "@/lib/terms";
import { formatSearchResultsForPrompt, searchWebTool } from "@/lib/web-search";
import { createNoteToolExecutor, NOTE_READER_TOOLS } from "@/lib/note-tools";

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

    // Enforce single-topic thread isolation: if user switched topics (or moved
    // between general chat and a specific topic), start a fresh thread so the
    // previous topic's conversation stays clean and re-learnable on its own.
    if (thread && chronologicalMessages.length > 0) {
      const switchedTopic =
        (reqTopicId !== undefined &&
          reqTopicId !== null &&
          reqTopicId !== thread.topicId) ||
        (reqTopicId === null && thread.topicId !== null);
      if (switchedTopic) {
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
    if (action === "chat" && !queryText) {
      return NextResponse.json(
        { error: "Message is required" },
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

    const studyCtx = await buildCourseStudyContext({
      userId: user.id,
      query: retrievalQuery,
      subjectId: effectiveSubjectId,
      moduleId: effectiveModuleId,
      topicId: effectiveTopicId,
      maxMaterialChars: budgets.tutorMaterialChars,
    });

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

    const hasUploadedNotes = studyCtx.notesInventory.length > 0;
    const notesInventoryText = studyCtx.notesInventory
      .map(
        (n) =>
          `- noteId="${n.id}" | "${n.title}" (${n.fileName}${n.totalPages ? `, ${n.totalPages} pages` : ""}, ${n.charCount} chars)`,
      )
      .join("\n");
    const pageHintText =
      studyCtx.topic?.startPage != null
        ? `Pages ${studyCtx.topic.startPage}${studyCtx.topic.endPage != null && studyCtx.topic.endPage !== studyCtx.topic.startPage ? `–${studyCtx.topic.endPage}` : ""}`
        : null;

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
      aiRequest = AI_PROMPTS.mockTopicQuestions({
        subjectName: studyCtx.subject.name,
        moduleName: studyCtx.module.name,
        topicName: studyCtx.topic.name,
        materialExcerpts: studyCtx.materialExcerpts,
        notesInventory: notesInventoryText,
        hasUploadedNotes,
        customInstructions: cfg.customInstructions,
        history: historyMessages,
        think,
      });
    } else {
      let webBlock = "";
      if (useWebSearch) {
        const searchQuery = [
          studyCtx.subject?.name,
          studyCtx.topic?.name,
          queryText,
        ]
          .filter(Boolean)
          .join(" ");
        webSources = await searchWebTool(searchQuery, 4);
        if (webSources.length > 0) {
          webBlock = `\n--- WEB SEARCH RESULTS ---\n${formatSearchResultsForPrompt(webSources)}`;
        }
      }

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
        webBlock,
        history: historyMessages,
        message: queryText,
        think,
      });
    }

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
          subjectId: studyCtx.subject?.id || null,
          moduleId: studyCtx.module?.id || null,
          topicId: studyCtx.topic?.id || null,
          mode: studyCtx.topic ? "TOPIC_STUDY" : "COURSE",
          title: threadTitle,
        },
        include: { messages: true },
      });
    } else {
      await prisma.chatThread.update({
        where: { id: thread.id },
        data: {
          subjectId: studyCtx.subject?.id ?? thread.subjectId,
          moduleId: studyCtx.module?.id ?? thread.moduleId,
          topicId: studyCtx.topic?.id ?? thread.topicId,
          mode: studyCtx.topic ? "TOPIC_STUDY" : thread.mode,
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

            const noteTools = hasUploadedNotes
              ? createNoteToolExecutor({
                userId,
                termId: studyCtx.termId,
                subjectId: studyCtx.subject?.id || null,
                initialOpenedNotes: studyCtx.openedNotes,
                onProgress: (line) => sendEvent("thinking", { text: `${line}\n` }),
              })
              : null;

            const { content: reply, model } = await callAiChatStream({
              userId,
              logFeature: `chat_${action}`,
              signal: request.signal,
              ...aiRequest,
              tools: noteTools ? NOTE_READER_TOOLS : undefined,
              onToolCall: noteTools ? noteTools.execute : undefined,
              maxToolRounds: 5,
              onThinking: (text) => sendEvent("thinking", { text }),
              onToken: (text) => sendEvent("token", { text }),
            });

            const finalOpenedNotes = noteTools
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

    const syncNoteTools = hasUploadedNotes
      ? createNoteToolExecutor({
        userId: user.id,
        termId: studyCtx.termId,
        subjectId: studyCtx.subject?.id || null,
        initialOpenedNotes: studyCtx.openedNotes,
      })
      : null;

    const { content: reply, model } = await callAiChat({
      userId: user.id,
      logFeature: `chat_${action}`,
      ...aiRequest,
      tools: syncNoteTools ? NOTE_READER_TOOLS : undefined,
      onToolCall: syncNoteTools ? syncNoteTools.execute : undefined,
      maxToolRounds: 5,
    });

    const finalOpenedNotes = syncNoteTools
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
