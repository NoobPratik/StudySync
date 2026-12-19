import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";
import {
  buildCourseStudyContext,
  callAiChat,
  callAiChatStream,
  computeAiBudgets,
  ensureNoteText,
  extractJsonFromAi,
  getUserAiConfig,
} from "@/lib/ai";
import { AI_PROMPTS } from "@/lib/ai-prompts";
import { isLocalLlmBaseUrl } from "@/lib/local-llm-relay";
import { createKeepaliveSseResponse } from "@/lib/sse-server";
import { ensureActiveTerm } from "@/lib/terms";
import { cleanExtractedDocumentText } from "@/lib/text-sanitize";

export async function GET() {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const activeTerm = await ensureActiveTerm(user.id);
  const mockExams = await prisma.mockExam.findMany({
    where: { userId: user.id, termId: activeTerm.id },
    include: {
      subject: { select: { id: true, name: true, code: true, color: true } },
      samplePaper: { select: { id: true, title: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ mockExams });
}

const generateMockSchema = z.object({
  subjectId: z.string().min(1, "Please select a subject"),
  moduleId: z.string().optional().nullable(),
  samplePaperId: z.string().optional().nullable(),
  noteIds: z.array(z.string()).optional(),
  totalMarks: z.number().int().min(10).max(200).default(50),
  durationMinutes: z.number().int().min(15).max(240).default(90),
  focusInstructions: z.string().max(1000).optional(),
});

export async function POST(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();

    type ParsedExamShape = {
      title?: string;
      totalMarks?: number;
      durationMinutes?: number;
      patternNotes?: string;
      sections?: Array<{
        title: string;
        instructions?: string;
        questions: Array<{
          number: string;
          question: string;
          marks: number;
          type?: string;
          modelAnswer: string;
          markingScheme?: string;
        }>;
      }>;
    };

    if (body?.action === "commit_generate") {
      const rawContent = typeof body.rawContent === "string" ? body.rawContent : "";
      const subjectId = typeof body.subjectId === "string" ? body.subjectId : "";
      const subjectName =
        typeof body.subjectName === "string" ? body.subjectName : "Subject";
      const samplePaperId =
        typeof body.samplePaperId === "string" ? body.samplePaperId : null;
      const totalMarks = Number(body.totalMarks) || 50;
      const durationMinutes = Number(body.durationMinutes) || 90;

      const subject = await prisma.subject.findFirst({
        where: { id: subjectId, userId: user.id },
        select: { id: true, name: true },
      });
      if (!subject) {
        return NextResponse.json({ error: "Subject not found" }, { status: 404 });
      }

      const parsedExam = extractJsonFromAi<ParsedExamShape>(rawContent);
      if (!parsedExam.sections || parsedExam.sections.length === 0) {
        return NextResponse.json(
          { error: "AI returned an empty mock exam structure" },
          { status: 400 },
        );
      }

      const activeTerm = await ensureActiveTerm(user.id);
      const exam = await prisma.mockExam.create({
        data: {
          userId: user.id,
          termId: activeTerm.id,
          subjectId: subject.id,
          samplePaperId,
          title:
            parsedExam.title?.trim() || `${subjectName || subject.name} Mock Exam`,
          durationMinutes: parsedExam.durationMinutes || durationMinutes,
          totalMarks: parsedExam.totalMarks || totalMarks,
          examContent: JSON.stringify(parsedExam),
        },
        include: {
          subject: { select: { id: true, name: true, code: true, color: true } },
          samplePaper: { select: { id: true, title: true } },
        },
      });
      return NextResponse.json({ mockExam: exam, model: body.model || null }, { status: 201 });
    }

    const streamMode = body?.stream === true;
    const allowBrowserRelay = body?.allowBrowserRelay === true;

    const parsed = generateMockSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid mock exam request" },
        { status: 400 },
      );
    }

    const {
      subjectId,
      moduleId,
      samplePaperId,
      noteIds,
      totalMarks,
      durationMinutes,
      focusInstructions,
    } = parsed.data;

    const subject = await prisma.subject.findFirst({
      where: { id: subjectId, userId: user.id },
      include: {
        modules: {
          orderBy: { order: "asc" },
          include: { topics: { orderBy: { order: "asc" } } },
        },
      },
    });

    if (!subject) {
      return NextResponse.json({ error: "Subject not found" }, { status: 404 });
    }

    const selectedModule = moduleId
      ? subject.modules.find((m) => m.id === moduleId) || null
      : null;

    if (moduleId && !selectedModule) {
      return NextResponse.json(
        { error: "Selected module not found" },
        { status: 404 },
      );
    }

    const cfg = await getUserAiConfig(user.id);
    const budgets = computeAiBudgets(cfg.contextWindow, cfg.model);

    const [samplePaper, notes, courseCtx, archetypes] = await Promise.all([
      samplePaperId
        ? prisma.samplePaper.findFirst({
            where: { id: samplePaperId, userId: user.id },
          })
        : Promise.resolve(null),
      prisma.note.findMany({
        where: {
          userId: user.id,
          subjectId: subject.id,
          ...(noteIds && noteIds.length > 0 ? { id: { in: noteIds } } : {}),
        },
        select: {
          id: true,
          title: true,
          fileName: true,
          fileType: true,
          filePath: true,
          extractedText: true,
        },
        orderBy: { uploadedAt: "desc" },
        take: 4,
      }),
      selectedModule && (!noteIds || noteIds.length === 0)
        ? buildCourseStudyContext({
            userId: user.id,
            query: `${selectedModule.name} ${focusInstructions || ""}`,
            subjectId: subject.id,
            moduleId: selectedModule.id,
            maxMaterialChars: budgets.mockExamNotesChars,
          })
        : Promise.resolve(null),
      prisma.questionArchetype.findMany({
        where: {
          userId: user.id,
          subjectId: subject.id,
          ...(selectedModule ? { moduleId: selectedModule.id } : {}),
        },
        orderBy: [{ frequency: "desc" }, { updatedAt: "desc" }],
        take: 30,
      }),
    ]);

    const scopedModules = selectedModule ? [selectedModule] : subject.modules;
    const syllabusSummary = scopedModules
      .map(
        (m) =>
          `${m.name}: ${m.topics.map((t) => t.name).join(", ") || "No topics"}`,
      )
      .join("\n");

    let notesSummary = courseCtx?.materialExcerpts || "";
    if (!notesSummary) {
      const hydratedNotes = await Promise.all(
        notes.map(async (n) => {
          const text = await ensureNoteText(n);
          return { ...n, text };
        }),
      );
      const validNotes = hydratedNotes.filter(
        (n): n is typeof n & { text: string } => Boolean(n.text?.trim()),
      );
      const perNoteBudget = Math.max(
        1600,
        Math.floor(budgets.mockExamNotesChars / Math.max(1, validNotes.length)),
      );
      notesSummary = validNotes
        .map(
          (n) =>
            `[Note: ${n.title}]\n${cleanExtractedDocumentText(n.text).slice(0, perNoteBudget)}`,
        )
        .join("\n\n");
    } else {
      notesSummary = cleanExtractedDocumentText(notesSummary);
    }

    let archetypesSummary = "";
    if (archetypes.length > 0) {
      const styleCounts = new Map<string, number>();
      for (const a of archetypes) {
        styleCounts.set(a.questionStyle, (styleCounts.get(a.questionStyle) || 0) + a.frequency);
      }
      const styleSummary = Array.from(styleCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([st, cnt]) => `${st}: ${cnt}`)
        .join(", ");

      archetypesSummary = [
        `PYQ Style Breakdown: ${styleSummary}`,
        ...archetypes.slice(0, 22).map(
          (a, i) =>
            `${i + 1}. [${a.questionStyle}, ~${a.typicalMarks}M, seen ${a.frequency}x] ${a.title} — ${a.cognitiveAction} (Pattern: ${a.templateStructure})`,
        ),
      ].join("\n");
    }

    const cleanedSampleText = samplePaper?.extractedText
      ? cleanExtractedDocumentText(samplePaper.extractedText)
      : null;

    if (!syllabusSummary && !notesSummary && !samplePaper && !archetypesSummary) {
      return NextResponse.json(
        {
          error:
            "Add modules/notes or upload a sample PYQ paper for this subject first.",
        },
        { status: 400 },
      );
    }

    const aiRequest = AI_PROMPTS.generateMockExam({
      subjectName: subject.name,
      selectedModuleName: selectedModule?.name,
      totalMarks,
      durationMinutes,
      focusInstructions,
      samplePaperTitle: samplePaper?.title,
      samplePaperText: cleanedSampleText,
      archetypesSummary: archetypesSummary || null,
      maxSampleChars: archetypesSummary
        ? Math.min(3200, budgets.mockExamSampleChars)
        : budgets.mockExamSampleChars,
      syllabusSummary,
      notesSummary,
    });

    const saveGeneratedExam = async (rawContent: string, repairFn?: (msg: string) => void) => {
      let parsedExam: ParsedExamShape;
      try {
        parsedExam = extractJsonFromAi<ParsedExamShape>(rawContent);
      } catch {
        repairFn?.("Repairing mock exam JSON structure...");
        const repaired = await callAiChatStream({
          userId: user.id,
          logFeature: "mock_exam_json_repair",
          tier: "fast",
          think: false,
          jsonMode: true,
          temperature: 0.1,
          maxTokens: 4000,
          signal: request.signal,
          onToken: () => {},
          messages: [
            {
              role: "system",
              content: `Convert the following mock exam document into STRICT valid JSON matching this exact schema (escape all LaTeX backslashes as \\\\):
{
  "title": "${subject.name} Mock Exam",
  "totalMarks": ${totalMarks},
  "durationMinutes": ${durationMinutes},
  "patternNotes": "Converted from generated exam paper",
  "sections": [
    {
      "title": "Part A",
      "instructions": "Answer all questions.",
      "questions": [
        {
          "number": "1",
          "question": "...",
          "marks": 5,
          "type": "SHORT",
          "modelAnswer": "...",
          "markingScheme": "..."
        }
      ]
    }
  ]
}`,
            },
            { role: "user", content: rawContent.slice(0, 18000) },
          ],
        });
        parsedExam = extractJsonFromAi<ParsedExamShape>(repaired.content);
      }

      if (!parsedExam.sections || parsedExam.sections.length === 0) {
        throw new Error("AI returned an empty mock exam structure");
      }

      const activeTerm = await ensureActiveTerm(user.id);
      return prisma.mockExam.create({
        data: {
          userId: user.id,
          termId: activeTerm.id,
          subjectId: subject.id,
          samplePaperId: samplePaper?.id || null,
          title: parsedExam.title?.trim() || `${subject.name} Mock Exam`,
          durationMinutes: parsedExam.durationMinutes || durationMinutes,
          totalMarks: parsedExam.totalMarks || totalMarks,
          examContent: JSON.stringify(parsedExam),
        },
        include: {
          subject: { select: { id: true, name: true, code: true, color: true } },
          samplePaper: { select: { id: true, title: true } },
        },
      });
    };

    if (allowBrowserRelay && isLocalLlmBaseUrl(cfg.baseUrl)) {
      return NextResponse.json({
        relay: true,
        commitAction: "commit_generate",
        aiConfig: {
          baseUrl: cfg.baseUrl,
          apiFormat: cfg.apiFormat,
          model: cfg.model,
          contextWindow: budgets.contextWindow,
          timeoutSeconds: cfg.timeoutSeconds,
          temperature: aiRequest.temperature ?? cfg.temperature,
        },
        relayRequest: {
          messages: aiRequest.messages,
          think: aiRequest.think,
          temperature: aiRequest.temperature,
          presencePenalty: aiRequest.presencePenalty,
          repeatPenalty: aiRequest.repeatPenalty,
          maxTokens: aiRequest.maxTokens,
          jsonMode: true,
        },
        commitContext: {
          subjectId: subject.id,
          subjectName: subject.name,
          samplePaperId: samplePaper?.id || null,
          totalMarks,
          durationMinutes,
        },
      });
    }

    if (streamMode) {
      return createKeepaliveSseResponse(
        request.signal,
        async ({ sendEvent, sendProgress }) => {
          sendProgress(`Drafting ${totalMarks}-mark mock exam for ${subject.name}...`);
          const { content, model } = await callAiChatStream({
            userId: user.id,
            logFeature: "mock_exam_generate",
            signal: request.signal,
            ...aiRequest,
            onToken: (tok) => sendEvent("token", { text: tok }),
            onThinking: (th) => sendEvent("thinking", { text: th }),
          });
          const exam = await saveGeneratedExam(content, sendProgress);
          sendEvent("done", { mockExam: exam, model });
        },
      );
    }

    const { content, model } = await callAiChat({
      userId: user.id,
      logFeature: "mock_exam_generate",
      signal: request.signal,
      ...aiRequest,
    });

    const exam = await saveGeneratedExam(content);
    return NextResponse.json({ mockExam: exam, model }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to generate mock exam",
      },
      { status: 400 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const id = typeof body.id === "string" ? body.id : "";
  const score = typeof body.score === "number" ? body.score : null;

  const existing = await prisma.mockExam.findFirst({
    where: { id, userId: user.id },
  });
  if (!existing) {
    return NextResponse.json({ error: "Mock exam not found" }, { status: 404 });
  }

  const updated = await prisma.mockExam.update({
    where: { id },
    data: {
      score,
      completedAt: new Date(),
    },
    include: {
      subject: { select: { id: true, name: true, code: true, color: true } },
      samplePaper: { select: { id: true, title: true } },
    },
  });

  return NextResponse.json({ mockExam: updated });
}

export async function DELETE(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const id = new URL(request.url).searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }

  await prisma.mockExam.deleteMany({
    where: { id, userId: user.id },
  });

  return NextResponse.json({ success: true });
}
