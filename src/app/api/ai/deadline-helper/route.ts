import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";
import {
  buildCourseStudyContext,
  callAiChat,
  callAiChatStream,
  computeAiBudgets,
  formatMessagesForLog,
  getStudentProfileContext,
  getUserAiConfig,
} from "@/lib/ai";
import { AI_PROMPTS } from "@/lib/ai-prompts";
import { extractTextFromBuffer } from "@/lib/document-parser";
import { stripNulBytes } from "@/lib/text-sanitize";
import { formatSearchResultsForPrompt, searchWebTool } from "@/lib/web-search";

export async function POST(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    let deadlineId = "";
    let mode = "answer";
    let customQuestions = "";
    let useWebSearch = true;
    let stream = false;
    let think = true;
    let includeProfileHeader = true;
    let uploadedText = "";

    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const fd = await request.formData();
      deadlineId = String(fd.get("deadlineId") || "");
      mode = String(fd.get("mode") || "answer");
      customQuestions = String(fd.get("questions") || "");
      useWebSearch = fd.get("useWebSearch") !== "false";
      stream = fd.get("stream") === "true";
      think = fd.get("think") !== "false";
      includeProfileHeader = fd.get("includeProfileHeader") !== "false";
      const file = fd.get("file");
      if (file instanceof File && file.size > 0) {
        const buf = Buffer.from(await file.arrayBuffer());
        const extracted = await extractTextFromBuffer(buf, file.name, file.type);
        if (extracted) uploadedText = extracted;
      }
    } else {
      const body = await request.json();
      deadlineId = typeof body.deadlineId === "string" ? body.deadlineId : "";
      mode = typeof body.mode === "string" ? body.mode : "answer";
      customQuestions =
        typeof body.questions === "string" ? body.questions : "";
      useWebSearch = body.useWebSearch !== false;
      stream = body.stream === true;
      think = body.think !== false;
      includeProfileHeader = body.includeProfileHeader !== false;
    }

    if (!deadlineId) {
      return NextResponse.json(
        { error: "deadlineId is required" },
        { status: 400 },
      );
    }

    const deadline = await prisma.deadline.findFirst({
      where: { id: deadlineId, userId: user.id },
      include: { subject: true },
    });

    if (!deadline) {
      return NextResponse.json(
        { error: "Deadline not found" },
        { status: 404 },
      );
    }

    const effectiveQuestions = stripNulBytes(
      [
        uploadedText || "",
        customQuestions.trim() || deadline.questions || "",
      ]
        .filter(Boolean)
        .join("\n\n")
        .trim(),
    );

    if (uploadedText || customQuestions.trim()) {
      await prisma.deadline.update({
        where: { id: deadline.id },
        data: { questions: effectiveQuestions.slice(0, 60000) },
      });
    }

    const searchQuery = [
      deadline.subject?.name,
      deadline.title,
      effectiveQuestions.slice(0, 140) || deadline.description?.slice(0, 140),
    ]
      .filter(Boolean)
      .join(" ");

    const cfg = await getUserAiConfig(user.id);
    const budgets = computeAiBudgets(cfg.contextWindow);

    const [courseCtx, webResults, studentProfile] = await Promise.all([
      buildCourseStudyContext({
        userId: user.id,
        query: effectiveQuestions || `${deadline.title} ${deadline.description || ""}`,
        subjectId: deadline.subjectId,
        maxMaterialChars: budgets.assignmentMaterialChars,
        strictQueryMatch: true,
      }),
      useWebSearch ? searchWebTool(searchQuery, 5) : Promise.resolve([]),
      getStudentProfileContext(user.id),
    ]);

    const openedNotes = courseCtx.openedNotes;
    const hasRelevantNotes = Boolean(courseCtx.materialExcerpts.trim());
    const hasMatchedModule = Boolean(courseCtx.module);
    const context =
      hasRelevantNotes || hasMatchedModule
        ? [
            courseCtx.syllabusContext
              ? `=== COURSE SYLLABUS ===\n${courseCtx.syllabusContext}`
              : "",
            courseCtx.materialExcerpts
              ? `=== RELEVANT COURSE MATERIAL ===\n${courseCtx.materialExcerpts}`
              : "",
          ]
            .filter(Boolean)
            .join("\n\n")
        : `Subject: ${deadline.subject?.name || "General"}\nNo uploaded course notes matched the specific topics in these assignment questions. Answer every question directly using standard university curriculum knowledge and verified Web Search sources below.`;

    const webBlock =
      webResults.length > 0
        ? `\n--- VERIFIED WEB SEARCH SOURCES ---\n${formatSearchResultsForPrompt(webResults)}`
        : "";

    const maxQuestionsChars = Math.min(
      48000,
      Math.max(16000, Math.round(budgets.assignmentMaterialChars * 2)),
    );
    const aiRequest = AI_PROMPTS.deadlineHelper({
      mode,
      title: deadline.title,
      deadlineType: deadline.deadlineType,
      subjectName: deadline.subject?.name || "General",
      dueAtIso: deadline.dueAt.toISOString(),
      description: deadline.description || "None",
      effectiveQuestions: effectiveQuestions.slice(0, maxQuestionsChars),
      context,
      webBlock,
      studentProfileBlock: studentProfile.formattedBlock,
      includeProfileHeader,
      think,
    });

    const sourcesPayload = {
      openedNotes,
      webSources: webResults,
    };

    if (stream) {
      const encoder = new TextEncoder();
      const userId = user.id;
      const dlId = deadline.id;

      const sseStream = new ReadableStream({
        async start(controller) {
          const sendEvent = (event: string, data: unknown) => {
            try {
              controller.enqueue(
                encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
              );
            } catch {
              // stream already closed
            }
          };

          try {
            sendEvent("meta", {
              openedNotes,
              webSources: webResults,
              savedQuestions: effectiveQuestions,
              debugMode: cfg.debugMode,
              model: cfg.model,
              promptPreview: cfg.debugMode
                ? formatMessagesForLog(aiRequest.messages)
                : undefined,
            });

            const { content, model } = await callAiChatStream({
              userId,
              logFeature: `deadline_solver_${mode}`,
              signal: request.signal,
              ...aiRequest,
              onThinking: (text) => sendEvent("thinking", { text }),
              onToken: (text) => sendEvent("token", { text }),
            });

            await prisma.deadline.update({
              where: { id: dlId },
              data: {
                aiAnswer: content,
                aiAnswerMode: mode,
                aiSources: JSON.stringify(sourcesPayload),
              },
            });

            sendEvent("done", {
              answer: content,
              mode,
              model,
              openedNotes,
              webSources: webResults,
              savedQuestions: effectiveQuestions,
            });
          } catch (err) {
            const isAbort =
              err instanceof Error && err.name === "AbortError";
            if (!isAbort) {
              sendEvent("error", {
                error:
                  err instanceof Error
                    ? err.message
                    : "Failed to generate assignment answer",
              });
            }
          } finally {
            try {
              controller.close();
            } catch {
              // ignore double close
            }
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

    const { content, model } = await callAiChat({
      userId: user.id,
      logFeature: `deadline_solver_${mode}`,
      signal: request.signal,
      ...aiRequest,
    });

    await prisma.deadline.update({
      where: { id: deadline.id },
      data: {
        aiAnswer: content,
        aiAnswerMode: mode,
        aiSources: JSON.stringify(sourcesPayload),
      },
    });

    return NextResponse.json({
      answer: content,
      mode,
      model,
      openedNotes,
      webSources: webResults,
      savedQuestions: effectiveQuestions,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to generate assignment answer",
      },
      { status: 400 },
    );
  }
}
