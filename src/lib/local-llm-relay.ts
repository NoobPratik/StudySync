import {
  computeDynamicAiBudgets,
  extractInlineToolCallsFromText,
  parseOllamaShowResponse,
  scaleTokensForProfile,
  type ModelMetadata,
} from "./model-capabilities";

export interface RelayToolDefinition {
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

export interface RelayToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export type RelayMessageContent =
  | string
  | Array<
      | { type: "text"; text: string }
      | { type: "image_url"; image_url: { url: string } }
    >;

export interface RelayChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: RelayMessageContent | null;
  tool_calls?: RelayToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface RelayOpenedNoteRef {
  id: string;
  title: string;
  fileName: string;
  subjectName: string | null;
}

export type LocalLlmErrorKind =
  | "abort"
  | "cors_or_network"
  | "timeout"
  | "http"
  | "empty";

export interface LocalLlmErrorInfo {
  kind: LocalLlmErrorKind;
  message: string;
  isCorsOrNetwork: boolean;
  isHttps: boolean;
  baseUrl: string;
  hints: string[];
}

export class LocalLlmRelayError extends Error {
  info: LocalLlmErrorInfo;

  constructor(info: LocalLlmErrorInfo) {
    super(info.message);
    this.name = "LocalLlmRelayError";
    this.info = info;
  }
}

export interface LocalCorsSetupItem {
  id: string;
  title: string;
  badge: string;
  description: string;
  command?: string;
}

const LOCAL_HOSTNAMES = new Set([
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "[::1]",
]);

function parseUrlSafe(rawUrl: string): URL | null {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;
  try {
    return new URL(withScheme);
  } catch {
    return null;
  }
}

export function isLocalLlmBaseUrl(baseUrl: string): boolean {
  const parsed = parseUrlSafe(baseUrl);
  if (parsed) {
    return LOCAL_HOSTNAMES.has(parsed.hostname.toLowerCase());
  }
  const clean = (baseUrl || "").trim().toLowerCase();
  return (
    clean.includes("://localhost") ||
    clean.includes("://127.0.0.1") ||
    clean.includes("://0.0.0.0") ||
    clean.includes("://[::1]")
  );
}

export function normalizeLocalFetchBaseUrl(baseUrl: string): string {
  const trimmed = (baseUrl || "").trim().replace(/\/+$/, "");
  const parsed = parseUrlSafe(trimmed);
  if (!parsed) return trimmed;
  // Browsers (especially Chrome on macOS/Windows) reject fetch() to 0.0.0.0;
  // route to 127.0.0.1 instead while preserving port and path.
  if (parsed.hostname === "0.0.0.0") {
    parsed.hostname = "127.0.0.1";
    return parsed.toString().replace(/\/+$/, "");
  }
  return trimmed;
}

export function isOllamaBaseUrl(baseUrl: string): boolean {
  return /11434|ollama/i.test(baseUrl || "");
}

export function getOllamaRootUrl(baseUrl: string): string {
  return normalizeLocalFetchBaseUrl(baseUrl).replace(/\/v1\/?$/i, "");
}

export function isHttpsPageContext(): boolean {
  return (
    typeof window !== "undefined" && window.location.protocol === "https:"
  );
}

export function getCurrentOriginForCors(): string {
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin;
  }
  return "https://your-studysync-domain.com";
}

export function getLocalCorsSetupInstructions(
  origin = getCurrentOriginForCors(),
): LocalCorsSetupItem[] {
  return [
    {
      id: "ollama",
      title: "Ollama",
      badge: "Port 11434",
      description:
        "Allow browser origins via OLLAMA_ORIGINS before starting Ollama (or add it to your systemd/macOS service env).",
      command: `OLLAMA_ORIGINS='*' ollama serve`,
    },
    {
      id: "lmstudio",
      title: "LM Studio",
      badge: "Port 1234",
      description:
        "Open Developer (Local Server) -> Server Settings -> turn ON 'Enable CORS' before starting the server.",
    },
    {
      id: "llamacpp-vllm",
      title: "llama.cpp / vLLM",
      badge: "Port 8080 / 8000",
      description:
        "Start llama-server with --cors (or vLLM with --allowed-origins) so browser preflight OPTIONS requests succeed.",
      command: `llama-server -m model.gguf --port 8080 --cors\n# or vLLM:\nvllm serve <model> --port 8000 --allowed-origins '["${origin}","*"]'`,
    },
    {
      id: "chrome-pna",
      title: "Chrome Local Network Access",
      badge: "Browser Permission",
      description:
        "If prompted by Chrome, click Allow for Local Network Access. You can also click the site settings icon in the address bar -> Site settings -> Local network access -> Allow.",
    },
  ];
}

export function classifyLocalFetchError(
  err: unknown,
  baseUrl: string,
): LocalLlmErrorInfo {
  const isHttps = isHttpsPageContext();
  const origin = getCurrentOriginForCors();

  if (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.message === "Request stopped by user")
  ) {
    return {
      kind: "abort",
      message: "Request stopped by user",
      isCorsOrNetwork: false,
      isHttps,
      baseUrl,
      hints: [],
    };
  }

  if (
    (err instanceof DOMException && err.name === "TimeoutError") ||
    (err instanceof Error && /timed out/i.test(err.message))
  ) {
    return {
      kind: "timeout",
      message:
        err instanceof Error
          ? err.message
          : "Local LLM request timed out before finishing.",
      isCorsOrNetwork: false,
      isHttps,
      baseUrl,
      hints: [
        "Increase Timeout (sec) in AI Settings or switch to a smaller/faster local model.",
      ],
    };
  }

  const rawMessage = err instanceof Error ? err.message : String(err || "");
  const isTypeOrNetworkError =
    err instanceof TypeError ||
    (err instanceof DOMException && err.name === "SecurityError") ||
    /failed to fetch|networkerror|load failed|cors|mixed content|private network/i.test(
      rawMessage,
    );

  if (isTypeOrNetworkError) {
    const hints = [
      `Ensure your local LLM server is running at ${baseUrl}.`,
      `Enable CORS for ${origin} (Ollama: OLLAMA_ORIGINS='*', LM Studio: Enable CORS toggle, llama.cpp/vLLM: --cors).`,
      ...(isHttps
        ? [
            "In Chrome/Edge, allow 'Local network access' in the address bar site permissions when prompted.",
          ]
        : []),
    ];

    return {
      kind: "cors_or_network",
      message: isHttps
        ? `Browser blocked or could not reach ${baseUrl} from HTTPS (${origin}). Allow CORS on your local LLM server (e.g. OLLAMA_ORIGINS='*'), grant Chrome Local Network Access, and verify the server is running.`
        : `Browser could not reach ${baseUrl}. Make sure your local LLM server is running and allows CORS.`,
      isCorsOrNetwork: true,
      isHttps,
      baseUrl,
      hints,
    };
  }

  return {
    kind: "http",
    message: rawMessage || `Local LLM request to ${baseUrl} failed.`,
    isCorsOrNetwork: false,
    isHttps,
    baseUrl,
    hints: [],
  };
}

function safeParseToolArgsObject(rawArgs: string): Record<string, unknown> {
  try {
    const parsed = rawArgs.trim() ? JSON.parse(rawArgs) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function toOllamaMessagesPayload(messages: RelayChatMessage[]) {
  return messages.map((m) => {
    const baseText = !m.content
      ? ""
      : typeof m.content === "string"
        ? m.content
        : m.content
            .filter(
              (p): p is { type: "text"; text: string } => p.type === "text",
            )
            .map((p) => p.text)
            .join("\n");

    const images = Array.isArray(m.content)
      ? m.content
          .filter(
            (p): p is { type: "image_url"; image_url: { url: string } } =>
              p.type === "image_url",
          )
          .map((p) => p.image_url.url.replace(/^data:[^;]+;base64,/i, ""))
      : [];

    return {
      role: m.role,
      content: baseText,
      ...(images.length > 0 ? { images } : {}),
      ...(m.tool_calls && m.tool_calls.length > 0
        ? {
            tool_calls: m.tool_calls.map((tc) => ({
              type: "function",
              function: {
                name: tc.function.name,
                arguments: safeParseToolArgsObject(tc.function.arguments),
              },
            })),
          }
        : {}),
      ...(m.name && m.role === "tool" ? { tool_name: m.name } : {}),
    };
  });
}

function normalizeNativeToolCalls(
  rawCalls?: Array<{
    id?: string;
    function?: { name?: string; arguments?: unknown };
  }>,
  round = 0,
): RelayToolCall[] {
  if (!Array.isArray(rawCalls) || rawCalls.length === 0) return [];
  return rawCalls
    .filter((tc) => tc.function?.name)
    .map((tc, idx) => ({
      id: tc.id || `call_${round}_${idx}`,
      type: "function" as const,
      function: {
        name: tc.function!.name!,
        arguments:
          typeof tc.function!.arguments === "string"
            ? tc.function!.arguments
            : JSON.stringify(tc.function!.arguments || {}),
      },
    }));
}

function splitInlineThinkTags(raw: string): {
  cleanContent: string;
  extractedThinking: string;
} {
  const thinkParts: string[] = [];
  let clean = raw
    .replace(/<think>([\s\S]*?)<\/think>/gi, (_, inner) => {
      if (inner && String(inner).trim()) thinkParts.push(String(inner).trim());
      return "";
    })
    .trim();

  const strayCloseIdx = clean.indexOf("</think>");
  if (strayCloseIdx !== -1) {
    const preThink = clean.slice(0, strayCloseIdx).trim();
    if (preThink) thinkParts.push(preThink);
    clean = clean.slice(strayCloseIdx + 8).trim();
  }

  return {
    cleanContent: clean,
    extractedThinking: thinkParts.join("\n\n"),
  };
}

function createAbortWithTimeout(
  parentSignal: AbortSignal | undefined,
  timeoutMs: number,
) {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(
      new Error(`Local AI provider timed out after ${Math.round(timeoutMs / 1000)}s`),
    );
  }, timeoutMs);

  const onParentAbort = () => {
    controller.abort(parentSignal?.reason || new DOMException("Aborted", "AbortError"));
  };

  if (parentSignal) {
    if (parentSignal.aborted) {
      onParentAbort();
    } else {
      parentSignal.addEventListener("abort", onParentAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener("abort", onParentAbort);
    },
  };
}

export async function fetchBrowserLocalModels(options: {
  baseUrl: string;
  apiKey?: string | null;
  timeoutMs?: number;
}): Promise<{
  models: string[];
  modelMeta: Record<string, ModelMetadata>;
}> {
  const fetchBase = normalizeLocalFetchBaseUrl(options.baseUrl);
  const isOllama = isOllamaBaseUrl(fetchBase);
  const timeoutMs = options.timeoutMs ?? 12000;
  const { signal, cleanup } = createAbortWithTimeout(undefined, timeoutMs);

  const headers: Record<string, string> = {};
  if (options.apiKey?.trim()) {
    headers.Authorization = `Bearer ${options.apiKey.trim()}`;
  }

  try {
    const models: string[] = [];
    const modelMeta: Record<string, ModelMetadata> = {};

    try {
      const res = await fetch(`${fetchBase}/models`, {
        method: "GET",
        headers,
        signal,
      });
      if (res.ok) {
        const data = (await res.json()) as {
          data?: Array<{
            id?: string;
            context_length?: number;
            max_model_len?: number;
            meta?: { n_ctx_train?: number };
          }>;
          models?: Array<{ name?: string; id?: string; context_length?: number }>;
        };

        for (const m of data.data || []) {
          if (!m.id) continue;
          models.push(m.id);
          const ctx =
            m.context_length || m.max_model_len || m.meta?.n_ctx_train;
          if (typeof ctx === "number" && ctx >= 2048) {
            modelMeta[m.id] = { contextWindow: ctx };
          }
        }
        if (models.length === 0) {
          for (const m of data.models || []) {
            const id = m.id || m.name || "";
            if (!id) continue;
            models.push(id);
            if (
              typeof m.context_length === "number" &&
              m.context_length >= 2048
            ) {
              modelMeta[id] = { contextWindow: m.context_length };
            }
          }
        }
      }
    } catch (err) {
      if (!isOllama) throw err;
    }

    if (models.length === 0 && isOllama) {
      const tagsRes = await fetch(`${getOllamaRootUrl(fetchBase)}/api/tags`, {
        method: "GET",
        signal,
      });
      if (!tagsRes.ok) {
        throw new Error(`HTTP ${tagsRes.status} from Ollama /api/tags`);
      }
      const tagsJson = (await tagsRes.json()) as {
        models?: Array<{
          name?: string;
          model?: string;
          details?: { parameter_size?: string; family?: string };
        }>;
      };
      for (const m of tagsJson.models || []) {
        const id = m.name || m.model || "";
        if (!id) continue;
        models.push(id);
        if (m.details?.parameter_size || m.details?.family) {
          modelMeta[id] = {
            ...(modelMeta[id] || {}),
            ...(m.details.parameter_size ? { parameterSize: m.details.parameter_size } : {}),
            ...(m.details.family ? { family: m.details.family } : {}),
          };
        }
      }
    }

    if (isOllama && models.length > 0) {
      const ollamaRoot = getOllamaRootUrl(fetchBase);
      await Promise.all(
        models.slice(0, 16).map(async (id) => {
          try {
            const showRes = await fetch(`${ollamaRoot}/api/show`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ model: id }),
              signal: AbortSignal.timeout(4000),
            });
            if (!showRes.ok) return;
            const showJson = (await showRes.json()) as Record<string, unknown>;
            const parsedMeta = parseOllamaShowResponse(showJson);
            if (Object.keys(parsedMeta).length > 0) {
              modelMeta[id] = { ...(modelMeta[id] || {}), ...parsedMeta };
            }
          } catch {
            // Non-fatal metadata lookup
          }
        }),
      );
    }

    return { models, modelMeta };
  } catch (err) {
    throw new LocalLlmRelayError(classifyLocalFetchError(err, options.baseUrl));
  } finally {
    cleanup();
  }
}

export async function testBrowserLocalLlmConnection(options: {
  baseUrl: string;
  model: string;
  apiKey?: string | null;
  timeoutSeconds?: number;
}): Promise<{
  ok: boolean;
  latencyMs: number;
  models: string[];
  modelMeta: Record<string, ModelMetadata>;
  resolvedModel?: string;
  reply?: string;
  error?: string;
  errorInfo?: LocalLlmErrorInfo;
}> {
  const startedAt = performance.now();
  const fetchBase = normalizeLocalFetchBaseUrl(options.baseUrl);
  const isOllama = isOllamaBaseUrl(fetchBase);
  const timeoutMs = Math.max(
    10000,
    Math.min(60000, (options.timeoutSeconds || 30) * 1000),
  );

  let discoveredModels: string[] = [];
  let modelMeta: Record<string, ModelMetadata> = {};

  try {
    const listed = await fetchBrowserLocalModels({
      baseUrl: options.baseUrl,
      apiKey: options.apiKey,
      timeoutMs: 8000,
    });
    discoveredModels = listed.models;
    modelMeta = listed.modelMeta;
  } catch (err) {
    const info =
      err instanceof LocalLlmRelayError
        ? err.info
        : classifyLocalFetchError(err, options.baseUrl);
    if (info.isCorsOrNetwork) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - startedAt),
        models: [],
        modelMeta: {},
        error: info.message,
        errorInfo: info,
      };
    }
  }

  // Test an actual POST completion with JSON headers so CORS preflight (OPTIONS)
  // and Private Network Access are both exercised exactly like real chat.
  const { signal, didTimeout, cleanup } = createAbortWithTimeout(
    undefined,
    timeoutMs,
  );

  const testModel =
    options.model.trim() || discoveredModels[0] || "qwen3.5:9b";

  try {
    if (isOllama) {
      const nativeEndpoint = `${getOllamaRootUrl(fetchBase)}/api/chat`;
      try {
        const res = await fetch(nativeEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal,
          body: JSON.stringify({
            model: testModel,
            stream: false,
            think: false,
            messages: [
              {
                role: "system",
                content: "Reply in one short sentence confirming you are online.",
              },
              { role: "user", content: "Ping from StudySync." },
            ],
            options: { num_predict: 60 },
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            model?: string;
            message?: { content?: string };
          };
          const raw = data.message?.content?.trim() || "";
          const { cleanContent } = splitInlineThinkTags(raw);
          return {
            ok: true,
            latencyMs: Math.round(performance.now() - startedAt),
            models: discoveredModels,
            modelMeta,
            resolvedModel: data.model || testModel,
            reply: cleanContent || raw || "Connected!",
          };
        }
      } catch (err) {
        const info = classifyLocalFetchError(err, options.baseUrl);
        if (info.isCorsOrNetwork) {
          return {
            ok: false,
            latencyMs: Math.round(performance.now() - startedAt),
            models: discoveredModels,
            modelMeta,
            error: info.message,
            errorInfo: info,
          };
        }
      }
    }

    const res = await fetch(`${fetchBase}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${options.apiKey?.trim() || "ollama"}`,
      },
      signal,
      body: JSON.stringify({
        model: testModel,
        max_tokens: 60,
        stream: false,
        messages: [
          {
            role: "system",
            content: "Reply in one short sentence confirming you are online.",
          },
          { role: "user", content: "Ping from StudySync." },
        ],
      }),
    });

    const text = await res.text();
    if (!res.ok) {
      const hintModels =
        discoveredModels.length > 0
          ? ` Available models: ${discoveredModels.slice(0, 6).join(", ")}`
          : "";
      const msg = `HTTP ${res.status} from ${fetchBase}/chat/completions: ${text.slice(0, 180) || res.statusText}.${hintModels}`;
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - startedAt),
        models: discoveredModels,
        modelMeta,
        error: msg,
        errorInfo: {
          kind: "http",
          message: msg,
          isCorsOrNetwork: false,
          isHttps: isHttpsPageContext(),
          baseUrl: options.baseUrl,
          hints: [],
        },
      };
    }

    const parsed = JSON.parse(text) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawReply = parsed.choices?.[0]?.message?.content?.trim() || "";
    const { cleanContent } = splitInlineThinkTags(rawReply);

    return {
      ok: true,
      latencyMs: Math.round(performance.now() - startedAt),
      models: discoveredModels,
      modelMeta,
      resolvedModel: parsed.model || testModel,
      reply: cleanContent || rawReply || "Connected!",
    };
  } catch (err) {
    const info = didTimeout()
      ? classifyLocalFetchError(
          new Error(`Local LLM timed out after ${Math.round(timeoutMs / 1000)}s`),
          options.baseUrl,
        )
      : classifyLocalFetchError(err, options.baseUrl);
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - startedAt),
      models: discoveredModels,
      modelMeta,
      error: info.message,
      errorInfo: info,
    };
  } finally {
    cleanup();
  }
}

export interface LocalLlmRelayOptions {
  baseUrl: string;
  apiKey?: string | null;
  model: string;
  messages: RelayChatMessage[];
  tools?: RelayToolDefinition[];
  think?: boolean;
  temperature?: number;
  topP?: number;
  presencePenalty?: number;
  repeatPenalty?: number;
  maxTokens?: number;
  maxThinkingChars?: number;
  contextWindow?: number;
  jsonMode?: boolean;
  timeoutSeconds?: number;
  maxToolRounds?: number;
  termId?: string;
  subjectId?: string | null;
  initialOpenedNotes?: RelayOpenedNoteRef[];
  signal?: AbortSignal;
  onToken: (token: string) => void;
  onThinking?: (thinkingToken: string) => void;
  onToolProgress?: (
    summary: string,
    openedNotes: RelayOpenedNoteRef[],
  ) => void;
}

export interface LocalLlmRelayResult {
  content: string;
  thinking: string;
  model: string;
  openedNotes: RelayOpenedNoteRef[];
  toolSummaries: string[];
  durationMs: number;
}

export async function runLocalLlmChatRelay(
  options: LocalLlmRelayOptions,
): Promise<LocalLlmRelayResult> {
  const startedAt = Date.now();
  const fetchBase = normalizeLocalFetchBaseUrl(options.baseUrl);
  const endpoint = `${fetchBase}/chat/completions`;
  const isOllama = isOllamaBaseUrl(fetchBase);
  const timeoutMs =
    Math.max(30, Math.min(900, options.timeoutSeconds ?? 300)) * 1000;
  const budgets = computeDynamicAiBudgets(
    options.contextWindow ?? 32768,
    options.model,
  );
  const effectiveMaxTokens = scaleTokensForProfile(options.maxTokens, budgets);

  const effectiveMaxThinkingChars = options.maxThinkingChars
    ? Math.min(options.maxThinkingChars, budgets.profile.maxThinkingCharsCap)
    : options.think === false
      ? Math.min(4000, budgets.profile.maxThinkingCharsCap)
      : budgets.maxThinkingChars;

  const preparedMessages: RelayChatMessage[] =
    options.think === false && !isOllama
      ? options.messages.map((m, idx) => {
          if (idx !== options.messages.length - 1 || m.role !== "user") {
            return m;
          }
          if (typeof m.content === "string") {
            return m.content.includes("/no_think")
              ? m
              : { ...m, content: `${m.content}\n/no_think` };
          }
          return m;
        })
      : options.messages;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${options.apiKey?.trim() || "ollama"}`,
  };

  const detectThinkingAbort = (thinkBuf: string): string | null => {
    if (effectiveMaxThinkingChars && thinkBuf.length > effectiveMaxThinkingChars) {
      return `AI thinking exceeded ${effectiveMaxThinkingChars} characters before emitting final output.`;
    }
    if (thinkBuf.length >= 2400) {
      const headNeedle = thinkBuf.slice(0, 260).trim();
      if (headNeedle.length >= 160 && thinkBuf.indexOf(headNeedle, 400) !== -1) {
        return "Stopped early because the model restarted the exact same thinking block.";
      }
      const win = thinkBuf.slice(-3200);
      const needle = win.slice(-240).trim();
      if (needle.length >= 160) {
        const before = win.slice(0, -240);
        const h1 = before.indexOf(needle);
        if (h1 !== -1) {
          const h2 = before.indexOf(needle, h1 + 160);
          if (h2 !== -1) {
            return "Stopped early because the model repeated the exact same thinking block 3 times in a loop.";
          }
        }
      }
    }
    return null;
  };

  let currentMessages = [...preparedMessages];
  let toolsAllowed = Boolean(
    options.tools?.length && budgets.profile.supportsTools,
  );
  const maxToolRounds = toolsAllowed
    ? Math.min(options.maxToolRounds ?? 5, Math.max(1, budgets.maxToolRounds))
    : 0;
  let fullContent = "";
  let fullThinking = "";
  let resolvedModel = options.model;
  let openedNotes: RelayOpenedNoteRef[] = [...(options.initialOpenedNotes || [])];
  const toolSummaries: string[] = [];

  for (let round = 0; round <= maxToolRounds; round++) {
    const offerTools = toolsAllowed && round < maxToolRounds;
    let roundContent = "";
    let roundThinking = "";
    let roundToolCalls: RelayToolCall[] = [];
    let roundHandled = false;

    // Use Ollama native /api/chat when think=false (or explicitly set on Ollama)
    // so Qwen 3.5 / thinking models respect think:false reliably.
    if (isOllama && options.think === false) {
      const ollamaEndpoint = `${getOllamaRootUrl(fetchBase)}/api/chat`;
      const nativeBody = JSON.stringify({
        model: options.model,
        messages: toOllamaMessagesPayload(currentMessages),
        stream: true,
        think: false,
        ...(offerTools ? { tools: options.tools } : {}),
        ...(!offerTools && options.jsonMode ? { format: "json" } : {}),
        options: {
          num_ctx: budgets.contextWindow,
          temperature: options.temperature ?? 0.4,
          ...(options.topP !== undefined ? { top_p: options.topP } : {}),
          ...(options.repeatPenalty !== undefined
            ? { repeat_penalty: options.repeatPenalty }
            : {}),
          ...(options.presencePenalty !== undefined
            ? { presence_penalty: options.presencePenalty }
            : {}),
          ...(effectiveMaxTokens ? { num_predict: effectiveMaxTokens } : {}),
        },
      });

      const { signal, didTimeout, cleanup } = createAbortWithTimeout(
        options.signal,
        timeoutMs,
      );

      let nativeRes: Response | null = null;
      try {
        nativeRes = await fetch(ollamaEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: nativeBody,
          signal,
        });
      } catch (err) {
        cleanup();
        if (options.signal?.aborted) {
          throw new LocalLlmRelayError(
            classifyLocalFetchError(
              new DOMException("Aborted", "AbortError"),
              options.baseUrl,
            ),
          );
        }
        if (didTimeout()) {
          throw new LocalLlmRelayError(
            classifyLocalFetchError(
              new Error(`Local AI timed out after ${Math.round(timeoutMs / 1000)}s`),
              options.baseUrl,
            ),
          );
        }
        const info = classifyLocalFetchError(err, options.baseUrl);
        if (info.isCorsOrNetwork) {
          throw new LocalLlmRelayError(info);
        }
        nativeRes = null;
      }

      if (nativeRes && nativeRes.ok && nativeRes.body) {
        const reader = nativeRes.body.getReader();
        const decoder = new TextDecoder();
        let nBuf = "";
        let insideInlineThink = false;
        const nativeCalls: RelayToolCall[] = [];

        const emitContentWithThinkTags = (delta: string) => {
          let remaining = delta;
          while (remaining.length > 0) {
            if (!insideInlineThink) {
              const openIdx = remaining.indexOf("<think>");
              if (openIdx === -1) {
                roundContent += remaining;
                options.onToken(remaining);
                remaining = "";
              } else {
                const before = remaining.slice(0, openIdx);
                if (before) {
                  roundContent += before;
                  options.onToken(before);
                }
                insideInlineThink = true;
                remaining = remaining.slice(openIdx + 7);
              }
            } else {
              const closeIdx = remaining.indexOf("</think>");
              if (closeIdx === -1) {
                roundThinking += remaining;
                fullThinking += remaining;
                options.onThinking?.(remaining);
                remaining = "";
              } else {
                const thinkPart = remaining.slice(0, closeIdx);
                if (thinkPart) {
                  roundThinking += thinkPart;
                  fullThinking += thinkPart;
                  options.onThinking?.(thinkPart);
                }
                insideInlineThink = false;
                remaining = remaining.slice(closeIdx + 8);
              }
            }
          }
        };

        const parseNativeLine = (line: string) => {
          const clean = line.trim();
          if (!clean) return;
          let chunk: {
            model?: string;
            error?: string;
            message?: {
              content?: string;
              thinking?: string;
              tool_calls?: Array<{
                id?: string;
                function?: { name?: string; arguments?: unknown };
              }>;
            };
          };
          try {
            chunk = JSON.parse(clean);
          } catch {
            return;
          }
          if (chunk.error) {
            throw new Error(chunk.error);
          }
          if (chunk.model) resolvedModel = chunk.model;
          if (chunk.message?.thinking) {
            roundThinking += chunk.message.thinking;
            fullThinking += chunk.message.thinking;
            options.onThinking?.(chunk.message.thinking);
          }
          if (chunk.message?.tool_calls && chunk.message.tool_calls.length > 0) {
            nativeCalls.push(
              ...normalizeNativeToolCalls(chunk.message.tool_calls, round),
            );
          }
          if (chunk.message?.content) {
            emitContentWithThinkTags(chunk.message.content);
          }
        };

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            nBuf += decoder.decode(value, { stream: true });
            const lines = nBuf.split(/\r?\n/);
            nBuf = lines.pop() || "";
            for (const l of lines) parseNativeLine(l);
          }
          if (nBuf.trim()) parseNativeLine(nBuf);
        } catch (err) {
          if (options.signal?.aborted) {
            throw new LocalLlmRelayError(
              classifyLocalFetchError(
                new DOMException("Aborted", "AbortError"),
                options.baseUrl,
              ),
            );
          }
          throw err instanceof LocalLlmRelayError
            ? err
            : new LocalLlmRelayError(
                classifyLocalFetchError(err, options.baseUrl),
              );
        } finally {
          cleanup();
        }

        if (roundContent.trim() || nativeCalls.length > 0) {
          roundToolCalls = nativeCalls;
          roundHandled = true;
        }
      } else {
        cleanup();
        if (nativeRes && !nativeRes.ok) {
          await nativeRes.text().catch(() => "");
        }
      }
    }

    if (!roundHandled) {
      const bodyObj: Record<string, unknown> = {
        model: options.model,
        messages: currentMessages,
        temperature: options.temperature ?? 0.4,
        ...(options.topP !== undefined ? { top_p: options.topP } : {}),
        ...(options.presencePenalty !== undefined
          ? { presence_penalty: options.presencePenalty }
          : {}),
        ...(isOllama && options.repeatPenalty !== undefined
          ? { repeat_penalty: options.repeatPenalty }
          : {}),
        ...(options.think === false
          ? {
              reasoning_effort: "none",
              chat_template_kwargs: { enable_thinking: false },
            }
          : {}),
        stream: true,
        ...(effectiveMaxTokens ? { max_tokens: effectiveMaxTokens } : {}),
        ...(!offerTools && options.jsonMode
          ? { response_format: { type: "json_object" } }
          : {}),
        ...(offerTools ? { tools: options.tools, tool_choice: "auto" } : {}),
      };

      const { signal, didTimeout, cleanup } = createAbortWithTimeout(
        options.signal,
        timeoutMs,
      );

      let httpRes: Response;
      try {
        httpRes = await fetch(endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify(bodyObj),
          signal,
        });

        if (httpRes.status === 400) {
          const errBody = await httpRes.text().catch(() => "");
          if (offerTools && /tool/i.test(errBody)) {
            toolsAllowed = false;
          }
          delete bodyObj.tools;
          delete bodyObj.tool_choice;
          delete bodyObj.response_format;
          delete bodyObj.repeat_penalty;
          delete bodyObj.presence_penalty;
          delete bodyObj.reasoning_effort;
          delete bodyObj.chat_template_kwargs;

          httpRes = await fetch(endpoint, {
            method: "POST",
            headers,
            body: JSON.stringify(bodyObj),
            signal,
          });
        }
      } catch (err) {
        cleanup();
        if (options.signal?.aborted) {
          throw new LocalLlmRelayError(
            classifyLocalFetchError(
              new DOMException("Aborted", "AbortError"),
              options.baseUrl,
            ),
          );
        }
        if (didTimeout()) {
          throw new LocalLlmRelayError(
            classifyLocalFetchError(
              new Error(`Local AI timed out after ${Math.round(timeoutMs / 1000)}s`),
              options.baseUrl,
            ),
          );
        }
        throw new LocalLlmRelayError(
          classifyLocalFetchError(err, options.baseUrl),
        );
      }

      if (!httpRes.ok) {
        const errText = await httpRes.text().catch(() => "");
        cleanup();
        const msg = `Local AI provider returned HTTP ${httpRes.status}: ${errText.slice(0, 240) || httpRes.statusText}`;
        throw new LocalLlmRelayError({
          kind: "http",
          message: msg,
          isCorsOrNetwork: false,
          isHttps: isHttpsPageContext(),
          baseUrl: options.baseUrl,
          hints: [],
        });
      }

      const contentType = String(httpRes.headers.get("content-type") || "");
      try {
        if (contentType.includes("application/json") || !httpRes.body) {
          const rawJson = await httpRes.text();
          const data = JSON.parse(rawJson) as {
            choices?: Array<{
              message?: {
                content?: string | null;
                reasoning?: string;
                reasoning_content?: string;
                thinking?: string;
                tool_calls?: Array<{
                  id?: string;
                  function?: { name?: string; arguments?: unknown };
                }>;
              };
            }>;
            model?: string;
          };
          if (data.model) resolvedModel = data.model;
          const msg = data.choices?.[0]?.message;
          const thinkStr =
            msg?.reasoning || msg?.reasoning_content || msg?.thinking || "";
          if (thinkStr) {
            roundThinking += thinkStr;
            fullThinking += thinkStr;
            options.onThinking?.(thinkStr);
          }
          const rawText = msg?.content?.trim() || "";
          const { cleanContent, extractedThinking } =
            splitInlineThinkTags(rawText);
          if (extractedThinking) {
            roundThinking += extractedThinking;
            fullThinking += extractedThinking;
            options.onThinking?.(extractedThinking);
          }
          const finalText = cleanContent || rawText;
          if (finalText) {
            roundContent = finalText;
            options.onToken(finalText);
          }
          roundToolCalls = normalizeNativeToolCalls(msg?.tool_calls, round);
        } else {
          const reader = httpRes.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          let insideThinkTag = false;
          const streamedCallsMap = new Map<
            number,
            {
              id: string;
              type: "function";
              function: { name: string; arguments: string };
            }
          >();

          const processLine = (rawLine: string) => {
            const line = rawLine.trim();
            if (!line || !line.startsWith("data:")) return;
            const payload = line.slice(5).trim();
            if (payload === "[DONE]") return;

            let chunk: {
              model?: string;
              choices?: Array<{
                delta?: {
                  content?: string;
                  reasoning?: string;
                  reasoning_content?: string;
                  thinking?: string;
                  tool_calls?: Array<{
                    index?: number;
                    id?: string;
                    function?: { name?: string; arguments?: string };
                  }>;
                };
                message?: {
                  content?: string;
                  reasoning?: string;
                  reasoning_content?: string;
                  thinking?: string;
                  tool_calls?: Array<{
                    id?: string;
                    function?: { name?: string; arguments?: unknown };
                  }>;
                };
              }>;
            };
            try {
              chunk = JSON.parse(payload);
            } catch {
              return;
            }

            if (chunk.model) resolvedModel = chunk.model;
            const choice = chunk.choices?.[0];
            const reasonDelta =
              choice?.delta?.reasoning ??
              choice?.delta?.reasoning_content ??
              choice?.delta?.thinking ??
              choice?.message?.reasoning ??
              choice?.message?.reasoning_content ??
              choice?.message?.thinking;
            if (reasonDelta) {
              roundThinking += reasonDelta;
              fullThinking += reasonDelta;
              options.onThinking?.(reasonDelta);
            }

            if (choice?.delta?.tool_calls) {
              for (let i = 0; i < choice.delta.tool_calls.length; i++) {
                const tc = choice.delta.tool_calls[i];
                const idx = typeof tc.index === "number" ? tc.index : i;
                const existing = streamedCallsMap.get(idx) || {
                  id: tc.id || `call_${round}_${idx}`,
                  type: "function" as const,
                  function: { name: "", arguments: "" },
                };
                if (tc.id) existing.id = tc.id;
                if (tc.function?.name) {
                  existing.function.name += tc.function.name;
                }
                if (tc.function?.arguments) {
                  existing.function.arguments += tc.function.arguments;
                }
                streamedCallsMap.set(idx, existing);
              }
            }
            if (choice?.message?.tool_calls && streamedCallsMap.size === 0) {
              const normalized = normalizeNativeToolCalls(
                choice.message.tool_calls,
                round,
              );
              normalized.forEach((tc, idx) => streamedCallsMap.set(idx, tc));
            }

            const delta = choice?.delta?.content ?? choice?.message?.content;
            if (delta) {
              let remaining = delta;
              while (remaining.length > 0) {
                if (!insideThinkTag) {
                  const openIdx = remaining.indexOf("<think>");
                  if (openIdx === -1) {
                    roundContent += remaining;
                    options.onToken(remaining);
                    remaining = "";
                  } else {
                    const before = remaining.slice(0, openIdx);
                    if (before) {
                      roundContent += before;
                      options.onToken(before);
                    }
                    insideThinkTag = true;
                    remaining = remaining.slice(openIdx + 7);
                  }
                } else {
                  const closeIdx = remaining.indexOf("</think>");
                  if (closeIdx === -1) {
                    roundThinking += remaining;
                    fullThinking += remaining;
                    options.onThinking?.(remaining);
                    remaining = "";
                  } else {
                    const thinkPart = remaining.slice(0, closeIdx);
                    if (thinkPart) {
                      roundThinking += thinkPart;
                      fullThinking += thinkPart;
                      options.onThinking?.(thinkPart);
                    }
                    insideThinkTag = false;
                    remaining = remaining.slice(closeIdx + 8);
                  }
                }
              }
            }
          };

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() || "";
            for (const rawLine of lines) processLine(rawLine);

            if (!roundContent && streamedCallsMap.size === 0) {
              const abortReason = detectThinkingAbort(roundThinking);
              if (abortReason) {
                await reader.cancel().catch(() => {});
                throw new LocalLlmRelayError({
                  kind: "http",
                  message: abortReason,
                  isCorsOrNetwork: false,
                  isHttps: isHttpsPageContext(),
                  baseUrl: options.baseUrl,
                  hints: [],
                });
              }
            }
          }
          if (buffer.trim()) processLine(buffer);

          roundToolCalls = Array.from(streamedCallsMap.entries())
            .sort((a, b) => a[0] - b[0])
            .map(([, call]) => call)
            .filter((call) => Boolean(call.function.name));
        }
      } catch (err) {
        if (options.signal?.aborted) {
          throw new LocalLlmRelayError(
            classifyLocalFetchError(
              new DOMException("Aborted", "AbortError"),
              options.baseUrl,
            ),
          );
        }
        if (didTimeout()) {
          throw new LocalLlmRelayError(
            classifyLocalFetchError(
              new Error(`Local AI timed out after ${Math.round(timeoutMs / 1000)}s`),
              options.baseUrl,
            ),
          );
        }
        throw err instanceof LocalLlmRelayError
          ? err
          : new LocalLlmRelayError(
              classifyLocalFetchError(err, options.baseUrl),
            );
      } finally {
        cleanup();
      }
    }

    if (
      roundToolCalls.length === 0 &&
      offerTools &&
      roundContent.trim() &&
      options.tools?.length
    ) {
      const allowedNames = new Set(options.tools.map((t) => t.function.name));
      const inlineCalls = extractInlineToolCallsFromText(
        roundContent,
        round,
        allowedNames,
      );
      if (inlineCalls.length > 0) {
        roundToolCalls = inlineCalls;
        roundContent = "";
      }
    }

    if (roundToolCalls.length > 0 && offerTools) {
      currentMessages.push({
        role: "assistant",
        content: roundContent || null,
        tool_calls: roundToolCalls,
      });

      const toolRes = await fetch("/api/ai/tools", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: options.signal,
        body: JSON.stringify({
          termId: options.termId,
          subjectId: options.subjectId ?? null,
          openedNotes,
          calls: roundToolCalls.map((tc) => ({
            id: tc.id,
            name: tc.function.name,
            arguments: tc.function.arguments,
          })),
        }),
      });

      if (!toolRes.ok) {
        const errJson = await toolRes.json().catch(() => ({}));
        throw new Error(errJson.error || "Failed to execute course note tools");
      }

      const toolJson = (await toolRes.json()) as {
        results: Array<{
          toolCallId: string;
          name: string;
          resultJson: string;
          summary: string;
        }>;
        openedNotes?: RelayOpenedNoteRef[];
      };

      if (Array.isArray(toolJson.openedNotes)) {
        openedNotes = toolJson.openedNotes;
      }

      for (const r of toolJson.results) {
        if (r.summary) {
          toolSummaries.push(r.summary);
          const line = `\n[Tool] ${r.summary}\n`;
          fullThinking += line;
          options.onThinking?.(line);
          options.onToolProgress?.(r.summary, openedNotes);
        }
        currentMessages.push({
          role: "tool",
          tool_call_id: r.toolCallId,
          name: r.name,
          content: r.resultJson,
        });
      }

      if (roundContent.trim()) {
        fullContent += roundContent;
        options.onToken("\n\n");
        fullContent += "\n\n";
      }
      continue;
    }

    if (!roundContent.trim() && round > 0 && round < maxToolRounds) {
      toolsAllowed = false;
      currentMessages = [
        ...currentMessages,
        {
          role: "user",
          content:
            "Provide your complete, clear answer for the student directly now using the retrieved notes (do not call any more tools).",
        },
      ];
      continue;
    }

    fullContent += roundContent;
    break;
  }

  const trimmed = fullContent.trim();
  if (!trimmed) {
    const errMsg = fullThinking.trim()
      ? "Local AI spent its entire response thinking without emitting final output. Try disabling Think mode or increasing timeout."
      : "Local AI provider stream ended with an empty response.";
    throw new LocalLlmRelayError({
      kind: "empty",
      message: errMsg,
      isCorsOrNetwork: false,
      isHttps: isHttpsPageContext(),
      baseUrl: options.baseUrl,
      hints: [],
    });
  }

  return {
    content: trimmed,
    thinking: fullThinking.trim(),
    model: resolvedModel,
    openedNotes,
    toolSummaries,
    durationMs: Date.now() - startedAt,
  };
}
