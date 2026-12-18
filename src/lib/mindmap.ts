import { z } from "zod";

export type MindmapImportance = "core" | "supporting" | "detail";
export type MindmapLayoutMode = "radial" | "tree" | "flow";
export type MindmapEdgeKind =
  | "hierarchy"
  | "cross-link"
  | "prerequisite"
  | "contrast";
export type MindmapSourceMode = "subject" | "notes" | "concept";
export type MindmapDepthPreset = "compact" | "standard" | "deep";

export const MindmapImportanceSchema = z.enum(["core", "supporting", "detail"]);

export const MindmapEdgeKindSchema = z.enum([
  "hierarchy",
  "cross-link",
  "prerequisite",
  "contrast",
]);

export const MindmapNodeSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(120),
  summary: z.string().min(1).max(2000),
  formula: z.string().max(1200).optional().nullable(),
  codeSnippet: z.string().max(2000).optional().nullable(),
  examTip: z.string().max(800).optional().nullable(),
  importance: MindmapImportanceSchema,
  parentId: z.string().min(1).max(64).nullable(),
  tags: z.array(z.string().max(40)).max(8).optional(),
});

export const MindmapEdgeSchema = z.object({
  id: z.string().min(1).max(80),
  source: z.string().min(1).max(64),
  target: z.string().min(1).max(64),
  label: z.string().max(80).optional().nullable(),
  kind: MindmapEdgeKindSchema.default("cross-link"),
});

export const MindmapGraphSchema = z.object({
  title: z.string().min(1).max(160),
  subtitle: z.string().max(240).optional().nullable(),
  rootId: z.string().min(1).max(64),
  nodes: z.array(MindmapNodeSchema).min(2).max(64),
  edges: z.array(MindmapEdgeSchema).max(120).default([]),
});

export type MindmapNode = z.infer<typeof MindmapNodeSchema>;
export type MindmapEdge = z.infer<typeof MindmapEdgeSchema>;
export type MindmapGraph = z.infer<typeof MindmapGraphSchema>;

export interface SavedMindmap {
  id: string;
  title: string;
  sourceMode: MindmapSourceMode;
  subjectId: string | null;
  subjectName: string | null;
  moduleId: string | null;
  topicId: string | null;
  noteIds: string[];
  prompt: string | null;
  layout: MindmapLayoutMode;
  model: string | null;
  graph: MindmapGraph;
  createdAt: string;
  updatedAt: string;
}

export const MindmapQuizQuestionSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(1).max(1000),
  options: z.array(z.string().min(1).max(500)).min(2).max(6),
  correctIndex: z.number().int().min(0).max(5),
  explanation: z.string().min(1).max(1200),
});

export const MindmapNodeQuizSchema = z.object({
  nodeId: z.string().min(1),
  nodeLabel: z.string().min(1),
  questions: z.array(MindmapQuizQuestionSchema).min(1).max(5),
});

export type MindmapQuizQuestion = z.infer<typeof MindmapQuizQuestionSchema>;
export type MindmapNodeQuiz = z.infer<typeof MindmapNodeQuizSchema>;

// ─── JSON Extraction & Repair ───────────────────────────────────────────────

function repairJsonString(raw: string): string {
  // Replace smart quotes and strip trailing commas
  let s = raw
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/,\s*([}\]])/g, "$1")
    .trim();

  // Fix single unescaped backslashes inside JSON strings (common with LaTeX like \frac or \alpha)
  // while preserving valid JSON escapes: \", \\, \/, \b, \f, \n, \r, \t, \uXXXX
  // Note: \f (form feed) and \b (backspace) and \t (tab) and \r and \n often collide with \frac, \beta, \theta, \rho, \nu in LaTeX!
  // We only fix clearly invalid escapes first; for LaTeX collisions we prompt double-backslash.
  s = s.replace(/\\(?!["\\/bfnrtu])/g, "\\\\");
  return s;
}

/**
 * Recovers a JSON object truncated mid-stream (e.g. hitting maxTokens inside "edges" or "nodes")
 * by trimming back to the last cleanly closed object inside an array and closing open brackets.
 */
function recoverTruncatedJson(raw: string): string | null {
  const start = raw.indexOf("{");
  if (start === -1) return null;
  const text = raw.slice(start);

  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  let lastCompleteArrayItemEnd = -1;
  let lastCompleteStack: string[] = [];

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === "{" || ch === "[") {
      stack.push(ch);
    } else if (ch === "}" || ch === "]") {
      const expected = ch === "}" ? "{" : "[";
      if (stack.length > 0 && stack[stack.length - 1] === expected) {
        stack.pop();
        if (stack.length === 0) {
          return text.slice(0, i + 1);
        }
        // Record safe cut point right after an object inside an array (e.g. nodes[k] or edges[k])
        if (ch === "}" && stack[stack.length - 1] === "[") {
          lastCompleteArrayItemEnd = i + 1;
          lastCompleteStack = [...stack];
        }
      }
    }
  }

  if (lastCompleteArrayItemEnd > 0 && lastCompleteStack.length > 0) {
    let prefix = text.slice(0, lastCompleteArrayItemEnd).replace(/,\s*$/, "");
    for (let j = lastCompleteStack.length - 1; j >= 0; j--) {
      prefix += lastCompleteStack[j] === "[" ? "]" : "}";
    }
    return prefix;
  }

  return null;
}

export function extractRawJsonObject(raw: string): unknown {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const strayClose = withoutThink.indexOf("</think>");
  const clean =
    strayClose !== -1 ? withoutThink.slice(strayClose + 8).trim() : withoutThink;

  const fenced = clean.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : clean).trim();

  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  const sliced =
    firstBrace !== -1 && lastBrace > firstBrace
      ? candidate.slice(firstBrace, lastBrace + 1)
      : candidate;

  const truncatedRecovered = recoverTruncatedJson(candidate);

  const attempts = [
    candidate,
    sliced,
    repairJsonString(candidate),
    repairJsonString(sliced),
    ...(truncatedRecovered
      ? [truncatedRecovered, repairJsonString(truncatedRecovered)]
      : []),
  ];

  for (const attempt of attempts) {
    try {
      return JSON.parse(attempt);
    } catch {
      // continue to next repair attempt
    }
  }
  throw new Error("AI did not return valid JSON for the mindmap.");
}

// ─── Graph Normalization & Validation ───────────────────────────────────────

function normalizeImportance(
  raw: unknown,
  isRoot: boolean,
): MindmapImportance {
  if (isRoot) return "core";
  const val = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (val === "core" || val === "primary" || val === "main" || val === "high") {
    return "core";
  }
  if (
    val === "supporting" ||
    val === "secondary" ||
    val === "branch" ||
    val === "medium"
  ) {
    return "supporting";
  }
  if (val === "detail" || val === "leaf" || val === "sub" || val === "low") {
    return "detail";
  }
  return "supporting";
}

function normalizeEdgeKind(raw: unknown): MindmapEdgeKind {
  const val = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (val === "hierarchy" || val === "parent" || val === "tree") {
    return "hierarchy";
  }
  if (val === "prerequisite" || val === "prereq" || val === "depends") {
    return "prerequisite";
  }
  if (val === "contrast" || val === "versus" || val === "vs") {
    return "contrast";
  }
  return "cross-link";
}

function cleanOptionalText(val: unknown, maxLen: number): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!trimmed || /^(none|null|n\/a|-)$/i.test(trimmed)) return null;
  return trimmed.slice(0, maxLen);
}

function sanitizeNodeId(raw: unknown, fallback: string): string {
  const str = String(raw ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return str || fallback;
}

export function normalizeAndValidateMindmapGraph(
  input: unknown,
  fallbackTitle = "Concept Mindmap",
): MindmapGraph {
  const rawObj =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};

  const rawNodes = Array.isArray(rawObj.nodes) ? rawObj.nodes : [];
  if (rawNodes.length < 2) {
    throw new Error("Mindmap must contain at least 2 concept nodes.");
  }

  const seenIds = new Set<string>();
  const idRemap = new Map<string, string>();

  interface DraftNode {
    id: string;
    label: string;
    summary: string;
    formula: string | null;
    codeSnippet: string | null;
    examTip: string | null;
    rawImportance: unknown;
    rawParentId: string | null;
    tags: string[];
  }

  const drafts: DraftNode[] = [];

  rawNodes.slice(0, 60).forEach((item, idx) => {
    if (!item || typeof item !== "object") return;
    const rec = item as Record<string, unknown>;
    const rawIdStr = String(rec.id ?? `node-${idx + 1}`).trim();
    let id = sanitizeNodeId(rawIdStr, `node-${idx + 1}`);
    if (seenIds.has(id)) {
      let suffix = 2;
      while (seenIds.has(`${id}-${suffix}`)) suffix++;
      id = `${id}-${suffix}`;
    }
    seenIds.add(id);
    if (rawIdStr) idRemap.set(rawIdStr, id);
    idRemap.set(id, id);

    const label = String(rec.label ?? rec.title ?? rec.name ?? `Concept ${idx + 1}`)
      .trim()
      .slice(0, 120);
    const summary = String(
      rec.summary ??
        rec.explanation ??
        rec.description ??
        rec.details ??
        label,
    )
      .trim()
      .slice(0, 2000);

    const formula = cleanOptionalText(
      rec.formula ?? rec.equation ?? rec.math,
      1200,
    );
    const codeSnippet = cleanOptionalText(
      rec.codeSnippet ?? rec.code ?? rec.snippet,
      2000,
    );
    const examTip = cleanOptionalText(
      rec.examTip ?? rec.pitfall ?? rec.tip ?? rec.examNote,
      800,
    );
    const rawParent =
      rec.parentId === null || rec.parentId === undefined || rec.parentId === ""
        ? null
        : String(rec.parentId).trim();

    const tags = Array.isArray(rec.tags)
      ? rec.tags
          .filter((t): t is string => typeof t === "string" && Boolean(t.trim()))
          .map((t) => t.trim().slice(0, 40))
          .slice(0, 8)
      : [];

    drafts.push({
      id,
      label: label || `Concept ${idx + 1}`,
      summary: summary || label,
      formula,
      codeSnippet,
      examTip,
      rawImportance: rec.importance,
      rawParentId: rawParent,
      tags,
    });
  });

  if (drafts.length < 2) {
    throw new Error("Mindmap could not extract enough valid nodes.");
  }

  // Determine root node
  const explicitRootRaw =
    typeof rawObj.rootId === "string" ? rawObj.rootId.trim() : "";
  const explicitRootId = explicitRootRaw ? idRemap.get(explicitRootRaw) : undefined;
  const firstNullParent = drafts.find((d) => d.rawParentId === null);
  const rootId = explicitRootId || firstNullParent?.id || drafts[0].id;

  // Build valid parent pointers and guarantee a single acyclic tree rooted at rootId
  const nodeMap = new Map(drafts.map((d) => [d.id, d]));
  const parentMap = new Map<string, string | null>();
  for (const d of drafts) {
    if (d.id === rootId) {
      parentMap.set(d.id, null);
    } else {
      const mappedParent = d.rawParentId
        ? idRemap.get(d.rawParentId) ?? sanitizeNodeId(d.rawParentId, "")
        : null;
      if (mappedParent && mappedParent !== d.id && nodeMap.has(mappedParent)) {
        parentMap.set(d.id, mappedParent);
      } else {
        parentMap.set(d.id, rootId);
      }
    }
  }

  // Break any cycles by walking from each node to rootId
  for (const d of drafts) {
    if (d.id === rootId) continue;
    const visited = new Set<string>([d.id]);
    let curr = parentMap.get(d.id) ?? null;
    while (curr !== null && curr !== rootId) {
      if (visited.has(curr)) {
        parentMap.set(d.id, rootId);
        break;
      }
      visited.add(curr);
      curr = parentMap.get(curr) ?? null;
    }
  }

  const nodes: MindmapNode[] = drafts.map((d) => {
    const parentId = parentMap.get(d.id) ?? null;
    const isRoot = d.id === rootId;
    return {
      id: d.id,
      label: d.label,
      summary: d.summary,
      ...(d.formula ? { formula: d.formula } : {}),
      ...(d.codeSnippet ? { codeSnippet: d.codeSnippet } : {}),
      ...(d.examTip ? { examTip: d.examTip } : {}),
      importance: normalizeImportance(d.rawImportance, isRoot),
      parentId,
      ...(d.tags.length > 0 ? { tags: d.tags } : {}),
    };
  });

  // Collect cross-links from edges or crossLinks field
  const rawEdges = [
    ...(Array.isArray(rawObj.edges) ? rawObj.edges : []),
    ...(Array.isArray(rawObj.crossLinks) ? rawObj.crossLinks : []),
  ];

  const edges: MindmapEdge[] = [];
  const edgeKeys = new Set<string>();

  for (let i = 0; i < rawEdges.length && edges.length < 120; i++) {
    const item = rawEdges[i];
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const rawSrc = String(rec.source ?? rec.from ?? "").trim();
    const rawTgt = String(rec.target ?? rec.to ?? "").trim();
    const source = idRemap.get(rawSrc) ?? sanitizeNodeId(rawSrc, "");
    const target = idRemap.get(rawTgt) ?? sanitizeNodeId(rawTgt, "");
    if (!source || !target || source === target) continue;
    if (!nodeMap.has(source) || !nodeMap.has(target)) continue;

    // Skip duplicating an existing parent->child hierarchy edge unless it carries a special cross-link label
    const kind = normalizeEdgeKind(rec.kind ?? rec.type);
    const isParentEdge =
      parentMap.get(target) === source || parentMap.get(source) === target;
    if (kind === "hierarchy" && isParentEdge) continue;
    if (isParentEdge && !rec.label) continue;

    const dedupKey = `${source}->${target}:${kind}`;
    if (edgeKeys.has(dedupKey)) continue;
    edgeKeys.add(dedupKey);

    edges.push({
      id: sanitizeNodeId(rec.id, `edge-${edges.length + 1}`),
      source,
      target,
      label: cleanOptionalText(rec.label, 80),
      kind: isParentEdge ? "cross-link" : kind,
    });
  }

  const rootNode = nodes.find((n) => n.id === rootId);
  const title =
    cleanOptionalText(rawObj.title, 160) ||
    rootNode?.label ||
    fallbackTitle.slice(0, 160);
  const subtitle = cleanOptionalText(rawObj.subtitle, 240);

  return MindmapGraphSchema.parse({
    title,
    ...(subtitle ? { subtitle } : {}),
    rootId,
    nodes,
    edges,
  });
}

export function isPlaceholderMindmap(graph: MindmapGraph): boolean {
  if (graph.nodes.length <= 4) {
    const genericLabels = graph.nodes.filter((n) =>
      /^(mindmap|root concept|concept [a-z0-9]+|topic [a-z0-9]+|subtopic [0-9]+)$/i.test(
        n.label.trim(),
      ),
    );
    const genericSummaries = graph.nodes.filter((n) =>
      /^(root concept|first concept node|second concept node|third concept node)$/i.test(
        n.summary.trim(),
      ),
    );
    if (genericLabels.length >= 2 || genericSummaries.length >= 1) {
      return true;
    }
  }
  return false;
}

export function parseAndValidateMindmap(
  raw: string,
  fallbackTitle?: string,
): MindmapGraph {
  const extracted = extractRawJsonObject(raw);
  const graph = normalizeAndValidateMindmapGraph(extracted, fallbackTitle);
  if (isPlaceholderMindmap(graph)) {
    throw new Error(
      "AI returned placeholder concept labels instead of actual course material.",
    );
  }
  return graph;
}

export function parseAndValidateExpansion(
  raw: string,
  existingGraph: MindmapGraph,
  targetNodeId: string,
): { nodes: MindmapNode[]; edges: MindmapEdge[] } {
  const extracted = extractRawJsonObject(raw);
  const rec =
    extracted && typeof extracted === "object" && !Array.isArray(extracted)
      ? (extracted as Record<string, unknown>)
      : {};

  const rawNodes = Array.isArray(rec.nodes) ? rec.nodes : [];
  if (rawNodes.length === 0) {
    throw new Error("AI did not return any new child nodes to expand.");
  }

  const existingIds = new Set(existingGraph.nodes.map((n) => n.id));
  const idRemap = new Map<string, string>();
  const addedNodes: MindmapNode[] = [];

  for (let idx = 0; idx < rawNodes.length && idx < 10; idx++) {
    const item = rawNodes[idx];
    if (!item || typeof item !== "object") continue;
    const nRec = item as Record<string, unknown>;
    const rawId = String(nRec.id ?? `${targetNodeId}-sub-${idx + 1}`).trim();
    let id = sanitizeNodeId(rawId, `${targetNodeId}-sub-${idx + 1}`);
    if (existingIds.has(id)) {
      let suffix = 2;
      while (existingIds.has(`${id}-${suffix}`)) suffix++;
      id = `${id}-${suffix}`;
    }
    existingIds.add(id);
    if (rawId) idRemap.set(rawId, id);
    idRemap.set(id, id);

    const label = String(nRec.label ?? nRec.title ?? `Subtopic ${idx + 1}`)
      .trim()
      .slice(0, 120);
    const summary = String(
      nRec.summary ?? nRec.explanation ?? nRec.description ?? label,
    )
      .trim()
      .slice(0, 2000);

    const rawParent =
      typeof nRec.parentId === "string" ? nRec.parentId.trim() : "";
    const resolvedParent =
      (rawParent && idRemap.get(rawParent)) ||
      (rawParent && existingIds.has(rawParent) ? rawParent : targetNodeId);

    const node = MindmapNodeSchema.parse({
      id,
      label: label || `Subtopic ${idx + 1}`,
      summary: summary || label,
      formula: cleanOptionalText(nRec.formula ?? nRec.equation, 1200),
      codeSnippet: cleanOptionalText(nRec.codeSnippet ?? nRec.code, 2000),
      examTip: cleanOptionalText(nRec.examTip ?? nRec.pitfall, 800),
      importance: normalizeImportance(nRec.importance ?? "detail", false),
      parentId: resolvedParent === id ? targetNodeId : resolvedParent,
    });
    addedNodes.push(node);
  }

  if (addedNodes.length === 0) {
    throw new Error("Could not parse expanded nodes.");
  }

  const allNodeIds = new Set([
    ...existingGraph.nodes.map((n) => n.id),
    ...addedNodes.map((n) => n.id),
  ]);
  const rawEdges = Array.isArray(rec.edges) ? rec.edges : [];
  const addedEdges: MindmapEdge[] = [];
  const existingEdgeKeys = new Set(
    existingGraph.edges.map((e) => `${e.source}->${e.target}:${e.kind}`),
  );

  for (const item of rawEdges.slice(0, 12)) {
    if (!item || typeof item !== "object") continue;
    const eRec = item as Record<string, unknown>;
    const rawSrc = String(eRec.source ?? "").trim();
    const rawTgt = String(eRec.target ?? "").trim();
    const source = idRemap.get(rawSrc) ?? rawSrc;
    const target = idRemap.get(rawTgt) ?? rawTgt;
    if (!source || !target || source === target) continue;
    if (!allNodeIds.has(source) || !allNodeIds.has(target)) continue;
    const kind = normalizeEdgeKind(eRec.kind);
    const key = `${source}->${target}:${kind}`;
    if (existingEdgeKeys.has(key)) continue;
    existingEdgeKeys.add(key);

    addedEdges.push(
      MindmapEdgeSchema.parse({
        id: sanitizeNodeId(
          eRec.id,
          `edge-exp-${Date.now()}-${addedEdges.length + 1}`,
        ),
        source,
        target,
        label: cleanOptionalText(eRec.label, 80),
        kind: kind === "hierarchy" ? "cross-link" : kind,
      }),
    );
  }

  return { nodes: addedNodes, edges: addedEdges };
}

export function parseAndValidateNodeQuiz(
  raw: string,
  node: MindmapNode,
): MindmapNodeQuiz {
  const extracted = extractRawJsonObject(raw);
  const rec =
    extracted && typeof extracted === "object" && !Array.isArray(extracted)
      ? (extracted as Record<string, unknown>)
      : {};
  const rawQuestions = Array.isArray(rec.questions) ? rec.questions : [];
  const questions: MindmapQuizQuestion[] = [];

  for (let i = 0; i < rawQuestions.length && questions.length < 5; i++) {
    const q = rawQuestions[i];
    if (!q || typeof q !== "object") continue;
    const qRec = q as Record<string, unknown>;
    const questionText = String(qRec.question ?? "").trim();
    const options = Array.isArray(qRec.options)
      ? qRec.options
          .filter((o): o is string => typeof o === "string" && Boolean(o.trim()))
          .map((o) => o.trim().slice(0, 500))
          .slice(0, 6)
      : [];
    if (!questionText || options.length < 2) continue;

    const rawIdx = Number(qRec.correctIndex);
    const correctIndex =
      Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < options.length
        ? rawIdx
        : 0;
    const explanation =
      cleanOptionalText(qRec.explanation, 1200) ||
      `Review "${node.label}" in the side inspector.`;

    questions.push({
      id: sanitizeNodeId(qRec.id, `q-${i + 1}`),
      question: questionText.slice(0, 1000),
      options,
      correctIndex,
      explanation,
    });
  }

  if (questions.length === 0) {
    throw new Error("AI did not return valid quiz questions for this node.");
  }

  return MindmapNodeQuizSchema.parse({
    nodeId: node.id,
    nodeLabel: node.label,
    questions,
  });
}

// ─── Mermaid Export Helper ──────────────────────────────────────────────────

function escapeMermaidText(text: string): string {
  return text
    .replace(/"/g, "'")
    .replace(/[\r\n]+/g, " ")
    .replace(/[<>]/g, "")
    .trim();
}

function toSafeMermaidId(id: string): string {
  const cleaned = id.replace(/[^a-zA-Z0-9_]/g, "_");
  return /^[a-zA-Z]/.test(cleaned) ? cleaned : `n_${cleaned}`;
}

export function exportMindmapToMermaid(
  graph: MindmapGraph,
  options?: {
    style?: "flowchart" | "mindmap";
    focusNodeId?: string | null;
  },
): string {
  const style = options?.style || "flowchart";

  // If focusNodeId is provided, collect the focused subtree + directly cross-linked nodes
  let targetNodes = graph.nodes;
  let targetRootId = graph.rootId;
  if (options?.focusNodeId) {
    const focusNode = graph.nodes.find((n) => n.id === options.focusNodeId);
    if (focusNode) {
      const included = new Set<string>([focusNode.id]);
      const queue = [focusNode.id];
      while (queue.length > 0) {
        const curr = queue.shift()!;
        for (const n of graph.nodes) {
          if (n.parentId === curr && !included.has(n.id)) {
            included.add(n.id);
            queue.push(n.id);
          }
        }
      }
      targetNodes = graph.nodes.filter((n) => included.has(n.id));
      targetRootId = focusNode.id;
    }
  }

  const targetIds = new Set(targetNodes.map((n) => n.id));

  if (style === "mindmap") {
    const lines: string[] = ["mindmap"];
    const childrenMap = new Map<string | null, MindmapNode[]>();
    for (const n of targetNodes) {
      const p = n.id === targetRootId ? null : n.parentId && targetIds.has(n.parentId) ? n.parentId : targetRootId;
      const list = childrenMap.get(p) || [];
      list.push(n);
      childrenMap.set(p, list);
    }

    const root = targetNodes.find((n) => n.id === targetRootId) || targetNodes[0];
    const visit = (node: MindmapNode, depth: number) => {
      const indent = "  ".repeat(depth + 1);
      const label = escapeMermaidText(node.label);
      if (depth === 0) {
        lines.push(`${indent}root((${label}))`);
      } else if (node.importance === "core") {
        lines.push(`${indent}((${label}))`);
      } else if (node.importance === "supporting") {
        lines.push(`${indent}[${label}]`);
      } else {
        lines.push(`${indent}(${label})`);
      }
      for (const child of childrenMap.get(node.id) || []) {
        visit(child, depth + 1);
      }
    };
    if (root) visit(root, 0);
    return lines.join("\n");
  }

  // Flowchart TD preserves importance classes AND cross-links
  const lines: string[] = ["flowchart TD"];
  for (const n of targetNodes) {
    const mid = toSafeMermaidId(n.id);
    const label = escapeMermaidText(n.label);
    if (n.id === targetRootId || n.importance === "core") {
      lines.push(`  ${mid}(("${label}"))`);
    } else if (n.importance === "supporting") {
      lines.push(`  ${mid}["${label}"]`);
    } else {
      lines.push(`  ${mid}("${label}")`);
    }
  }

  lines.push("");
  for (const n of targetNodes) {
    if (n.id === targetRootId || !n.parentId || !targetIds.has(n.parentId)) {
      continue;
    }
    lines.push(
      `  ${toSafeMermaidId(n.parentId)} --> ${toSafeMermaidId(n.id)}`,
    );
  }

  const crossEdges = graph.edges.filter(
    (e) =>
      e.kind !== "hierarchy" &&
      targetIds.has(e.source) &&
      targetIds.has(e.target),
  );
  if (crossEdges.length > 0) {
    lines.push("");
    for (const e of crossEdges) {
      const src = toSafeMermaidId(e.source);
      const tgt = toSafeMermaidId(e.target);
      const lbl = e.label ? escapeMermaidText(e.label) : e.kind;
      lines.push(`  ${src} -. "${lbl}" .-> ${tgt}`);
    }
  }

  lines.push("");
  lines.push("  classDef core fill:#0e7490,stroke:#22d3ee,color:#ffffff,stroke-width:2px;");
  lines.push("  classDef supporting fill:#1e1b4b,stroke:#818cf8,color:#e2e8f0;");
  lines.push("  classDef detail fill:#0f172a,stroke:#64748b,color:#cbd5e1;");
  for (const n of targetNodes) {
    lines.push(`  class ${toSafeMermaidId(n.id)} ${n.importance};`);
  }

  return lines.join("\n");
}

// ─── Prompt Builders ────────────────────────────────────────────────────────

export interface MindmapPromptContext {
  sourceMode: MindmapSourceMode;
  subjectName?: string | null;
  moduleName?: string | null;
  topicName?: string | null;
  conceptPrompt?: string | null;
  depth?: MindmapDepthPreset;
  syllabusContext?: string;
  materialExcerpts?: string;
  notesInventorySummary?: string;
  hasNoteTools?: boolean;
  maxNodesCap?: number;
}

export function buildMindmapGenerationPrompt(ctx: MindmapPromptContext): {
  system: string;
  user: string;
} {
  const baseDepth =
    ctx.depth === "compact"
      ? { min: 8, max: 12, label: "focused high-level overview" }
      : ctx.depth === "deep"
        ? { min: 18, max: 26, label: "deep exam-ready concept graph" }
        : { min: 12, max: 18, label: "balanced concept mindmap" };
  const cappedMax = ctx.maxNodesCap
    ? Math.max(8, Math.min(baseDepth.max, ctx.maxNodesCap))
    : baseDepth.max;
  const cappedMin = Math.min(baseDepth.min, Math.max(6, cappedMax - 3));
  const depthConfig = {
    min: cappedMin,
    max: cappedMax,
    desc: `${baseDepth.label} (${cappedMin}–${cappedMax} nodes)`,
  };

  const targetFocus = [
    ctx.subjectName ? `Subject: ${ctx.subjectName}` : null,
    ctx.moduleName ? `Module: ${ctx.moduleName}` : null,
    ctx.topicName ? `Topic: ${ctx.topicName}` : null,
    ctx.conceptPrompt ? `Custom Focus / Concept: ${ctx.conceptPrompt}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const toolGuidance = ctx.hasNoteTools
    ? `\nNOTE INSPECTION TOOLS:
You have document tools (\`list_subject_notes\`, \`search_notes\`, \`read_note_pages\`). If the excerpts below are incomplete or you need exact theorems/formulas/definitions from uploaded course PDFs, inspect the relevant pages before generating the final JSON.`
    : "";

  const system = `You are an expert academic concept architect designing a structured, interactive study mindmap for a university student.

TARGET SCOPE:
${targetFocus || "General Academic Concept"}
Target Size: ${depthConfig.desc}
${toolGuidance}

OUTPUT CONTRACT — Return ONLY a single valid JSON object (no markdown fences, no prose outside JSON) with this exact structure:
{
  "title": "Concise Mindmap Title",
  "subtitle": "1-line scope summary",
  "rootId": "n1",
  "nodes": [
    {
      "id": "n1",
      "label": "Short Node Label (2-5 words)",
      "summary": "Crisp 1-2 sentence explanation of intuition & mechanism. Supports inline LaTeX like $E = mc^2$.",
      "formula": "Key LaTeX expression e.g. $$\\\\det(A - \\\\lambda I) = 0$$ (omit if none)",
      "codeSnippet": "Concise pseudocode/code (omit if none)",
      "examTip": "High-yield exam pitfall or memory hook (omit if none)",
      "importance": "core | supporting | detail",
      "parentId": null
    }
  ],
  "edges": [
    {
      "id": "e1",
      "source": "n3",
      "target": "n7",
      "label": "requires / contrasts with",
      "kind": "cross-link | prerequisite | contrast"
    }
  ]
}

STRICT DESIGN RULES:
1. GROUNDING FIRST: Ground definitions, notation, theorems, and examples in the provided syllabus and uploaded note excerpts whenever available. Do NOT fabricate citations.
2. TREE + CROSS-LINKS ONLY:
   - Exactly ONE root node with "parentId": null and "importance": "core" matching "rootId".
   - Every other node MUST have a valid "parentId" pointing to another node in "nodes" (forming an acyclic tree with 2–4 hierarchy levels).
   - In "edges", include ONLY 2–5 meaningful non-parent cross-links ("prerequisite", "contrast", or "cross-link"). Do NOT emit parent-child "hierarchy" edges in "edges" (parentId already defines the tree!).
3. CONCISE ACADEMIC DETAIL (avoid verbose paragraphs so JSON never truncates):
   - "label": 2–5 words, scannable inside a graph node.
   - "summary": crisp 1–2 sentences (<= 240 chars) explaining intuition + mechanism.
   - "formula": include key equations in LaTeX (DOUBLE-ESCAPE backslashes inside JSON strings, e.g. "\\\\frac{a}{b}"). Omit key if not applicable.
   - "codeSnippet": concise snippet only for CS/programming topics. Omit key if not applicable.
   - "examTip": specific exam trap or grading check on core/supporting nodes. Omit key if not applicable.
4. SIZE: Generate ${depthConfig.min} to ${depthConfig.max} nodes with balanced branching (3–5 main branches from root, 2–3 details per branch).`;

  const materialParts: string[] = [];
  if (ctx.syllabusContext?.trim()) {
    materialParts.push(`SYLLABUS CONTEXT:\n${ctx.syllabusContext.trim()}`);
  }
  if (ctx.notesInventorySummary?.trim()) {
    materialParts.push(`UPLOADED NOTES INVENTORY:\n${ctx.notesInventorySummary.trim()}`);
  }
  if (ctx.materialExcerpts?.trim()) {
    materialParts.push(`COURSE MATERIAL EXCERPTS:\n${ctx.materialExcerpts.trim()}`);
  } else {
    materialParts.push(
      `COURSE MATERIAL EXCERPTS:\n(No uploaded note excerpts matched; generate a rigorous university-level mindmap aligned with the syllabus/topic above.)`,
    );
  }

  const user = `${materialParts.join("\n\n---\n\n")}\n\nGenerate the structured mindmap JSON now.`;
  return { system, user };
}

export function buildMindmapExpandPrompt(params: {
  graph: MindmapGraph;
  targetNode: MindmapNode;
  focusPrompt?: string | null;
  materialExcerpts?: string;
}): { system: string; user: string } {
  const existingSummary = params.graph.nodes
    .map((n) => `- ${n.id}: "${n.label}" (parent: ${n.parentId ?? "ROOT"}, ${n.importance})`)
    .join("\n");

  const system = `You are expanding ONE branch of an existing academic study mindmap.
Return ONLY a valid JSON object (no markdown fences) with new child nodes under targetNodeId="${params.targetNode.id}" and optional cross-links to existing nodes:
{
  "nodes": [
    {
      "id": "${params.targetNode.id}-sub-1",
      "label": "Short Child Label (2-6 words)",
      "summary": "Clear 2-3 sentence explanation with inline LaTeX ($...$) if relevant.",
      "formula": "Optional LaTeX formula (double-escaped backslashes like \\\\frac) or null",
      "codeSnippet": "Optional code/pseudocode or null",
      "examTip": "Optional exam tip or pitfall or null",
      "importance": "supporting | detail",
      "parentId": "${params.targetNode.id}"
    }
  ],
  "edges": [
    {
      "id": "exp-e1",
      "source": "${params.targetNode.id}-sub-1",
      "target": "existing-node-id",
      "label": "short relationship",
      "kind": "cross-link | prerequisite | contrast"
    }
  ]
}

Rules:
- Create 3 to 5 distinct, non-duplicative child/grandchild nodes expanding "${params.targetNode.label}".
- Do NOT reuse any existing node ID.
- Ground formulas, edge cases, and terminology in the provided course material when present.`;

  const user = `MINDMAP TITLE: ${params.graph.title}
EXISTING NODES:
${existingSummary}

TARGET NODE TO EXPAND:
- id: ${params.targetNode.id}
- label: ${params.targetNode.label}
- summary: ${params.targetNode.summary}
${params.targetNode.formula ? `- formula: ${params.targetNode.formula}\n` : ""}${params.focusPrompt ? `\nSTUDENT FOCUS: ${params.focusPrompt}\n` : ""}${params.materialExcerpts ? `\nRELEVANT COURSE MATERIAL:\n${params.materialExcerpts.slice(0, 6000)}` : ""}

Generate 3-5 deeper child nodes and helpful cross-links as JSON.`;

  return { system, user };
}

export function buildMindmapQuizPrompt(params: {
  graphTitle: string;
  node: MindmapNode;
  parentLabel?: string | null;
  siblingLabels?: string[];
}): { system: string; user: string } {
  const system = `You are a university exam coach creating a fast 3-question diagnostic mini-quiz on ONE mindmap concept node.
Return ONLY a valid JSON object (no markdown fences):
{
  "questions": [
    {
      "id": "q1",
      "question": "Crisp conceptual, numerical, or pitfall-checking question (supports $...$ LaTeX with double-escaped backslashes).",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "explanation": "1-2 sentence explanation of why the answer is right and why common traps fail."
    }
  ]
}
Rules:
- Exactly 3 multiple-choice questions with 4 plausible options each.
- Test understanding, formula application, and any exam pitfall mentioned.`;

  const user = `MINDMAP: ${params.graphTitle}
${params.parentLabel ? `PARENT CONCEPT: ${params.parentLabel}\n` : ""}${params.siblingLabels?.length ? `RELATED SIBLINGS: ${params.siblingLabels.join(", ")}\n` : ""}NODE LABEL: ${params.node.label}
SUMMARY: ${params.node.summary}
${params.node.formula ? `FORMULA: ${params.node.formula}\n` : ""}${params.node.codeSnippet ? `CODE:\n${params.node.codeSnippet}\n` : ""}${params.node.examTip ? `EXAM TIP / PITFALL: ${params.node.examTip}\n` : ""}
Generate 3 quiz questions as JSON.`;

  return { system, user };
}
