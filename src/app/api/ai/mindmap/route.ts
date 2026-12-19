import crypto from "crypto";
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
  getUserAiConfig,
  recordAiLog,
} from "@/lib/ai";
import { isLocalLlmBaseUrl } from "@/lib/local-llm-relay";
import { createNoteToolExecutor, NOTE_READER_TOOLS } from "@/lib/note-tools";
import { createKeepaliveSseResponse } from "@/lib/sse-server";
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
    const streamMode = body.stream === true;
    const allowBrowserRelay = body.allowBrowserRelay === true;

    // ─── Commit Browser-Relay Mindmap Outputs ────────────────────────────
    if (action === "commit_generate") {
      const rawContent = typeof body.rawContent === "string" ? body.rawContent : "";
      const model = typeof body.model === "string" ? body.model : null;
      const fallbackTitle =
        typeof body.fallbackTitle === "string" && body.fallbackTitle.trim()
          ? body.fallbackTitle.trim()
          : "Study Mindmap";
      const graph = parseAndValidateMindmap(rawContent, fallbackTitle);
      const nowIso = new Date().toISOString();
      const id = `mm-${crypto.randomUUID().slice(0, 12)}`;
      const savedMindmap = await saveUserMindmap(user.id, {
        id,
        title: graph.title,
        sourceMode:
          body.sourceMode === "notes" || body.sourceMode === "concept"
            ? body.sourceMode
            : "subject",
        subjectId: typeof body.subjectId === "string" ? body.subjectId : null,
        subjectName: typeof body.subjectName === "string" ? body.subjectName : null,
        moduleId: typeof body.moduleId === "string" ? body.moduleId : null,
        topicId: typeof body.topicId === "string" ? body.topicId : null,
        noteIds: Array.isArray(body.noteIds)
          ? body.noteIds.filter((x): x is string => typeof x === "string")
          : [],
        prompt: typeof body.conceptPrompt === "string" ? body.conceptPrompt : null,
        layout:
          body.layout === "tree" || body.layout === "flow"
            ? body.layout
            : "radial",
        model,
        graph,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      return NextResponse.json(
        { mindmap: savedMindmap, model },
        { status: 201 },
      );
    }

    if (action === "commit_expand") {
      const rawContent = typeof body.rawContent === "string" ? body.rawContent : "";
      const model = typeof body.model === "string" ? body.model : null;
      const mindmapId =
        typeof body.mindmapId === "string" ? body.mindmapId : null;
      const nodeId = typeof body.nodeId === "string" ? body.nodeId : "";
      const savedExisting = mindmapId
        ? await getUserMindmap(user.id, mindmapId)
        : null;
      const parsedBase = body.graph
        ? MindmapGraphSchema.safeParse(body.graph)
        : null;
      const baseGraph =
        (parsedBase?.success ? parsedBase.data : null) || savedExisting?.graph;
      if (!baseGraph || !nodeId) {
        return NextResponse.json(
          { error: "Mindmap graph or nodeId missing for expand commit" },
          { status: 400 },
        );
      }
      const expansion = parseAndValidateExpansion(rawContent, baseGraph, nodeId);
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
          model: model || savedExisting.model,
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

    if (action === "commit_quiz") {
      const rawContent = typeof body.rawContent === "string" ? body.rawContent : "";
      const model = typeof body.model === "string" ? body.model : null;
      const parsedNode = MindmapNodeSchema.safeParse(body.node);
      if (!parsedNode.success) {
        return NextResponse.json(
          { error: "Invalid node payload for quiz commit" },
          { status: 400 },
        );
      }
      const quiz = parseAndValidateNodeQuiz(rawContent, parsedNode.data);
      return NextResponse.json({ quiz, model });
    }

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
      const aiConfig = await getUserAiConfig(user.id);
      const prompt = buildMindmapQuizPrompt({
        graphTitle: d.graphTitle,
        node: d.node,
        parentLabel: d.parentLabel,
        siblingLabels: d.siblingLabels,
      });
      const quizMessages = [
        { role: "system" as const, content: prompt.system },
        { role: "user" as const, content: prompt.user },
      ];
      const quizModel = aiConfig.fastModel?.trim() || aiConfig.model;

      if (allowBrowserRelay && isLocalLlmBaseUrl(aiConfig.baseUrl)) {
        return NextResponse.json({
          relay: true,
          commitAction: "commit_quiz",
          aiConfig: {
            baseUrl: aiConfig.baseUrl,
            apiFormat: aiConfig.apiFormat,
            model: quizModel,
            contextWindow: aiConfig.contextWindow,
            timeoutSeconds: aiConfig.timeoutSeconds,
            temperature: 0.35,
          },
          relayRequest: {
            messages: quizMessages,
            think: false,
            temperature: 0.35,
            maxTokens: 1400,
            jsonMode: true,
          },
          commitContext: {
            node: d.node,
          },
        });
      }

      if (streamMode) {
        return createKeepaliveSseResponse(
          request.signal,
          async ({ sendEvent, sendProgress }) => {
            sendProgress(`Generating node check for "${d.node.label}"...`);
            const { content, model } = await callAiChatStream({
              userId: user.id,
              tier: "fast",
              jsonMode: true,
              think: false,
              temperature: 0.35,
              maxTokens: 1400,
              logFeature: "mindmap_node_quiz",
              signal: request.signal,
              messages: quizMessages,
              onToken: (tok) => sendEvent("token", { text: tok }),
              onThinking: (th) => sendEvent("thinking", { text: th }),
            });
            const quiz = parseAndValidateNodeQuiz(content, d.node);
            sendEvent("done", { quiz, model });
          },
        );
      }

      const { content, model } = await callAiChat({
        userId: user.id,
        tier: "fast",
        jsonMode: true,
        think: false,
        temperature: 0.35,
        maxTokens: 1400,
        logFeature: "mindmap_node_quiz",
        signal: request.signal,
        messages: quizMessages,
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

      const aiConfig = await getUserAiConfig(user.id);
      const budgets = computeAiBudgets(aiConfig.contextWindow, aiConfig.model);
      const resolvedSubjectId = d.subjectId ?? savedExisting?.subjectId ?? null;
      const courseCtx = await buildCourseStudyContext({
        userId: user.id,
        query: `${baseGraph.title} ${targetNode.label} ${d.focusPrompt || ""}`.trim(),
        subjectId: resolvedSubjectId,
        moduleId: savedExisting?.moduleId ?? null,
        topicId: savedExisting?.topicId ?? null,
        maxMaterialChars: Math.min(6000, budgets.tutorMaterialChars),
        disableAutoScope: !resolvedSubjectId,
      });

      const prompt = buildMindmapExpandPrompt({
        graph: baseGraph,
        targetNode,
        focusPrompt: d.focusPrompt,
        materialExcerpts: courseCtx.materialExcerpts,
      });
      const expandMessages = [
        { role: "system" as const, content: prompt.system },
        { role: "user" as const, content: prompt.user },
      ];

      if (allowBrowserRelay && isLocalLlmBaseUrl(aiConfig.baseUrl)) {
        return NextResponse.json({
          relay: true,
          commitAction: "commit_expand",
          aiConfig: {
            baseUrl: aiConfig.baseUrl,
            apiFormat: aiConfig.apiFormat,
            model: aiConfig.model,
            contextWindow: budgets.contextWindow,
            timeoutSeconds: aiConfig.timeoutSeconds,
            temperature: 0.35,
          },
          relayRequest: {
            messages: expandMessages,
            think: false,
            temperature: 0.35,
            maxTokens: 1800,
            jsonMode: true,
          },
          commitContext: {
            mindmapId: savedExisting?.id || d.mindmapId || null,
            graph: baseGraph,
            nodeId: targetNode.id,
          },
        });
      }

      if (streamMode) {
        return createKeepaliveSseResponse(
          request.signal,
          async ({ sendEvent, sendProgress }) => {
            sendProgress(`Expanding "${targetNode.label}"...`);
            const { content, model } = await callAiChatStream({
              userId: user.id,
              tier: "primary",
              jsonMode: true,
              think: false,
              temperature: 0.35,
              maxTokens: 1800,
              logFeature: "mindmap_expand",
              signal: request.signal,
              messages: expandMessages,
              onToken: (tok) => sendEvent("token", { text: tok }),
              onThinking: (th) => sendEvent("thinking", { text: th }),
            });

            const expansion = parseAndValidateExpansion(
              content,
              baseGraph,
              targetNode.id,
            );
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

            sendEvent("done", {
              graph: updatedGraph,
              mindmap: savedMindmap,
              addedNodes: expansion.nodes,
              addedEdges: expansion.edges,
              model,
            });
          },
        );
      }

      const { content, model } = await callAiChat({
        userId: user.id,
        tier: "primary",
        jsonMode: true,
        think: false,
        temperature: 0.35,
        maxTokens: 1800,
        logFeature: "mindmap_expand",
        signal: request.signal,
        messages: expandMessages,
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
    const budgets = computeAiBudgets(aiConfig.contextWindow, aiConfig.model);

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
    const useNoteTools = hasSubjectNotes && budgets.profile.supportsTools;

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
      hasNoteTools: useNoteTools,
      maxNodesCap: budgets.profile.recommendedMindmapNodes,
    });

    const noteToolExecutor = useNoteTools
      ? createNoteToolExecutor({
          userId: user.id,
          termId: activeTerm.id,
          subjectId: courseCtx.subject?.id || inferredSubjectId,
        })
      : null;

    const maxTokens =
      d.depth === "deep" ? 4800 : d.depth === "compact" ? 2000 : 3200;

    const messages = [
      { role: "system" as const, content: prompt.system },
      { role: "user" as const, content: prompt.user },
    ];

    const fallbackTitle =
      courseCtx.topic?.name ||
      courseCtx.module?.name ||
      selectedNotes[0]?.title ||
      conceptPrompt ||
      courseCtx.subject?.name ||
      "Study Mindmap";

    if (allowBrowserRelay && isLocalLlmBaseUrl(aiConfig.baseUrl)) {
      return NextResponse.json({
        relay: true,
        commitAction: "commit_generate",
        aiConfig: {
          baseUrl: aiConfig.baseUrl,
          apiFormat: aiConfig.apiFormat,
          model: aiConfig.model,
          contextWindow: budgets.contextWindow,
          timeoutSeconds: aiConfig.timeoutSeconds,
          temperature: 0.3,
        },
        relayRequest: {
          messages,
          ...(noteToolExecutor ? { tools: NOTE_READER_TOOLS } : {}),
          termId: activeTerm.id,
          subjectId: courseCtx.subject?.id || inferredSubjectId,
          think: false,
          temperature: 0.3,
          maxTokens,
          maxToolRounds: Math.min(2, Math.max(1, budgets.maxToolRounds)),
          jsonMode: true,
        },
        commitContext: {
          fallbackTitle,
          sourceMode: d.sourceMode,
          subjectId: courseCtx.subject?.id || inferredSubjectId,
          subjectName: courseCtx.subject?.name || null,
          moduleId: courseCtx.module?.id || d.moduleId || null,
          topicId: courseCtx.topic?.id || d.topicId || null,
          noteIds: cleanNoteIds,
          conceptPrompt,
          layout: d.layout,
        },
      });
    }

    if (streamMode) {
      return createKeepaliveSseResponse(
        request.signal,
        async ({ sendEvent, sendProgress }) => {
          sendProgress(`Generating mindmap for "${fallbackTitle}"...`);
          const aiRes = await callAiChatStream({
            userId: user.id,
            tier: "primary",
            jsonMode: true,
            think: false,
            temperature: 0.3,
            maxTokens,
            logFeature: "mindmap_generate",
            signal: request.signal,
            messages,
            onToken: (tok) => sendEvent("token", { text: tok }),
            onThinking: (th) => sendEvent("thinking", { text: th }),
            ...(noteToolExecutor
              ? {
                  tools: NOTE_READER_TOOLS,
                  onToolCall: async (name, argsJson) => {
                    sendProgress(`Inspecting course notes (${name})...`);
                    return noteToolExecutor.execute(name, argsJson);
                  },
                  maxToolRounds: Math.min(2, Math.max(1, budgets.maxToolRounds)),
                  onToolsUnsupported: async () => messages,
                }
              : {}),
          });

          let graph: MindmapGraph;
          try {
            graph = parseAndValidateMindmap(aiRes.content, fallbackTitle);
          } catch (firstErr) {
            const looksLikeSubstantialDraft =
              aiRes.content.trim().length >= 450 &&
              /"nodes"|nodes\s*:/.test(aiRes.content);
            if (looksLikeSubstantialDraft) {
              sendProgress("Repairing mindmap JSON structure...");
              const repairRes = await callAiChatStream({
                userId: user.id,
                tier: "fast",
                jsonMode: true,
                think: false,
                temperature: 0.1,
                maxTokens,
                logFeature: "mindmap_repair",
                signal: request.signal,
                onToken: () => {},
                messages: [
                  {
                    role: "system",
                    content: `Fix the malformed JSON below for "${fallbackTitle}" so it is a single valid JSON object matching the mindmap schema (title, rootId, nodes[{id,label,summary,formula,codeSnippet,examTip,importance,parentId}], edges[{id,source,target,label,kind}]). Preserve all real academic content. Return ONLY valid JSON.`,
                  },
                  {
                    role: "user",
                    content: `Parse error: ${firstErr instanceof Error ? firstErr.message : "Invalid JSON"}\n\nRaw output to repair:\n${aiRes.content.slice(0, 14000)}`,
                  },
                ],
              });
              graph = parseAndValidateMindmap(repairRes.content, fallbackTitle);
            } else {
              sendProgress("Regenerating full grounded mindmap...");
              const retryRes = await callAiChatStream({
                userId: user.id,
                tier: "primary",
                jsonMode: true,
                think: false,
                temperature: 0.25,
                maxTokens,
                logFeature: "mindmap_retry_direct",
                signal: request.signal,
                onToken: (tok) => sendEvent("token", { text: tok }),
                messages,
              });
              try {
                graph = parseAndValidateMindmap(retryRes.content, fallbackTitle);
              } catch (retryErr) {
                await recordAiLog({
                  userId: user.id,
                  feature: "mindmap_parse_error",
                  model: retryRes.model,
                  durationMs: 0,
                  status: "ERROR",
                  inputPrompt: `Topic: ${fallbackTitle}`,
                  rawOutput: retryRes.content,
                  errorMessage:
                    retryErr instanceof Error
                      ? retryErr.message
                      : "Mindmap validation failed",
                });
                throw retryErr;
              }
            }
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

          sendEvent("done", { mindmap: savedMindmap, model: aiRes.model });
        },
      );
    }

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
            maxToolRounds: Math.min(2, Math.max(1, budgets.maxToolRounds)),
            onToolsUnsupported: async () => messages,
          }
        : {}),
    });

    let graph: MindmapGraph;
    try {
      graph = parseAndValidateMindmap(aiRes.content, fallbackTitle);
    } catch (firstErr) {
      const looksLikeSubstantialDraft =
        aiRes.content.trim().length >= 450 &&
        /"nodes"|nodes\s*:/.test(aiRes.content);
      if (looksLikeSubstantialDraft) {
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
              content: `Fix the malformed JSON below for "${fallbackTitle}" so it is a single valid JSON object matching the mindmap schema (title, rootId, nodes[{id,label,summary,formula,codeSnippet,examTip,importance,parentId}], edges[{id,source,target,label,kind}]). Preserve all real academic content. Return ONLY valid JSON.`,
            },
            {
              role: "user",
              content: `Parse error: ${firstErr instanceof Error ? firstErr.message : "Invalid JSON"}\n\nRaw output to repair:\n${aiRes.content.slice(0, 14000)}`,
            },
          ],
        });
        graph = parseAndValidateMindmap(repairRes.content, fallbackTitle);
      } else {
        const retryRes = await callAiChat({
          userId: user.id,
          tier: "primary",
          jsonMode: true,
          think: false,
          temperature: 0.25,
          maxTokens,
          logFeature: "mindmap_retry_direct",
          signal: request.signal,
          messages,
        });
        graph = parseAndValidateMindmap(retryRes.content, fallbackTitle);
      }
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
