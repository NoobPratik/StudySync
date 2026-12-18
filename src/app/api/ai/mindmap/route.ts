import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";
import {
  buildCourseStudyContext,
  callAiChat,
  computeAiBudgets,
  ensureNoteText,
  getUserAiConfig,
} from "@/lib/ai";
import { createNoteToolExecutor, NOTE_READER_TOOLS } from "@/lib/note-tools";
import { ensureActiveTerm } from "@/lib/terms";
import {
  buildMindmapExpandPrompt,
  buildMindmapGenerationPrompt,
  buildMindmapQuizPrompt,
  MindmapGraphSchema,
  MindmapNodeSchema,
  parseAndValidateExpansion,
  parseAndValidateMindmap,
  parseAndValidateNodeQuiz,
  type MindmapGraph,
  type SavedMindmap,
} from "@/lib/mindmap";

const MINDMAP_KEY_PREFIX = "mindmap:";

function makeUserKeyPrefix(userId: string): string {
  return `${MINDMAP_KEY_PREFIX}${userId}:`;
}

function makeMindmapSettingKey(userId: string, mindmapId: string): string {
  const safeId = mindmapId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  return `${makeUserKeyPrefix(userId)}${safeId}`;
}

async function listUserMindmaps(userId: string): Promise<SavedMindmap[]> {
  const prefix = makeUserKeyPrefix(userId);
  const rows = await prisma.appSetting.findMany({
    where: { key: { startsWith: prefix } },
    orderBy: { updatedAt: "desc" },
    take: 60,
  });

  const out: SavedMindmap[] = [];
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.value) as SavedMindmap;
      if (parsed && parsed.id && parsed.graph && Array.isArray(parsed.graph.nodes)) {
        out.push(parsed);
      }
    } catch {
      // Ignore malformed rows
    }
  }

  out.sort(
    (a, b) =>
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
  return out;
}

async function getUserMindmap(
  userId: string,
  mindmapId: string,
): Promise<SavedMindmap | null> {
  const key = makeMindmapSettingKey(userId, mindmapId);
  const row = await prisma.appSetting.findUnique({ where: { key } });
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.value) as SavedMindmap;
    return parsed && parsed.id && parsed.graph ? parsed : null;
  } catch {
    return null;
  }
}

async function saveUserMindmap(
  userId: string,
  mindmap: SavedMindmap,
): Promise<SavedMindmap> {
  const key = makeMindmapSettingKey(userId, mindmap.id);
  const payload: SavedMindmap = {
    ...mindmap,
    updatedAt: new Date().toISOString(),
  };
  await prisma.appSetting.upsert({
    where: { key },
    create: { key, value: JSON.stringify(payload) },
    update: { value: JSON.stringify(payload) },
  });
  return payload;
}

const generateRequestSchema = z.object({
  action: z.literal("generate").optional().default("generate"),
  sourceMode: z.enum(["subject", "notes", "concept"]).default("subject"),
  subjectId: z.string().optional().nullable(),
  moduleId: z.string().optional().nullable(),
  topicId: z.string().optional().nullable(),
  noteIds: z.array(z.string()).max(8).optional().default([]),
  conceptPrompt: z.string().max(1500).optional().nullable(),
  depth: z.enum(["compact", "standard", "deep"]).default("standard"),
  layout: z.enum(["radial", "tree", "flow"]).default("radial"),
});

const expandRequestSchema = z.object({
  action: z.literal("expand"),
  mindmapId: z.string().optional().nullable(),
  graph: MindmapGraphSchema.optional(),
  nodeId: z.string().min(1),
  focusPrompt: z.string().max(600).optional().nullable(),
  subjectId: z.string().optional().nullable(),
});

const quizRequestSchema = z.object({
  action: z.literal("quiz"),
  graphTitle: z.string().min(1).max(200),
  node: MindmapNodeSchema,
  parentLabel: z.string().max(160).optional().nullable(),
  siblingLabels: z.array(z.string().max(160)).max(12).optional().default([]),
});

const saveRequestSchema = z.object({
  action: z.literal("save"),
  id: z.string().min(1).max(64).optional(),
  title: z.string().min(1).max(160).optional(),
  sourceMode: z.enum(["subject", "notes", "concept"]).default("concept"),
  subjectId: z.string().optional().nullable(),
  subjectName: z.string().optional().nullable(),
  moduleId: z.string().optional().nullable(),
  topicId: z.string().optional().nullable(),
  noteIds: z.array(z.string()).optional().default([]),
  prompt: z.string().optional().nullable(),
  layout: z.enum(["radial", "tree", "flow"]).default("radial"),
  model: z.string().optional().nullable(),
  graph: MindmapGraphSchema,
});

export async function GET(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const id = new URL(request.url).searchParams.get("id")?.trim();
  if (id) {
    const mindmap = await getUserMindmap(user.id, id);
    if (!mindmap) {
      return NextResponse.json({ error: "Mindmap not found" }, { status: 404 });
    }
    return NextResponse.json({ mindmap });
  }

  const mindmaps = await listUserMindmaps(user.id);
  return NextResponse.json({ mindmaps });
}

export async function POST(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const action = typeof body.action === "string" ? body.action : "generate";

  try {
    // ─── Save / Update Existing Mindmap ──────────────────────────────────
    if (action === "save") {
      const parsed = saveRequestSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Invalid mindmap payload" },
          { status: 400 },
        );
      }
      const d = parsed.data;
      const existing = d.id ? await getUserMindmap(user.id, d.id) : null;
      const nowIso = new Date().toISOString();
      const id = existing?.id || d.id || `mm-${crypto.randomUUID().slice(0, 12)}`;
      const saved = await saveUserMindmap(user.id, {
        id,
        title: d.title?.trim() || d.graph.title,
        sourceMode: existing?.sourceMode || d.sourceMode,
        subjectId: d.subjectId ?? existing?.subjectId ?? null,
        subjectName: d.subjectName ?? existing?.subjectName ?? null,
        moduleId: d.moduleId ?? existing?.moduleId ?? null,
        topicId: d.topicId ?? existing?.topicId ?? null,
        noteIds: d.noteIds.length > 0 ? d.noteIds : existing?.noteIds || [],
        prompt: d.prompt ?? existing?.prompt ?? null,
        layout: d.layout,
        model: d.model ?? existing?.model ?? null,
        graph: d.graph,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      });
      return NextResponse.json({ mindmap: saved });
    }

    // ─── Quiz on Selected Node ───────────────────────────────────────────
    if (action === "quiz") {
      const parsed = quizRequestSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Invalid quiz request" },
          { status: 400 },
        );
      }
      const d = parsed.data;
      const prompt = buildMindmapQuizPrompt({
        graphTitle: d.graphTitle,
        node: d.node,
        parentLabel: d.parentLabel,
        siblingLabels: d.siblingLabels,
      });

      const { content, model } = await callAiChat({
        userId: user.id,
        tier: "fast",
        jsonMode: true,
        think: false,
        temperature: 0.35,
        maxTokens: 1400,
        logFeature: "mindmap_node_quiz",
        signal: request.signal,
        messages: [
          { role: "system", content: prompt.system },
          { role: "user", content: prompt.user },
        ],
      });

      const quiz = parseAndValidateNodeQuiz(content, d.node);
      return NextResponse.json({ quiz, model });
    }

    // ─── Expand Branch with AI ───────────────────────────────────────────
    if (action === "expand") {
      const parsed = expandRequestSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Invalid expand request" },
          { status: 400 },
        );
      }
      const d = parsed.data;
      const savedExisting = d.mindmapId
        ? await getUserMindmap(user.id, d.mindmapId)
        : null;
      const baseGraph: MindmapGraph | undefined = d.graph || savedExisting?.graph;
      if (!baseGraph) {
        return NextResponse.json(
          { error: "Mindmap graph not found for expansion" },
          { status: 404 },
        );
      }

      const targetNode = baseGraph.nodes.find((n) => n.id === d.nodeId);
      if (!targetNode) {
        return NextResponse.json(
          { error: "Target node not found in mindmap" },
          { status: 404 },
        );
      }

      const resolvedSubjectId = d.subjectId ?? savedExisting?.subjectId ?? null;
      const courseCtx = await buildCourseStudyContext({
        userId: user.id,
        query: `${baseGraph.title} ${targetNode.label} ${d.focusPrompt || ""}`.trim(),
        subjectId: resolvedSubjectId,
        moduleId: savedExisting?.moduleId ?? null,
        topicId: savedExisting?.topicId ?? null,
        maxMaterialChars: 6000,
        disableAutoScope: !resolvedSubjectId,
      });

      const prompt = buildMindmapExpandPrompt({
        graph: baseGraph,
        targetNode,
        focusPrompt: d.focusPrompt,
        materialExcerpts: courseCtx.materialExcerpts,
      });

      const { content, model } = await callAiChat({
        userId: user.id,
        tier: "primary",
        jsonMode: true,
        think: false,
        temperature: 0.35,
        maxTokens: 1800,
        logFeature: "mindmap_expand",
        signal: request.signal,
        messages: [
          { role: "system", content: prompt.system },
          { role: "user", content: prompt.user },
        ],
      });

      const expansion = parseAndValidateExpansion(content, baseGraph, targetNode.id);
      const updatedGraph = MindmapGraphSchema.parse({
        ...baseGraph,
        nodes: [...baseGraph.nodes, ...expansion.nodes],
        edges: [...baseGraph.edges, ...expansion.edges],
      });

      let savedMindmap: SavedMindmap | null = null;
      if (savedExisting) {
        savedMindmap = await saveUserMindmap(user.id, {
          ...savedExisting,
          graph: updatedGraph,
          model,
        });
      }

      return NextResponse.json({
        graph: updatedGraph,
        mindmap: savedMindmap,
        addedNodes: expansion.nodes,
        addedEdges: expansion.edges,
        model,
      });
    }

    // ─── Generate New Mindmap ────────────────────────────────────────────
    const parsed = generateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid mindmap request" },
        { status: 400 },
      );
    }

    const d = parsed.data;
    const conceptPrompt = d.conceptPrompt?.trim() || null;
    const cleanNoteIds = Array.from(
      new Set(d.noteIds.map((x) => x.trim()).filter(Boolean)),
    );

    if (d.sourceMode === "subject" && !d.subjectId && !conceptPrompt) {
      return NextResponse.json(
        { error: "Please select a subject or enter a concept prompt." },
        { status: 400 },
      );
    }
    if (d.sourceMode === "notes" && cleanNoteIds.length === 0 && !conceptPrompt) {
      return NextResponse.json(
        { error: "Please select at least one uploaded note." },
        { status: 400 },
      );
    }
    if (d.sourceMode === "concept" && !conceptPrompt) {
      return NextResponse.json(
        { error: "Please enter a concept or topic to visualize." },
        { status: 400 },
      );
    }

    const [activeTerm, aiConfig] = await Promise.all([
      ensureActiveTerm(user.id),
      getUserAiConfig(user.id),
    ]);
    const budgets = computeAiBudgets(aiConfig.contextWindow);

    // Load explicit selected notes if provided
    const selectedNotes =
      cleanNoteIds.length > 0
        ? await prisma.note.findMany({
            where: { userId: user.id, id: { in: cleanNoteIds } },
            include: { subject: { select: { id: true, name: true, code: true } } },
            orderBy: { uploadedAt: "desc" },
          })
        : [];

    const inferredSubjectId =
      d.subjectId || selectedNotes.find((n) => n.subjectId)?.subjectId || null;

    const queryHint = [
      conceptPrompt,
      selectedNotes.map((n) => n.title).join(" "),
    ]
      .filter(Boolean)
      .join(" ")
      .trim() || "core concepts overview";

    const courseCtx = await buildCourseStudyContext({
      userId: user.id,
      query: queryHint,
      subjectId: inferredSubjectId,
      moduleId: d.moduleId || null,
      topicId: d.topicId || null,
      maxMaterialChars: budgets.tutorMaterialChars,
      disableAutoScope: d.sourceMode === "concept" && !inferredSubjectId,
    });

    // Hydrate selected notes directly when user picked specific notes
    let explicitNoteExcerpts = "";
    if (selectedNotes.length > 0) {
      const hydrated = await Promise.all(
        selectedNotes.map(async (note) => {
          const text = await ensureNoteText(note);
          return { note, text: text || "" };
        }),
      );
      const valid = hydrated.filter((item) => item.text.trim().length > 0);
      const perNoteChars = Math.max(
        2000,
        Math.floor(budgets.tutorMaterialChars / Math.max(1, valid.length)),
      );
      explicitNoteExcerpts = valid
        .map(
          (item) =>
            `[Uploaded Note: ${item.note.title} (${item.note.fileName})]\n${item.text.slice(0, perNoteChars)}`,
        )
        .join("\n\n---\n\n");
    }

    const combinedExcerpts = [explicitNoteExcerpts, courseCtx.materialExcerpts]
      .filter((s) => s.trim().length > 0)
      .join("\n\n---\n\n")
      .slice(0, budgets.tutorMaterialChars);

    const notesInventorySummary = courseCtx.notesInventory
      .map(
        (n) =>
          `- noteId="${n.id}" | ${n.title} (${n.fileName}${n.totalPages ? `, ${n.totalPages} pages` : ""})`,
      )
      .join("\n");

    const hasSubjectNotes =
      courseCtx.notesInventory.length > 0 || selectedNotes.length > 0;

    const prompt = buildMindmapGenerationPrompt({
      sourceMode: d.sourceMode,
      subjectName: courseCtx.subject?.name || null,
      moduleName: courseCtx.module?.name || null,
      topicName: courseCtx.topic?.name || null,
      conceptPrompt,
      depth: d.depth,
      syllabusContext: courseCtx.syllabusContext,
      materialExcerpts: combinedExcerpts,
      notesInventorySummary,
      hasNoteTools: hasSubjectNotes,
    });

    const noteToolExecutor = hasSubjectNotes
      ? createNoteToolExecutor({
          userId: user.id,
          termId: activeTerm.id,
          subjectId: courseCtx.subject?.id || inferredSubjectId,
        })
      : null;

    const maxTokens =
      d.depth === "deep" ? 3600 : d.depth === "compact" ? 1800 : 2600;

    const messages = [
      { role: "system" as const, content: prompt.system },
      { role: "user" as const, content: prompt.user },
    ];

    const aiRes = await callAiChat({
      userId: user.id,
      tier: "primary",
      jsonMode: true,
      think: false,
      temperature: 0.3,
      maxTokens,
      logFeature: "mindmap_generate",
      signal: request.signal,
      messages,
      ...(noteToolExecutor
        ? {
            tools: NOTE_READER_TOOLS,
            onToolCall: noteToolExecutor.execute,
            maxToolRounds: 2,
            onToolsUnsupported: async () => messages,
          }
        : {}),
    });

    const fallbackTitle =
      courseCtx.topic?.name ||
      courseCtx.module?.name ||
      selectedNotes[0]?.title ||
      conceptPrompt ||
      courseCtx.subject?.name ||
      "Study Mindmap";

    let graph: MindmapGraph;
    try {
      graph = parseAndValidateMindmap(aiRes.content, fallbackTitle);
    } catch (firstErr) {
      // One fast JSON repair pass if local model emitted slightly malformed JSON
      const repairRes = await callAiChat({
        userId: user.id,
        tier: "fast",
        jsonMode: true,
        think: false,
        temperature: 0.1,
        maxTokens,
        logFeature: "mindmap_repair",
        signal: request.signal,
        messages: [
          {
            role: "system",
            content:
              "Fix the malformed JSON below so it is a single valid JSON object matching the mindmap schema (title, rootId, nodes[{id,label,summary,formula,codeSnippet,examTip,importance,parentId}], edges[{id,source,target,label,kind}]). Return ONLY valid JSON.",
          },
          {
            role: "user",
            content: `Parse error: ${firstErr instanceof Error ? firstErr.message : "Invalid JSON"}\n\nRaw output to repair:\n${aiRes.content.slice(0, 14000)}`,
          },
        ],
      });
      graph = parseAndValidateMindmap(repairRes.content, fallbackTitle);
    }

    const nowIso = new Date().toISOString();
    const id = `mm-${crypto.randomUUID().slice(0, 12)}`;
    const savedMindmap = await saveUserMindmap(user.id, {
      id,
      title: graph.title,
      sourceMode: d.sourceMode,
      subjectId: courseCtx.subject?.id || inferredSubjectId,
      subjectName: courseCtx.subject?.name || null,
      moduleId: courseCtx.module?.id || d.moduleId || null,
      topicId: courseCtx.topic?.id || d.topicId || null,
      noteIds: cleanNoteIds,
      prompt: conceptPrompt,
      layout: d.layout,
      model: aiRes.model,
      graph,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    return NextResponse.json(
      { mindmap: savedMindmap, model: aiRes.model },
      { status: 201 },
    );
  } catch (err) {
    if (request.signal.aborted) {
      return NextResponse.json(
        { error: "Generation stopped by user" },
        { status: 499 },
      );
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to process mindmap request",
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

  const id = new URL(request.url).searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }

  const key = makeMindmapSettingKey(user.id, id);
  await prisma.appSetting.deleteMany({
    where: { key },
  });

  return NextResponse.json({ success: true });
}
