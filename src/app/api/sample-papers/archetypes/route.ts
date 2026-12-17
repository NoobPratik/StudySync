import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";
import {
  callAiChat,
  computeAiBudgets,
  extractJsonFromAi,
  getUserAiConfig,
} from "@/lib/ai";
import { AI_PROMPTS } from "@/lib/ai-prompts";
import { ensureActiveTerm } from "@/lib/terms";
import { cleanExtractedDocumentText } from "@/lib/text-sanitize";

const VALID_STYLES = new Set([
  "NUMERICAL",
  "DERIVATION",
  "APPLICATION",
  "CONCEPTUAL",
  "CODING",
]);

function chunkSamplePaperText(text: string, maxChars: number): string[] {
  const clean = cleanExtractedDocumentText(text);
  if (clean.length <= maxChars) return [clean];

  const blocks = clean.split(/(?=\[Page\s+\d+\]|(?:^|\n)Q?\d+(?:\.\d+)?[.)]\s)/gi);
  const chunks: string[] = [];
  let buf = "";

  for (const blk of blocks) {
    if (!blk.trim()) continue;
    if (buf && buf.length + blk.length + 1 > maxChars) {
      chunks.push(buf.trim());
      buf = blk;
    } else {
      buf = buf ? `${buf}\n${blk}` : blk;
    }
  }
  if (buf.trim()) chunks.push(buf.trim());

  // Fallback hard split if any single block is huge
  const finalChunks: string[] = [];
  for (const ch of chunks) {
    if (ch.length <= maxChars) {
      finalChunks.push(ch);
    } else {
      for (let i = 0; i < ch.length; i += maxChars) {
        finalChunks.push(ch.slice(i, i + maxChars));
      }
    }
  }
  return finalChunks;
}

export async function GET(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const subjectId = new URL(request.url).searchParams.get("subjectId");
  const activeTerm = await ensureActiveTerm(user.id);

  const archetypes = await prisma.questionArchetype.findMany({
    where: {
      userId: user.id,
      termId: activeTerm.id,
      ...(subjectId && subjectId !== "ALL" ? { subjectId } : {}),
    },
    include: {
      subject: { select: { id: true, name: true, code: true, color: true } },
      module: { select: { id: true, name: true } },
      samplePaper: { select: { id: true, title: true } },
    },
    orderBy: [{ frequency: "desc" }, { updatedAt: "desc" }],
  });

  return NextResponse.json({ archetypes });
}

const extractSchema = z.object({
  action: z.literal("extract"),
  subjectId: z.string().min(1, "Select a subject"),
  samplePaperIds: z.array(z.string()).optional(),
  replaceExisting: z.boolean().optional().default(false),
});

const practiceSchema = z.object({
  action: z.literal("practice"),
  subjectId: z.string().min(1),
  archetypeIds: z.array(z.string()).min(1, "Select at least one question pattern"),
  count: z.number().int().min(1).max(10).default(4),
  difficulty: z.enum(["SAME", "HARDER"]).default("SAME"),
});

export async function POST(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();

    if (body?.action === "practice") {
      const parsed = practiceSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Invalid practice request" },
          { status: 400 },
        );
      }

      const { subjectId, archetypeIds, count, difficulty } = parsed.data;
      const [subject, archetypes] = await Promise.all([
        prisma.subject.findFirst({
          where: { id: subjectId, userId: user.id },
          select: { id: true, name: true },
        }),
        prisma.questionArchetype.findMany({
          where: { id: { in: archetypeIds }, userId: user.id },
        }),
      ]);

      if (!subject || archetypes.length === 0) {
        return NextResponse.json(
          { error: "Subject or question archetypes not found" },
          { status: 404 },
        );
      }

      const aiRequest = AI_PROMPTS.generateArchetypePractice({
        subjectName: subject.name,
        archetypes: archetypes.map((a) => ({
          title: a.title,
          questionStyle: a.questionStyle,
          cognitiveAction: a.cognitiveAction,
          templateStructure: a.templateStructure,
          examplePrompt: a.examplePrompt,
          typicalMarks: a.typicalMarks,
        })),
        count,
        difficulty,
      });

      const { content, model } = await callAiChat({
        userId: user.id,
        logFeature: "archetype_practice_generate",
        signal: request.signal,
        ...aiRequest,
      });

      const parsedPractice = extractJsonFromAi<{
        title?: string;
        questions?: Array<{
          number?: string;
          archetypeTitle?: string;
          question: string;
          marks?: number;
          solution: string;
        }>;
      }>(content);

      const questions = (parsedPractice.questions || [])
        .filter((q) => q.question?.trim() && q.solution?.trim())
        .map((q, idx) => ({
          number: String(q.number || idx + 1),
          archetypeTitle: q.archetypeTitle || archetypes[0].title,
          question: q.question.trim(),
          marks: Number(q.marks) || archetypes[0].typicalMarks || 5,
          solution: q.solution.trim(),
        }));

      if (questions.length === 0) {
        return NextResponse.json(
          { error: "AI returned no usable practice problems" },
          { status: 400 },
        );
      }

      return NextResponse.json({
        practiceSet: {
          title:
            parsedPractice.title?.trim() ||
            `${archetypes[0].title} — Practice Variations`,
          questions,
          model,
        },
      });
    }

    const parsed = extractSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid extraction request" },
        { status: 400 },
      );
    }

    const { subjectId, samplePaperIds, replaceExisting } = parsed.data;
    const activeTerm = await ensureActiveTerm(user.id);

    const [subject, papers, cfg] = await Promise.all([
      prisma.subject.findFirst({
        where: { id: subjectId, userId: user.id },
        include: { modules: { orderBy: { order: "asc" } } },
      }),
      prisma.samplePaper.findMany({
        where: {
          userId: user.id,
          termId: activeTerm.id,
          subjectId,
          ...(samplePaperIds && samplePaperIds.length > 0
            ? { id: { in: samplePaperIds } }
            : {}),
        },
        orderBy: { createdAt: "desc" },
      }),
      getUserAiConfig(user.id),
    ]);

    if (!subject) {
      return NextResponse.json({ error: "Subject not found" }, { status: 404 });
    }
    if (papers.length === 0) {
      return NextResponse.json(
        { error: "Upload at least one Sample / PYQ Paper for this subject first." },
        { status: 400 },
      );
    }

    if (replaceExisting) {
      await prisma.questionArchetype.deleteMany({
        where: { userId: user.id, subjectId: subject.id },
      });
    }

    const existingArchetypes = await prisma.questionArchetype.findMany({
      where: { userId: user.id, subjectId: subject.id },
      orderBy: { frequency: "desc" },
    });

    const workingPool = existingArchetypes.map((a) => ({
      id: a.id,
      title: a.title,
      questionStyle: a.questionStyle,
      templateStructure: a.templateStructure,
      frequency: a.frequency,
    }));

    const budgets = computeAiBudgets(cfg.contextWindow);
    const chunkSize = Math.max(5500, Math.min(12000, budgets.extractChunkChars));
    const moduleNames = subject.modules.map((m) => m.name);

    const resolveModuleId = (modName?: string | null): string | null => {
      if (!modName) return null;
      const lower = modName.trim().toLowerCase();
      const exact = subject.modules.find((m) => m.name.toLowerCase() === lower);
      if (exact) return exact.id;
      const partial = subject.modules.find(
        (m) =>
          m.name.toLowerCase().includes(lower) ||
          lower.includes(m.name.toLowerCase()),
      );
      return partial?.id || null;
    };

    let createdCount = 0;
    let mergedCount = 0;

    for (const paper of papers) {
      const chunks = chunkSamplePaperText(paper.extractedText, chunkSize);

      for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
        const existingSummary =
          workingPool.length > 0
            ? workingPool
                .map(
                  (w, i) =>
                    `[${i}] "${w.title}" (${w.questionStyle}) — ${w.templateStructure.slice(0, 110)}`,
                )
                .join("\n")
            : "None yet.";

        const aiReq = AI_PROMPTS.extractQuestionArchetypes({
          subjectName: subject.name,
          paperTitle: paper.title,
          chunkIndex: cIdx,
          totalChunks: chunks.length,
          moduleNames,
          existingArchetypesSummary: existingSummary,
          paperChunk: chunks[cIdx],
        });

        const { content } = await callAiChat({
          userId: user.id,
          logFeature: "sample_paper_archetypes_extract",
          signal: request.signal,
          ...aiReq,
        });

        const out = extractJsonFromAi<{
          matchedExisting?: Array<{ index: number; additionalOccurrences?: number }>;
          newArchetypes?: Array<{
            title: string;
            topicTags?: string[];
            moduleName?: string | null;
            questionStyle?: string;
            cognitiveAction?: string;
            templateStructure?: string;
            examplePrompt?: string;
            typicalMarks?: number;
            occurrenceCount?: number;
          }>;
        }>(content);

        // Increment frequency for matched existing archetypes
        for (const m of out.matchedExisting || []) {
          const target = workingPool[m.index];
          if (!target) continue;
          const inc = Math.max(1, Number(m.additionalOccurrences) || 1);
          target.frequency += inc;
          mergedCount += inc;
          await prisma.questionArchetype.update({
            where: { id: target.id },
            data: { frequency: target.frequency },
          });
        }

        // Create new archetypes (with title similarity dedup guard)
        for (const na of out.newArchetypes || []) {
          const title = (na.title || "").trim();
          if (!title) continue;

          const normTitle = title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
          const duplicate = workingPool.find((w) => {
            const wNorm = w.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
            return wNorm === normTitle || wNorm.includes(normTitle) || normTitle.includes(wNorm);
          });

          const occ = Math.max(1, Number(na.occurrenceCount) || 1);

          if (duplicate) {
            duplicate.frequency += occ;
            mergedCount += occ;
            await prisma.questionArchetype.update({
              where: { id: duplicate.id },
              data: { frequency: duplicate.frequency },
            });
            continue;
          }

          const rawStyle = (na.questionStyle || "NUMERICAL").toUpperCase();
          const questionStyle = VALID_STYLES.has(rawStyle) ? rawStyle : "NUMERICAL";
          const tags = Array.isArray(na.topicTags)
            ? na.topicTags.filter((t): t is string => typeof t === "string").slice(0, 6)
            : [];

          const created = await prisma.questionArchetype.create({
            data: {
              userId: user.id,
              termId: activeTerm.id,
              subjectId: subject.id,
              moduleId: resolveModuleId(na.moduleName),
              samplePaperId: paper.id,
              title: title.slice(0, 140),
              topicTags: JSON.stringify(tags),
              questionStyle,
              cognitiveAction: (na.cognitiveAction || title).slice(0, 300),
              templateStructure: (na.templateStructure || title).slice(0, 400),
              examplePrompt: (na.examplePrompt || title).slice(0, 1200),
              typicalMarks: Math.max(1, Math.min(30, Number(na.typicalMarks) || 5)),
              frequency: occ,
            },
          });

          workingPool.push({
            id: created.id,
            title: created.title,
            questionStyle: created.questionStyle,
            templateStructure: created.templateStructure,
            frequency: created.frequency,
          });
          createdCount += 1;
        }
      }
    }

    const archetypes = await prisma.questionArchetype.findMany({
      where: { userId: user.id, termId: activeTerm.id, subjectId: subject.id },
      include: {
        subject: { select: { id: true, name: true, code: true, color: true } },
        module: { select: { id: true, name: true } },
        samplePaper: { select: { id: true, title: true } },
      },
      orderBy: [{ frequency: "desc" }, { updatedAt: "desc" }],
    });

    return NextResponse.json({
      createdCount,
      mergedCount,
      papersAnalyzed: papers.length,
      archetypes,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to process sample paper archetypes",
      },
      { status: 400 },
    );
  }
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

  await prisma.questionArchetype.deleteMany({
    where: { id, userId: user.id },
  });

  return NextResponse.json({ success: true });
}
