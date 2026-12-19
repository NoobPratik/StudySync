import "server-only";
import { prisma } from "./prisma";
import { ensureNoteText, getUserAiConfig } from "./ai";
import { getProviderKeyFromBaseUrl } from "./ai-presets";
import {
  buildEmbeddingsEndpointUrls,
  resolveEffectiveApiFormat,
} from "./ai-protocol";
import { cleanExtractedDocumentText, stripNulBytes } from "./text-sanitize";

export const LOCAL_EMBEDDING_MODEL = "local-tfidf-ngram-v1";
const LOCAL_VECTOR_DIM = 256;
const DEFAULT_MAX_CHUNK_CHARS = 1200;
const DEFAULT_OVERLAP_CHARS = 200;
const MAX_CHUNKS_PER_NOTE = 600;
const PROVIDER_FAILURE_TTL_MS = 5 * 60 * 1000;

const STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "but",
  "if",
  "of",
  "in",
  "on",
  "at",
  "to",
  "by",
  "for",
  "with",
  "from",
  "into",
  "about",
  "as",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "have",
  "has",
  "had",
  "do",
  "does",
  "did",
  "can",
  "could",
  "would",
  "should",
  "will",
  "this",
  "that",
  "these",
  "those",
  "what",
  "when",
  "where",
  "which",
  "who",
  "how",
  "why",
  "explain",
  "describe",
  "discuss",
  "topic",
  "module",
  "unit",
  "chapter",
  "notes",
  "note",
  "page",
  "slide",
]);

export interface TextChunk {
  pageNumber: number | null;
  chunkIndex: number;
  content: string;
  tokenCount: number;
}

export interface HybridSearchMatch {
  noteId: string;
  title: string;
  fileName: string;
  subjectId: string | null;
  pageNumber: number | null;
  chunkIndex: number;
  score: number;
  vectorScore: number;
  keywordScore: number;
  matchType: "hybrid" | "vector" | "keyword";
  snippet: string;
}

export interface HybridSearchResult {
  query: string;
  searchMode: "hybrid";
  embeddingModel: string;
  matches: HybridSearchMatch[];
}

// Tracks in-flight note indexing promises so concurrent searches/uploads don't duplicate work.
const inFlightIndexing = new Map<
  string,
  Promise<{ noteId: string; chunkCount: number; model: string; skipped?: boolean }>
>();

// Short-TTL circuit breaker for providers without a working embedding endpoint.
const failedEmbeddingProviders = new Map<string, number>();

export function clearEmbeddingProviderCache(): void {
  failedEmbeddingProviders.clear();
}

export function estimateTokenCount(text: string): number {
  const clean = text.trim();
  if (!clean) return 0;
  const words = clean.split(/\s+/).length;
  return Math.max(words, Math.ceil(clean.length / 4));
}

/**
 * Finds a natural split point <= targetEnd (newlines, sentences, or whitespace)
 * so chunks don't sever formulas or words unnecessarily.
 */
function findNaturalCut(text: string, start: number, targetEnd: number): number {
  if (targetEnd >= text.length) return text.length;

  const minCut = start + Math.floor((targetEnd - start) * 0.55);
  const window = text.slice(minCut, targetEnd);

  const paraIdx = window.lastIndexOf("\n\n");
  if (paraIdx !== -1) return minCut + paraIdx + 2;

  const lineIdx = window.lastIndexOf("\n");
  if (lineIdx !== -1) return minCut + lineIdx + 1;

  for (let i = window.length - 1; i >= 1; i--) {
    const ch = window[i - 1];
    const next = window[i];
    if ((ch === "." || ch === "!" || ch === "?") && /\s/.test(next)) {
      return minCut + i + 1;
    }
  }

  for (let i = window.length - 1; i >= 0; i--) {
    if (/\s/.test(window[i])) {
      return minCut + i + 1;
    }
  }

  return targetEnd;
}

function splitBodyWithOverlap(
  body: string,
  maxChars: number,
  overlapChars: number,
): string[] {
  const trimmed = body.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars) return [trimmed];

  const safeMax = Math.max(200, maxChars);
  const safeOverlap = Math.min(Math.max(0, overlapChars), Math.floor(safeMax / 2));
  const slices: string[] = [];

  let start = 0;
  while (start < trimmed.length) {
    const rawEnd = Math.min(trimmed.length, start + safeMax);
    const cutEnd = findNaturalCut(trimmed, start, rawEnd);
    const slice = trimmed.slice(start, cutEnd).trim();
    if (slice) slices.push(slice);
    if (cutEnd >= trimmed.length) break;

    let nextStart = Math.max(start + 1, cutEnd - safeOverlap);
    // Advance off the middle of a word when stepping back by overlap.
    if (nextStart > start && nextStart < cutEnd && !/\s/.test(trimmed[nextStart - 1])) {
      const nextSpace = trimmed.indexOf(" ", nextStart);
      if (nextSpace !== -1 && nextSpace < cutEnd - 20) {
        nextStart = nextSpace + 1;
      }
    }
    start = nextStart;
  }

  return slices;
}

/**
 * Page-aware smart chunking of extracted PDF/PPTX/note text.
 * Preserves [Page N] / [Slide N] markers on every chunk with overlap inside long pages.
 */
export function chunkNoteText(
  text: string,
  options?: { maxChunkChars?: number; overlapChars?: number },
): TextChunk[] {
  const cleaned = cleanExtractedDocumentText(text || "");
  if (!cleaned) return [];

  const maxChunkChars = Math.max(300, options?.maxChunkChars ?? DEFAULT_MAX_CHUNK_CHARS);
  const overlapChars = Math.max(0, options?.overlapChars ?? DEFAULT_OVERLAP_CHARS);

  const markerRe = /\[(Page|Slide)\s+(\d+)\]/gi;
  const markers: Array<{ label: string; pageNumber: number; index: number; endIndex: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = markerRe.exec(cleaned)) !== null) {
    markers.push({
      label: m[1].toLowerCase() === "slide" ? "Slide" : "Page",
      pageNumber: Number(m[2]),
      index: m.index,
      endIndex: m.index + m[0].length,
    });
  }

  const chunks: TextChunk[] = [];
  const pushChunk = (pageNumber: number | null, content: string) => {
    if (chunks.length >= MAX_CHUNKS_PER_NOTE) return;
    const sanitized = stripNulBytes(content).trim();
    if (!sanitized) return;
    chunks.push({
      pageNumber,
      chunkIndex: chunks.length,
      content: sanitized,
      tokenCount: estimateTokenCount(sanitized),
    });
  };

  if (markers.length > 0) {
    const preamble = cleaned.slice(0, markers[0].index).trim();
    if (preamble) {
      for (const slice of splitBodyWithOverlap(preamble, maxChunkChars, overlapChars)) {
        pushChunk(null, slice);
      }
    }

    for (let i = 0; i < markers.length; i++) {
      if (chunks.length >= MAX_CHUNKS_PER_NOTE) break;
      const cur = markers[i];
      const nextIndex = i + 1 < markers.length ? markers[i + 1].index : cleaned.length;
      const body = cleaned.slice(cur.endIndex, nextIndex).trim();
      if (!body) continue;

      const prefix = `[${cur.label} ${cur.pageNumber}]`;
      const bodyBudget = Math.max(200, maxChunkChars - prefix.length - 1);
      const slices = splitBodyWithOverlap(body, bodyBudget, overlapChars);
      for (const slice of slices) {
        pushChunk(cur.pageNumber, `${prefix}\n${slice}`);
      }
    }
    return chunks;
  }

  for (const slice of splitBodyWithOverlap(cleaned, maxChunkChars, overlapChars)) {
    pushChunk(null, slice);
  }
  return chunks;
}

function lightStem(word: string): string {
  if (word.length <= 3) return word;
  let w = word;
  if (w.endsWith("ies") && w.length > 4) {
    w = `${w.slice(0, -3)}y`;
  } else if (w.endsWith("sses") && w.length > 5) {
    w = w.slice(0, -2);
  } else if (w.endsWith("s") && !w.endsWith("ss") && w.length > 3) {
    w = w.slice(0, -1);
  }

  if (w.endsWith("ation") && w.length > 6) {
    w = `${w.slice(0, -5)}e`;
  } else if (w.endsWith("tion") && w.length > 5) {
    w = w.slice(0, -3);
  } else if (w.endsWith("ment") && w.length > 6) {
    w = w.slice(0, -4);
  } else if (w.endsWith("ness") && w.length > 6) {
    w = w.slice(0, -4);
  } else if (w.endsWith("ity") && w.length > 5) {
    w = w.slice(0, -3);
  } else if (w.endsWith("ing") && w.length > 5) {
    w = w.slice(0, -3);
  } else if (w.endsWith("ed") && w.length > 4) {
    w = w.slice(0, -2);
  } else if (w.endsWith("ly") && w.length > 4) {
    w = w.slice(0, -2);
  }
  return w.length >= 3 ? w : word;
}

function tokenizeWords(text: string): string[] {
  // Strip [Page N] / [Slide N] markers so page labels don't pollute semantic vectors
  const stripped = text.replace(/\[(?:Page|Slide)\s+\d+\]/gi, " ");
  return stripped
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function fnv1a32(str: string, seed = 2166136261): number {
  let hash = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}

function addSignedFeature(vec: Float64Array, feature: string, weight: number): void {
  const h1 = fnv1a32(feature, 2166136261);
  const h2 = fnv1a32(feature, 3735928559);
  const bucket = h1 % vec.length;
  const sign = (h2 & 1) === 0 ? 1 : -1;
  vec[bucket] += sign * weight;
}

/**
 * Deterministic local sparse-dense embedding via multi-granularity CountSketch
 * feature hashing (unigrams + stems + bigrams + character 3/4-grams), L2-normalized.
 */
export function generateLocalEmbedding(text: string): number[] {
  const words = tokenizeWords(text);
  const vec = new Float64Array(LOCAL_VECTOR_DIM);
  if (words.length === 0) return Array.from(vec);

  const wordCounts = new Map<string, number>();
  const stemCounts = new Map<string, number>();
  const significantWords: string[] = [];

  for (const w of words) {
    wordCounts.set(w, (wordCounts.get(w) ?? 0) + 1);
    const stem = lightStem(w);
    stemCounts.set(stem, (stemCounts.get(stem) ?? 0) + 1);
    if (!STOP_WORDS.has(w)) {
      significantWords.push(w);
    }
  }

  for (const [w, tf] of wordCounts) {
    const baseWeight = STOP_WORDS.has(w) ? 0.12 : 0.9;
    addSignedFeature(vec, `u:${w}`, baseWeight * (1 + Math.log(tf)));
  }

  for (const [stem, tf] of stemCounts) {
    const baseWeight = STOP_WORDS.has(stem) ? 0.1 : 1.05;
    addSignedFeature(vec, `s:${stem}`, baseWeight * (1 + Math.log(tf)));
  }

  // Bigrams on non-stopword sequence capture key concepts ("gram schmidt", "taylor series")
  const bigramCounts = new Map<string, number>();
  for (let i = 0; i + 1 < significantWords.length; i++) {
    const bg = `${lightStem(significantWords[i])}_${lightStem(significantWords[i + 1])}`;
    bigramCounts.set(bg, (bigramCounts.get(bg) ?? 0) + 1);
  }
  for (const [bg, tf] of bigramCounts) {
    addSignedFeature(vec, `b:${bg}`, 1.35 * (1 + 0.5 * Math.log(tf)));
  }

  // Character n-grams provide morphological / partial-word similarity
  const ngramCounts = new Map<string, number>();
  for (const w of significantWords) {
    if (w.length < 4) continue;
    const padded = `^${w}$`;
    for (let i = 0; i + 3 <= padded.length; i++) {
      const g3 = padded.slice(i, i + 3);
      ngramCounts.set(`3:${g3}`, (ngramCounts.get(`3:${g3}`) ?? 0) + 1);
    }
    for (let i = 0; i + 4 <= padded.length; i++) {
      const g4 = padded.slice(i, i + 4);
      ngramCounts.set(`4:${g4}`, (ngramCounts.get(`4:${g4}`) ?? 0) + 1);
    }
  }
  for (const [ng, tf] of ngramCounts) {
    addSignedFeature(vec, `c:${ng}`, 0.32 * (1 + 0.35 * Math.log(tf)));
  }

  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    normSq += vec[i] * vec[i];
  }
  if (normSq <= 0) return Array.from(vec);

  const invNorm = 1 / Math.sqrt(normSq);
  const out = new Array<number>(vec.length);
  for (let i = 0; i < vec.length; i++) {
    out[i] = Math.round(vec[i] * invNorm * 100000) / 100000;
  }
  return out;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  if (normA <= 0 || normB <= 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function isLikelyEmbeddingModel(name: string | null | undefined): boolean {
  if (!name) return false;
  return /(?:embed|embedding|bge|minilm|e5-|gte-|nomic|arctic)/i.test(name);
}

function isOllamaBaseUrl(baseUrl: string, providerKey: string): boolean {
  if (providerKey === "ollama") return true;
  try {
    const u = new URL(baseUrl);
    return u.port === "11434";
  } catch {
    return false;
  }
}

async function fetchJsonWithTimeout(
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
  timeoutMs: number,
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
    });
    const text = await res.text().catch(() => "");
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

function isNumericVector(v: unknown): v is number[] {
  return (
    Array.isArray(v) &&
    v.length >= 16 &&
    typeof v[0] === "number" &&
    Number.isFinite(v[0])
  );
}

async function tryOllamaEmbeddings(
  baseUrl: string,
  model: string,
  texts: string[],
  headers: Record<string, string>,
): Promise<number[][] | null> {
  let origin: string;
  try {
    origin = new URL(baseUrl).origin;
  } catch {
    return null;
  }

  // 1. Try modern Ollama batch endpoint (/api/embed)
  const batchRes = await fetchJsonWithTimeout(
    `${origin}/api/embed`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ model, input: texts }),
    },
    6000,
  ).catch(() => null);

  if (batchRes?.ok && batchRes.data && typeof batchRes.data === "object") {
    const embeddings = (batchRes.data as { embeddings?: unknown }).embeddings;
    if (
      Array.isArray(embeddings) &&
      embeddings.length === texts.length &&
      embeddings.every(isNumericVector)
    ) {
      return embeddings;
    }
  }

  // 2. Fallback to classic Ollama single-prompt /api/embeddings (probe first item)
  const probeRes = await fetchJsonWithTimeout(
    `${origin}/api/embeddings`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ model, prompt: texts[0] }),
    },
    4000,
  ).catch(() => null);

  const firstVec =
    probeRes?.ok && probeRes.data && typeof probeRes.data === "object"
      ? (probeRes.data as { embedding?: unknown }).embedding
      : null;

  if (!isNumericVector(firstVec)) return null;
  if (texts.length === 1) return [firstVec];

  const results: number[][] = new Array(texts.length);
  results[0] = firstVec;

  const concurrency = 4;
  let cursor = 1;
  let failed = false;

  const worker = async () => {
    while (!failed) {
      const idx = cursor++;
      if (idx >= texts.length) return;
      const res = await fetchJsonWithTimeout(
        `${origin}/api/embeddings`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ model, prompt: texts[idx] }),
        },
        5000,
      ).catch(() => null);
      const vec =
        res?.ok && res.data && typeof res.data === "object"
          ? (res.data as { embedding?: unknown }).embedding
          : null;
      if (!isNumericVector(vec)) {
        failed = true;
        return;
      }
      results[idx] = vec;
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, texts.length - 1) }, () => worker()),
  );

  return failed ? null : results;
}

async function tryOpenAiCompatibleEmbeddings(
  baseUrl: string,
  model: string,
  texts: string[],
  headers: Record<string, string>,
  timeoutMs: number,
  endpointOverride?: string,
): Promise<number[][] | null> {
  const endpoint = endpointOverride || `${baseUrl.replace(/\/+$/, "")}/embeddings`;
  const batchSize = 24;
  const allVectors: number[][] = [];

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const res = await fetchJsonWithTimeout(
      endpoint,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ model, input: batch }),
      },
      timeoutMs,
    ).catch(() => null);

    if (!res?.ok || !res.data || typeof res.data !== "object") {
      return null;
    }
    const items = (res.data as { data?: Array<{ index?: number; embedding?: unknown }> })
      .data;
    if (!Array.isArray(items) || items.length !== batch.length) {
      return null;
    }
    const sorted = [...items].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    for (const item of sorted) {
      if (!isNumericVector(item.embedding)) return null;
      allVectors.push(item.embedding);
    }
  }

  return allVectors.length === texts.length ? allVectors : null;
}

/**
 * Generates embeddings using the user's configured AI provider
 * (OpenAI-compatible /embeddings or Ollama /api/embeddings), with automatic
 * fallback to deterministic local TF-IDF/n-gram sparse-dense vectors.
 */
export async function generateEmbeddingsForTexts(
  texts: string[],
  userId: string,
): Promise<{ vectors: number[][]; model: string; isProvider: boolean }> {
  if (texts.length === 0) {
    return { vectors: [], model: LOCAL_EMBEDDING_MODEL, isProvider: false };
  }

  const localFallback = () => ({
    vectors: texts.map((t) => generateLocalEmbedding(t)),
    model: LOCAL_EMBEDDING_MODEL,
    isProvider: false,
  });

  let cfg;
  try {
    cfg = await getUserAiConfig(userId);
  } catch {
    return localFallback();
  }

  if (!cfg.aiEnabled) {
    return localFallback();
  }

  const baseUrl = (process.env.EMBEDDING_BASE_URL || cfg.baseUrl || "").replace(/\/+$/, "");
  if (!baseUrl) {
    return localFallback();
  }

  const providerKey = getProviderKeyFromBaseUrl(baseUrl);
  const effectiveFormat = resolveEffectiveApiFormat(baseUrl, cfg.apiFormat);
  // Providers known not to expose OpenAI-style embeddings unless overridden
  if (
    !process.env.EMBEDDING_BASE_URL &&
    !process.env.EMBEDDING_MODEL &&
    (providerKey === "groq" ||
      providerKey === "anthropic" ||
      effectiveFormat === "anthropic" ||
      effectiveFormat === "gemini")
  ) {
    return localFallback();
  }

  if (
    (providerKey === "openai" || providerKey === "gemini" || providerKey === "openrouter") &&
    !cfg.apiKey
  ) {
    return localFallback();
  }

  let candidateModel = process.env.EMBEDDING_MODEL?.trim() || "";
  const isOllama = effectiveFormat === "ollama" || isOllamaBaseUrl(baseUrl, providerKey);

  if (!candidateModel) {
    if (providerKey === "openai") {
      candidateModel = "text-embedding-3-small";
    } else if (providerKey === "gemini") {
      candidateModel = "text-embedding-004";
    } else if (isOllama) {
      if (isLikelyEmbeddingModel(cfg.fastModel)) {
        candidateModel = cfg.fastModel!;
      } else if (isLikelyEmbeddingModel(cfg.model)) {
        candidateModel = cfg.model;
      } else {
        candidateModel = "nomic-embed-text";
      }
    } else if (isLikelyEmbeddingModel(cfg.fastModel)) {
      candidateModel = cfg.fastModel!;
    } else if (isLikelyEmbeddingModel(cfg.model)) {
      candidateModel = cfg.model;
    } else {
      // Custom OpenAI-compatible server: try fastModel or model in case it serves embeddings
      candidateModel = cfg.fastModel || cfg.model;
    }
  }

  if (!candidateModel) {
    return localFallback();
  }

  const cacheKey = `${baseUrl}::${candidateModel}`;
  const failedUntil = failedEmbeddingProviders.get(cacheKey);
  if (failedUntil && failedUntil > Date.now()) {
    return localFallback();
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
  };

  let vectors: number[][] | null = null;
  if (isOllama) {
    vectors = await tryOllamaEmbeddings(baseUrl, candidateModel, texts, headers);
    if (!vectors) {
      vectors = await tryOpenAiCompatibleEmbeddings(
        baseUrl,
        candidateModel,
        texts,
        headers,
        5000,
      );
    }
  } else {
    const timeoutMs =
      providerKey === "openai" || providerKey === "gemini" || providerKey === "openrouter"
        ? 10000
        : 4500;
    const candidateEndpoints = buildEmbeddingsEndpointUrls(
      baseUrl,
      effectiveFormat,
    );
    for (const ep of candidateEndpoints) {
      vectors = await tryOpenAiCompatibleEmbeddings(
        baseUrl,
        candidateModel,
        texts,
        headers,
        timeoutMs,
        ep,
      );
      if (vectors) break;
    }
  }

  if (!vectors) {
    failedEmbeddingProviders.set(cacheKey, Date.now() + PROVIDER_FAILURE_TTL_MS);
    return localFallback();
  }

  failedEmbeddingProviders.delete(cacheKey);
  return {
    vectors,
    model: `${providerKey}:${candidateModel}`,
    isProvider: true,
  };
}

/**
 * Chunks and indexes a single note into NoteChunk rows.
 * Deduplicates concurrent calls for the same noteId.
 */
export async function indexNoteChunks(
  noteId: string,
  options?: { force?: boolean; userId?: string },
): Promise<{ noteId: string; chunkCount: number; model: string; skipped?: boolean }> {
  const inflightKey = `${noteId}:${options?.force ? "force" : "lazy"}`;
  const existingPromise = inFlightIndexing.get(inflightKey);
  if (existingPromise) return existingPromise;

  const task = (async () => {
    const note = await prisma.note.findUnique({
      where: { id: noteId },
      select: {
        id: true,
        userId: true,
        fileName: true,
        fileType: true,
        filePath: true,
        extractedText: true,
      },
    });

    if (!note || (options?.userId && note.userId !== options.userId)) {
      return { noteId, chunkCount: 0, model: LOCAL_EMBEDDING_MODEL, skipped: true };
    }

    if (!options?.force) {
      const existingCount = await prisma.noteChunk.count({
        where: { noteId: note.id },
      });
      if (existingCount > 0) {
        return {
          noteId: note.id,
          chunkCount: existingCount,
          model: LOCAL_EMBEDDING_MODEL,
          skipped: true,
        };
      }
    }

    const resolvedText = (await ensureNoteText(note)) || "";
    const chunks = chunkNoteText(resolvedText);

    if (chunks.length === 0) {
      if (options?.force) {
        await prisma.noteChunk.deleteMany({ where: { noteId: note.id } });
      }
      return { noteId: note.id, chunkCount: 0, model: LOCAL_EMBEDDING_MODEL };
    }

    const { vectors, model } = await generateEmbeddingsForTexts(
      chunks.map((c) => c.content),
      note.userId,
    );

    await prisma.$transaction(async (tx) => {
      await tx.noteChunk.deleteMany({ where: { noteId: note.id } });
      const rows = chunks.map((chunk, i) => ({
        noteId: note.id,
        userId: note.userId,
        pageNumber: chunk.pageNumber,
        chunkIndex: chunk.chunkIndex,
        content: chunk.content,
        embeddingJson: JSON.stringify(vectors[i] ?? []),
        embeddingModel: model,
        tokenCount: chunk.tokenCount,
      }));
      for (let i = 0; i < rows.length; i += 100) {
        await tx.noteChunk.createMany({
          data: rows.slice(i, i + 100),
        });
      }
    });

    return { noteId: note.id, chunkCount: chunks.length, model };
  })();

  inFlightIndexing.set(inflightKey, task);
  try {
    return await task;
  } finally {
    inFlightIndexing.delete(inflightKey);
  }
}

/**
 * Lazily indexes any notes in the given list that have no NoteChunk rows yet.
 */
export async function ensureNotesIndexed(
  noteIds: string[],
  userId: string,
): Promise<void> {
  if (noteIds.length === 0) return;
  const uniqueIds = Array.from(new Set(noteIds));

  const indexed = await prisma.noteChunk.findMany({
    where: { userId, noteId: { in: uniqueIds } },
    select: { noteId: true },
    distinct: ["noteId"],
  });
  const indexedSet = new Set(indexed.map((r) => r.noteId));
  const missingIds = uniqueIds.filter((id) => !indexedSet.has(id));

  for (const id of missingIds) {
    await indexNoteChunks(id, { userId, force: false });
  }
}

/**
 * Explicit re-indexing helper for one note, a subject, or a user's active notes.
 */
export async function reindexUserNotes(
  userId: string,
  options?: {
    noteId?: string;
    termId?: string;
    subjectId?: string;
    force?: boolean;
  },
): Promise<{
  indexedNotes: number;
  totalChunks: number;
  results: Array<{ noteId: string; chunkCount: number; model: string }>;
}> {
  const notes = await prisma.note.findMany({
    where: {
      userId,
      ...(options?.noteId ? { id: options.noteId } : {}),
      ...(options?.termId ? { termId: options.termId } : {}),
      ...(options?.subjectId ? { subjectId: options.subjectId } : {}),
    },
    select: { id: true },
  });

  const results: Array<{ noteId: string; chunkCount: number; model: string }> = [];
  let totalChunks = 0;

  for (const n of notes) {
    const res = await indexNoteChunks(n.id, {
      userId,
      force: options?.force ?? true,
    });
    results.push({
      noteId: res.noteId,
      chunkCount: res.chunkCount,
      model: res.model,
    });
    totalChunks += res.chunkCount;
  }

  return {
    indexedNotes: results.length,
    totalChunks,
    results,
  };
}

function parseEmbeddingJson(raw: string | null): number[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === "number") {
      return parsed as number[];
    }
    return null;
  } catch {
    return null;
  }
}

function buildCleanSnippet(
  content: string,
  queryTerms: string[],
  maxLength = 650,
): string {
  const cleaned = cleanExtractedDocumentText(content);
  if (cleaned.length <= maxLength) return cleaned;

  const lower = cleaned.toLowerCase();
  let bestPos = -1;
  let bestDensity = -1;

  for (const term of queryTerms) {
    let idx = lower.indexOf(term);
    while (idx !== -1) {
      const windowSlice = lower.slice(
        Math.max(0, idx - 120),
        Math.min(lower.length, idx + 360),
      );
      let hits = 0;
      for (const t of queryTerms) {
        if (windowSlice.includes(t)) hits += 1;
      }
      if (hits > bestDensity) {
        bestDensity = hits;
        bestPos = idx;
      }
      idx = lower.indexOf(term, idx + term.length);
    }
  }

  if (bestPos === -1 || bestPos < 180) {
    const cut = findNaturalCut(cleaned, 0, maxLength);
    return `${cleaned.slice(0, cut).trim()}...`;
  }

  const markerMatch = cleaned.match(/^\[(?:Page|Slide)\s+\d+\]/i);
  const markerHeader = markerMatch ? `${markerMatch[0]}\n` : "";
  const bodyBudget = maxLength - markerHeader.length;

  let start = Math.max(markerHeader.length, bestPos - Math.floor(bodyBudget * 0.35));
  if (start > markerHeader.length) {
    const space = cleaned.indexOf(" ", start);
    if (space !== -1 && space < bestPos) start = space + 1;
  }
  const rawEnd = Math.min(cleaned.length, start + bodyBudget);
  const end = findNaturalCut(cleaned, start, rawEnd);

  const prefixEllipsis = start > markerHeader.length ? "..." : "";
  const suffixEllipsis = end < cleaned.length ? "..." : "";
  return `${markerHeader}${prefixEllipsis}${cleaned.slice(start, end).trim()}${suffixEllipsis}`;
}

/**
 * Hybrid Vector + BM25 Keyword Search combined via Reciprocal Rank Fusion (RRF).
 * Lazily indexes any unindexed notes in the candidate pool before ranking.
 */
export async function hybridSearchNotes(options: {
  userId: string;
  query: string;
  noteIds?: string[];
  termId?: string;
  subjectId?: string | null;
  maxMatches?: number;
}): Promise<HybridSearchResult> {
  const query = options.query.trim();
  const maxMatches = Math.max(1, Math.min(20, options.maxMatches ?? 6));

  if (!query) {
    return {
      query: "",
      searchMode: "hybrid",
      embeddingModel: LOCAL_EMBEDDING_MODEL,
      matches: [],
    };
  }

  let targetNoteIds = options.noteIds ? Array.from(new Set(options.noteIds)) : null;
  if (!targetNoteIds) {
    const notes = await prisma.note.findMany({
      where: {
        userId: options.userId,
        ...(options.termId ? { termId: options.termId } : {}),
        ...(options.subjectId ? { subjectId: options.subjectId } : {}),
      },
      select: { id: true },
    });
    targetNoteIds = notes.map((n) => n.id);
  }

  if (targetNoteIds.length === 0) {
    return {
      query,
      searchMode: "hybrid",
      embeddingModel: LOCAL_EMBEDDING_MODEL,
      matches: [],
    };
  }

  await ensureNotesIndexed(targetNoteIds, options.userId);

  const chunks = await prisma.noteChunk.findMany({
    where: {
      userId: options.userId,
      noteId: { in: targetNoteIds },
    },
    select: {
      id: true,
      noteId: true,
      pageNumber: true,
      chunkIndex: true,
      content: true,
      embeddingJson: true,
      embeddingModel: true,
      tokenCount: true,
      note: {
        select: {
          id: true,
          title: true,
          fileName: true,
          subjectId: true,
        },
      },
    },
  });

  if (chunks.length === 0) {
    return {
      query,
      searchMode: "hybrid",
      embeddingModel: LOCAL_EMBEDDING_MODEL,
      matches: [],
    };
  }

  // Embed query locally (always) and via provider (if any chunks use a remote model)
  const localQueryVec = generateLocalEmbedding(query);
  const hasRemoteChunks = chunks.some(
    (c) => c.embeddingModel && c.embeddingModel !== LOCAL_EMBEDDING_MODEL,
  );
  const providerQuery = hasRemoteChunks
    ? await generateEmbeddingsForTexts([query], options.userId)
    : null;
  const providerQueryVec = providerQuery?.isProvider ? providerQuery.vectors[0] : null;
  const providerModel = providerQuery?.isProvider ? providerQuery.model : null;

  // Prepare BM25 corpus statistics
  const rawQueryWords = tokenizeWords(query);
  const significantQueryWords = rawQueryWords.filter((w) => !STOP_WORDS.has(w));
  const queryTerms = Array.from(
    new Set(significantQueryWords.length > 0 ? significantQueryWords : rawQueryWords),
  );
  const queryStems = Array.from(new Set(queryTerms.map((t) => lightStem(t))));
  const phraseLower = query.toLowerCase();

  const docTermFreqs: Array<Map<string, number>> = new Array(chunks.length);
  const docLengths: number[] = new Array(chunks.length);
  const df = new Map<string, number>();

  let totalLength = 0;
  for (let i = 0; i < chunks.length; i++) {
    const words = tokenizeWords(chunks[i].content);
    const tf = new Map<string, number>();
    const seenInDoc = new Set<string>();

    for (const w of words) {
      tf.set(w, (tf.get(w) ?? 0) + 1);
      seenInDoc.add(w);
      const stem = lightStem(w);
      if (stem !== w) {
        tf.set(`stem:${stem}`, (tf.get(`stem:${stem}`) ?? 0) + 1);
        seenInDoc.add(`stem:${stem}`);
      }
    }

    for (const term of seenInDoc) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }

    docTermFreqs[i] = tf;
    docLengths[i] = Math.max(1, words.length);
    totalLength += docLengths[i];
  }

  const avgdl = Math.max(1, totalLength / chunks.length);
  const N = chunks.length;
  const k1 = 1.5;
  const b = 0.75;

  const scored = chunks.map((chunk, idx) => {
    // 1. Vector cosine similarity
    const storedVec = parseEmbeddingJson(chunk.embeddingJson);
    let vectorScore = 0;

    if (
      providerQueryVec &&
      providerModel &&
      chunk.embeddingModel === providerModel &&
      storedVec &&
      storedVec.length === providerQueryVec.length
    ) {
      vectorScore = Math.max(0, cosineSimilarity(providerQueryVec, storedVec));
    } else if (
      chunk.embeddingModel === LOCAL_EMBEDDING_MODEL &&
      storedVec &&
      storedVec.length === localQueryVec.length
    ) {
      vectorScore = Math.max(0, cosineSimilarity(localQueryVec, storedVec));
    } else {
      const fallbackVec = generateLocalEmbedding(chunk.content);
      vectorScore = Math.max(0, cosineSimilarity(localQueryVec, fallbackVec));
    }

    // 2. Okapi BM25 keyword score (exact terms + stem matches + phrase & title boost)
    const tf = docTermFreqs[idx];
    const dl = docLengths[idx];
    let bm25Score = 0;

    for (const term of queryTerms) {
      const exactTf = tf.get(term) ?? 0;
      const stemKey = `stem:${lightStem(term)}`;
      const stemTf = tf.get(stemKey) ?? 0;
      const effectiveTf = exactTf + 0.6 * stemTf;
      if (effectiveTf <= 0) continue;

      const docFreq = Math.max(df.get(term) ?? 0, df.get(stemKey) ?? 0);
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const tfNorm =
        (effectiveTf * (k1 + 1)) /
        (effectiveTf + k1 * (1 - b + b * (dl / avgdl)));
      bm25Score += idf * tfNorm;
    }

    const contentLower = chunk.content.toLowerCase();
    if (phraseLower.length >= 4 && contentLower.includes(phraseLower)) {
      bm25Score += 3.0;
    }

    const titleLower = chunk.note.title.toLowerCase();
    for (const stem of queryStems) {
      if (stem.length >= 3 && titleLower.includes(stem)) {
        bm25Score += 0.35;
      }
    }

    return {
      chunk,
      vectorScore,
      bm25Score,
      vecRank: 0,
      bm25Rank: 0,
      rrfScore: 0,
    };
  });

  // Assign ranks for Reciprocal Rank Fusion
  const byVector = [...scored]
    .filter((item) => item.vectorScore > 0.04)
    .sort((a, b) => b.vectorScore - a.vectorScore);
  byVector.forEach((item, i) => {
    item.vecRank = i + 1;
  });

  const byBm25 = [...scored]
    .filter((item) => item.bm25Score > 0)
    .sort((a, b) => b.bm25Score - a.bm25Score);
  byBm25.forEach((item, i) => {
    item.bm25Rank = i + 1;
  });

  const RRF_K = 60;
  const candidates = scored.filter(
    (item) => item.bm25Score > 0 || item.vectorScore >= 0.14,
  );

  for (const item of candidates) {
    const vecPart = item.vecRank > 0 ? 1 / (RRF_K + item.vecRank) : 0;
    const kwPart = item.bm25Rank > 0 ? 1.15 / (RRF_K + item.bm25Rank) : 0;
    item.rrfScore = vecPart + kwPart;
  }

  candidates.sort((a, b) => {
    if (b.rrfScore !== a.rrfScore) return b.rrfScore - a.rrfScore;
    return b.bm25Score + b.vectorScore - (a.bm25Score + a.vectorScore);
  });

  const snippetTerms = queryTerms.length > 0 ? queryTerms : rawQueryWords;
  const top = candidates.slice(0, maxMatches).map((item) => {
    const matchType: "hybrid" | "vector" | "keyword" =
      item.bm25Score > 0 && item.vectorScore >= 0.18
        ? "hybrid"
        : item.bm25Score > 0
          ? "keyword"
          : "vector";

    return {
      noteId: item.chunk.note.id,
      title: item.chunk.note.title,
      fileName: item.chunk.note.fileName,
      subjectId: item.chunk.note.subjectId,
      pageNumber: item.chunk.pageNumber,
      chunkIndex: item.chunk.chunkIndex,
      score: item.rrfScore,
      vectorScore: item.vectorScore,
      keywordScore: item.bm25Score,
      matchType,
      snippet: buildCleanSnippet(item.chunk.content, snippetTerms, 650),
    };
  });

  return {
    query,
    searchMode: "hybrid",
    embeddingModel: providerModel || LOCAL_EMBEDDING_MODEL,
    matches: top,
  };
}
