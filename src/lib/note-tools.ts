import "server-only";
import { prisma } from "./prisma";
import { ensureActiveTerm } from "./terms";
import { ensureNoteText } from "./ai";
import { cleanExtractedDocumentText } from "./text-sanitize";
import { executeMathCompute } from "./math-compute";
import { logWarn } from "./logger";
import { hybridSearchNotes } from "./vector-search";

export interface AiToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: {
      type: "object";
      properties: Record<string, unknown>;
      required?: string[];
    };
  };
}

export interface AiToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export interface OpenedNoteRef {
  id: string;
  title: string;
  fileName: string;
  subjectName: string | null;
}

export const MATH_COMPUTE_TOOL: AiToolDefinition = {
  type: "function",
  function: {
    name: "math_compute",
    description:
      "Exact rational (fraction) matrix & arithmetic calculator. Use this to compute or verify matrix inverse, RREF, determinant, matrix multiplication (e.g. A * A^-1 == I), linear system solve, LU decomposition, or scalar arithmetic without rounding/sign errors.",
    parameters: {
      type: "object",
      properties: {
        operation: {
          type: "string",
          enum: ["inverse", "rref", "det", "multiply", "solve", "lu", "eval"],
          description: "Exact operation to run.",
        },
        matrixA: {
          type: "array",
          description:
            "2D array of numbers or fraction strings (e.g. [[1,1,3],[1,3,-3],[-2,-4,-4]] or [['3','1','3/2']]). Required for all matrix operations.",
          items: { type: "array", items: {} },
        },
        matrixB: {
          type: "array",
          description:
            "Second 2D array (for 'multiply' or column vector [[b1],[b2],...] for 'solve').",
          items: { type: "array", items: {} },
        },
        expression: {
          type: "string",
          description: "Scalar arithmetic expression for 'eval', e.g. '3/2 - 6*(-1/4)'.",
        },
      },
      required: ["operation"],
    },
  },
};

export const NOTE_READER_TOOLS: AiToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "list_subject_notes",
      description:
        "List uploaded course PDFs and notes available for the current subject (or across the active semester), including noteId, title, fileName, totalPages, charCount, and opening preview.",
      parameters: {
        type: "object",
        properties: {
          subjectOnly: {
            type: "boolean",
            description:
              "Set true to list only notes in the active subject (default), or false to include notes from other subjects too.",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_notes",
      description:
        "Hybrid semantic vector + keyword search inside uploaded course PDFs/notes for a topic name, theorem, formula, definition, or concept. Returns ranked [Page N] snippets, relevance scores, match types, and noteIds.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Topic phrase or keywords to search inside the uploaded notes.",
          },
          noteId: {
            type: "string",
            description: "Optional noteId (or partial title) to restrict search to one PDF/note.",
          },
          maxMatches: {
            type: "integer",
            description: "Maximum snippets to return (default 6, max 10).",
          },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_note_pages",
      description:
        "Read verbatim pages or text sections from a specific uploaded note/PDF by noteId. Use this to inspect definitions, worked examples, derivations, or adjacent pages.",
      parameters: {
        type: "object",
        properties: {
          noteId: {
            type: "string",
            description: "The noteId returned by list_subject_notes or search_notes.",
          },
          startPage: {
            type: "integer",
            description: "1-based start page/slide number to read (for PDFs/PPTs).",
          },
          endPage: {
            type: "integer",
            description:
              "1-based inclusive end page number (recommended span <= 8 pages per call).",
          },
          charOffset: {
            type: "integer",
            description: "Fallback character offset for plain text/DOCX notes without page numbers.",
          },
        },
        required: ["noteId"],
      },
    },
  },
];

interface CachedNote {
  id: string;
  title: string;
  fileName: string;
  fileType: string;
  filePath: string;
  subjectId: string | null;
  subjectName: string | null;
  extractedText: string | null;
  resolvedText: string | null;
  pageCount: number | null;
}

function countPageMarkers(text: string | null): number | null {
  if (!text) return null;
  const re = /\[(?:Page|Slide)\s+(\d+)\]/gi;
  let maxPage = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const p = Number(m[1]);
    if (p > maxPage) maxPage = p;
  }
  return maxPage > 0 ? maxPage : null;
}

function cleanSnippetWhitespace(text: string): string {
  return cleanExtractedDocumentText(text);
}

export function createNoteToolExecutor(options: {
  userId: string;
  termId?: string;
  subjectId?: string | null;
  initialOpenedNotes?: OpenedNoteRef[];
  onProgress?: (statusLine: string) => void;
}) {
  const openedMap = new Map<string, OpenedNoteRef>();
  for (const n of options.initialOpenedNotes || []) {
    openedMap.set(n.id, n);
  }

  let catalogPromise: Promise<CachedNote[]> | null = null;

  const getCatalog = async (): Promise<CachedNote[]> => {
    if (!catalogPromise) {
      catalogPromise = (async () => {
        const termId = options.termId || (await ensureActiveTerm(options.userId)).id;
        const rows = await prisma.note.findMany({
          where: { userId: options.userId, termId },
          include: { subject: { select: { name: true } } },
          orderBy: { uploadedAt: "desc" },
        });
        return rows.map((r) => ({
          id: r.id,
          title: r.title,
          fileName: r.fileName,
          fileType: r.fileType,
          filePath: r.filePath,
          subjectId: r.subjectId,
          subjectName: r.subject?.name || null,
          extractedText: r.extractedText,
          resolvedText: null,
          pageCount: countPageMarkers(r.extractedText),
        }));
      })();
    }
    return catalogPromise;
  };

  const resolveNoteText = async (item: CachedNote): Promise<string> => {
    if (item.resolvedText !== null) return item.resolvedText;
    const raw = (await ensureNoteText(item)) || "";
    const text = raw ? cleanExtractedDocumentText(raw) : "";
    item.resolvedText = text;
    if (!item.pageCount && text) {
      item.pageCount = countPageMarkers(text);
    }
    return text;
  };

  const trackOpened = (item: CachedNote) => {
    openedMap.set(item.id, {
      id: item.id,
      title: item.title,
      fileName: item.fileName,
      subjectName: item.subjectName,
    });
  };

  const resolveTargetNote = (catalog: CachedNote[], ref: string): CachedNote | undefined => {
    const cleanRef = ref.trim();
    const byId = catalog.find((n) => n.id === cleanRef);
    if (byId) return byId;
    const lower = cleanRef.toLowerCase();
    return catalog.find(
      (n) =>
        n.title.toLowerCase() === lower ||
        n.fileName.toLowerCase() === lower ||
        n.title.toLowerCase().includes(lower) ||
        n.fileName.toLowerCase().includes(lower),
    );
  };

  const execute = async (
    name: string,
    rawArgs: string | Record<string, unknown>,
  ): Promise<{ resultJson: string; summary: string }> => {
    let args: Record<string, unknown> = {};
    if (typeof rawArgs === "string") {
      try {
        args = rawArgs.trim() ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};
      } catch {
        args = {};
      }
    } else if (rawArgs && typeof rawArgs === "object") {
      args = rawArgs;
    }

    if (name === "math_compute") {
      try {
        const result = executeMathCompute(args);
        const summary = `math_compute(${String(args.operation || "")}) -> verified`;
        options.onProgress?.(`[Tool] ${summary}`);
        return {
          summary,
          resultJson: JSON.stringify(result),
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Math computation error";
        const summary = `math_compute(${String(args.operation || "")}) -> error: ${msg}`;
        logWarn("note_tools", "math_compute_error", {
          operation: String(args.operation || ""),
          expression:
            typeof args.expression === "string"
              ? args.expression.slice(0, 200)
              : undefined,
          error: msg,
        });
        options.onProgress?.(`[Tool] ${summary}`);
        return {
          summary,
          resultJson: JSON.stringify({ error: msg }),
        };
      }
    }

    const catalog = await getCatalog();

    if (name === "list_subject_notes") {
      const subjectOnly = args.subjectOnly !== false && Boolean(options.subjectId);
      const scoped = subjectOnly
        ? catalog.filter((n) => n.subjectId === options.subjectId)
        : catalog;
      const list = scoped.length > 0 ? scoped : catalog;

      const entries = await Promise.all(
        list.slice(0, 20).map(async (item) => {
          const text = await resolveNoteText(item);
          return {
            noteId: item.id,
            title: item.title,
            fileName: item.fileName,
            subjectName: item.subjectName,
            totalPages: item.pageCount,
            totalChars: text.length,
            preview: cleanSnippetWhitespace(text.slice(0, 260)),
          };
        }),
      );

      const summary = `list_subject_notes -> ${entries.length} document(s)`;
      options.onProgress?.(`[Tool] ${summary}`);
      return {
        summary,
        resultJson: JSON.stringify({ notes: entries }),
      };
    }

    if (name === "search_notes") {
      const query = String(args.query || "").trim();
      const noteRef = typeof args.noteId === "string" ? args.noteId.trim() : "";
      const maxMatches = Math.max(
        1,
        Math.min(10, Number(args.maxMatches) || 6),
      );

      if (!query) {
        return {
          summary: "search_notes -> empty query",
          resultJson: JSON.stringify({ error: "Provide a non-empty query string." }),
        };
      }

      let pool = options.subjectId
        ? catalog.filter((n) => n.subjectId === options.subjectId)
        : catalog;
      if (pool.length === 0) pool = catalog;

      if (noteRef) {
        const matched = resolveTargetNote(catalog, noteRef);
        if (matched) pool = [matched];
      }

      const searchResult = await hybridSearchNotes({
        userId: options.userId,
        query,
        noteIds: pool.map((n) => n.id),
        maxMatches,
      });

      const catalogById = new Map(catalog.map((n) => [n.id, n]));
      for (const hit of searchResult.matches) {
        const note = catalogById.get(hit.noteId);
        if (note) trackOpened(note);
      }

      const summary = `search_notes("${query}") -> ${searchResult.matches.length} hybrid match(es)`;
      options.onProgress?.(`[Tool] ${summary}`);
      return {
        summary,
        resultJson: JSON.stringify({
          query,
          searchMode: searchResult.searchMode,
          embeddingModel: searchResult.embeddingModel,
          matches: searchResult.matches.map((h) => ({
            noteId: h.noteId,
            title: h.title,
            fileName: h.fileName,
            pageNumber: h.pageNumber,
            chunkIndex: h.chunkIndex,
            score: Number(h.score.toFixed(4)),
            vectorScore: Number(h.vectorScore.toFixed(4)),
            keywordScore: Number(h.keywordScore.toFixed(4)),
            matchType: h.matchType,
            snippet: h.snippet,
          })),
        }),
      };
    }

    if (name === "read_note_pages") {
      const noteRef = String(args.noteId || "").trim();
      const target = resolveTargetNote(catalog, noteRef);
      if (!target) {
        return {
          summary: `read_note_pages -> note not found (${noteRef})`,
          resultJson: JSON.stringify({
            error: `Note "${noteRef}" not found. Call list_subject_notes first.`,
          }),
        };
      }

      const text = await resolveNoteText(target);
      trackOpened(target);

      if (!text) {
        return {
          summary: `read_note_pages("${target.title}") -> empty text`,
          resultJson: JSON.stringify({
            noteId: target.id,
            title: target.title,
            content: "",
            note: "No extractable text was found inside this file.",
          }),
        };
      }

      const re = /\[(?:Page|Slide)\s+(\d+)\]/gi;
      const markers: Array<{ page: number; index: number }> = [];
      let m: RegExpExecArray | null;
      while ((m = re.exec(text)) !== null) {
        markers.push({ page: Number(m[1]), index: m.index });
      }

      const maxChars = 14000;
      if (markers.length > 0 && args.charOffset === undefined) {
        const reqStart = Math.max(1, Number(args.startPage) || 1);
        const reqEnd = Math.max(reqStart, Math.min(reqStart + 7, Number(args.endPage) || reqStart + 4));
        const startMarker =
          markers.find((mk) => mk.page >= reqStart) || markers[markers.length - 1];
        const afterEndMarker = markers.find((mk) => mk.page > reqEnd);
        const sliceStart = startMarker.index;
        const sliceEnd = afterEndMarker ? afterEndMarker.index : text.length;
        const rawSlice = cleanSnippetWhitespace(text.slice(sliceStart, sliceEnd));
        const clipped =
          rawSlice.length > maxChars
            ? `${rawSlice.slice(0, maxChars)}\n...[truncated page window; request fewer pages if needed]`
            : rawSlice;

        const summary = `read_note_pages("${target.title}", p.${reqStart}-${reqEnd})`;
        options.onProgress?.(`[Tool] ${summary}`);
        return {
          summary,
          resultJson: JSON.stringify({
            noteId: target.id,
            title: target.title,
            fileName: target.fileName,
            totalPages: target.pageCount,
            startPage: reqStart,
            endPage: reqEnd,
            hasMorePages: Boolean(afterEndMarker),
            content: clipped,
          }),
        };
      }

      const offset = Math.max(0, Number(args.charOffset) || 0);
      const rawWindow = cleanSnippetWhitespace(text.slice(offset, offset + maxChars));
      const summary = `read_note_pages("${target.title}", chars ${offset}-${offset + rawWindow.length})`;
      options.onProgress?.(`[Tool] ${summary}`);
      return {
        summary,
        resultJson: JSON.stringify({
          noteId: target.id,
          title: target.title,
          fileName: target.fileName,
          totalChars: text.length,
          charOffset: offset,
          nextCharOffset:
            offset + rawWindow.length < text.length ? offset + maxChars : null,
          content: rawWindow,
        }),
      };
    }

    return {
      summary: `Unknown tool ${name}`,
      resultJson: JSON.stringify({ error: `Unknown tool: ${name}` }),
    };
  };

  const getOpenedNotes = (): OpenedNoteRef[] => Array.from(openedMap.values());

  return { execute, getOpenedNotes };
}
