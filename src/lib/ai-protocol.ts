export type AiApiFormat =
  | "auto"
  | "openai"
  | "openai_responses"
  | "anthropic"
  | "gemini"
  | "ollama";

export type ResolvedAiApiFormat = Exclude<AiApiFormat, "auto">;

export interface AiApiFormatOption {
  id: AiApiFormat;
  label: string;
  shortLabel: string;
  description: string;
  urlPlaceholder: string;
  modelPlaceholder: string;
  endpointSuffix: string;
}

export const AI_API_FORMATS: AiApiFormatOption[] = [
  {
    id: "auto",
    label: "Auto-detect",
    shortLabel: "Auto",
    description: "Detects protocol from URL; defaults to OpenAI Chat Completions.",
    urlPlaceholder: "http://127.0.0.1:8080/v1 or https://api.openai.com/v1",
    modelPlaceholder: "e.g. gpt-4o, qwen, claude-sonnet-4-20250514",
    endpointSuffix: "",
  },
  {
    id: "openai",
    label: "OpenAI Chat Completions",
    shortLabel: "OpenAI Chat",
    description:
      "Works with OpenAI, Strata, llama.cpp, vLLM, SGLang, LM Studio, Groq, OpenRouter, DeepSeek, Mistral, etc.",
    urlPlaceholder: "http://127.0.0.1:8080/v1",
    modelPlaceholder: "e.g. gpt-4o or your loaded model ID",
    endpointSuffix: "/chat/completions",
  },
  {
    id: "openai_responses",
    label: "OpenAI Responses API",
    shortLabel: "OpenAI Responses",
    description: "Uses POST /responses (OpenAI Responses-compatible endpoints).",
    urlPlaceholder: "https://api.openai.com/v1",
    modelPlaceholder: "e.g. gpt-4.1 or gpt-5",
    endpointSuffix: "/responses",
  },
  {
    id: "anthropic",
    label: "Anthropic Messages API",
    shortLabel: "Anthropic",
    description:
      "Uses POST /v1/messages (Claude API and Anthropic-compatible servers like Strata).",
    urlPlaceholder: "https://api.anthropic.com",
    modelPlaceholder: "e.g. claude-sonnet-4-20250514",
    endpointSuffix: "/v1/messages",
  },
  {
    id: "gemini",
    label: "Google Gemini Native",
    shortLabel: "Gemini Native",
    description:
      "Uses /v1beta/models/{model}:generateContent (native Gemini REST API).",
    urlPlaceholder: "https://generativelanguage.googleapis.com/v1beta",
    modelPlaceholder: "e.g. gemini-2.5-flash",
    endpointSuffix: "/models/{model}:generateContent",
  },
  {
    id: "ollama",
    label: "Ollama Native",
    shortLabel: "Ollama",
    description: "Uses Ollama /api/chat, /api/tags, and /api/show endpoints.",
    urlPlaceholder: "http://localhost:11434",
    modelPlaceholder: "e.g. qwen3.5:9b",
    endpointSuffix: "/api/chat",
  },
];

export function normalizeAiApiFormat(raw?: string | null): AiApiFormat {
  const clean = (raw || "").trim().toLowerCase();
  if (
    clean === "openai" ||
    clean === "openai_responses" ||
    clean === "anthropic" ||
    clean === "gemini" ||
    clean === "ollama"
  ) {
    return clean;
  }
  return "auto";
}

export function getAiApiFormatOption(format: AiApiFormat): AiApiFormatOption {
  return (
    AI_API_FORMATS.find((item) => item.id === format) || AI_API_FORMATS[0]
  );
}

/**
 * Strips trailing slashes and accidental full endpoint suffixes pasted by users
 * (e.g. ".../v1/chat/completions" -> ".../v1") so URL builders never double paths.
 */
export function sanitizeAiBaseUrl(rawUrl: string): string {
  let clean = (rawUrl || "").trim().replace(/\/+$/, "");
  if (!clean) return "";

  const suffixPatterns = [
    /\/chat\/completions$/i,
    /\/responses$/i,
    /\/completions$/i,
    /\/embeddings$/i,
    /\/models\/[^/]+:(?:streamGenerateContent|generateContent)$/i,
    /\/models$/i,
    /\/messages$/i,
    /\/api\/chat$/i,
    /\/api\/tags$/i,
    /\/api\/generate$/i,
  ];
  for (const re of suffixPatterns) {
    if (re.test(clean)) {
      clean = clean.replace(re, "").replace(/\/+$/, "");
      break;
    }
  }
  return clean;
}

export function resolveEffectiveApiFormat(
  baseUrl: string,
  configuredFormat?: string | null,
): ResolvedAiApiFormat {
  const explicit = normalizeAiApiFormat(configuredFormat);
  if (explicit !== "auto") return explicit;

  const raw = (baseUrl || "").trim().toLowerCase();
  if (!raw) return "openai";

  if (
    raw.includes("anthropic.com") ||
    /\/messages\/?$/.test(raw)
  ) {
    return "anthropic";
  }

  if (/\/responses\/?$/.test(raw)) {
    return "openai_responses";
  }

  if (
    raw.includes("generativelanguage.googleapis.com") &&
    !raw.includes("/openai")
  ) {
    return "gemini";
  }

  try {
    const parsed = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `http://${raw}`);
    if (
      parsed.port === "11434" ||
      parsed.hostname.includes("ollama") ||
      /\/api\/(chat|tags|generate)\/?$/.test(parsed.pathname)
    ) {
      return "ollama";
    }
  } catch {
    if (/11434|ollama/.test(raw)) return "ollama";
  }

  return "openai";
}

function getPathnameSafe(baseUrl: string): string {
  try {
    const parsed = new URL(
      /^[a-z]+:\/\//i.test(baseUrl) ? baseUrl : `http://${baseUrl}`,
    );
    return parsed.pathname.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

export function getOllamaRootUrlFromBase(baseUrl: string): string {
  return sanitizeAiBaseUrl(baseUrl)
    .replace(/\/v1\/?$/i, "")
    .replace(/\/api\/?$/i, "");
}

export function getAnthropicBaseUrl(baseUrl: string): string {
  return sanitizeAiBaseUrl(baseUrl).replace(/\/v1\/?$/i, "");
}

export function getGeminiBaseUrl(baseUrl: string): string {
  const clean = sanitizeAiBaseUrl(baseUrl).replace(/\/openai\/?$/i, "");
  const pathname = getPathnameSafe(clean);
  if (!pathname || pathname === "/") {
    return `${clean}/v1beta`;
  }
  return clean;
}

export function getOpenAiVersionedBaseUrl(baseUrl: string): string {
  const clean = sanitizeAiBaseUrl(baseUrl);
  if (!clean) return "";
  const pathname = getPathnameSafe(clean);
  if (!pathname || pathname === "/") {
    return `${clean}/v1`;
  }
  return clean;
}

export function buildChatEndpointUrl(
  baseUrl: string,
  format: ResolvedAiApiFormat,
  model: string,
  stream = false,
): string {
  const clean = sanitizeAiBaseUrl(baseUrl);
  if (!clean) return "";

  switch (format) {
    case "ollama":
      return `${getOllamaRootUrlFromBase(clean)}/api/chat`;
    case "anthropic":
      return `${getAnthropicBaseUrl(clean)}/v1/messages`;
    case "gemini": {
      const geminiBase = getGeminiBaseUrl(clean);
      const encodedModel = encodeURIComponent(
        (model || "").replace(/^models\//i, ""),
      );
      return stream
        ? `${geminiBase}/models/${encodedModel}:streamGenerateContent?alt=sse`
        : `${geminiBase}/models/${encodedModel}:generateContent`;
    }
    case "openai_responses":
      return `${getOpenAiVersionedBaseUrl(clean)}/responses`;
    case "openai":
    default:
      return `${getOpenAiVersionedBaseUrl(clean)}/chat/completions`;
  }
}

export function buildFallbackOpenAiEndpointUrl(
  baseUrl: string,
  format: ResolvedAiApiFormat,
): string | null {
  if (format !== "openai" && format !== "openai_responses") return null;
  const clean = sanitizeAiBaseUrl(baseUrl);
  const pathname = getPathnameSafe(clean);
  if (!pathname || pathname === "/") {
    return `${clean}/${format === "openai_responses" ? "responses" : "chat/completions"}`;
  }
  return null;
}

export function buildModelsEndpointUrls(
  baseUrl: string,
  format: ResolvedAiApiFormat,
): string[] {
  const clean = sanitizeAiBaseUrl(baseUrl);
  if (!clean) return [];

  switch (format) {
    case "ollama":
      return [`${getOllamaRootUrlFromBase(clean)}/api/tags`];
    case "anthropic":
      return [`${getAnthropicBaseUrl(clean)}/v1/models`];
    case "gemini":
      return [`${getGeminiBaseUrl(clean)}/models`];
    case "openai_responses":
    case "openai":
    default: {
      const primary = `${getOpenAiVersionedBaseUrl(clean)}/models`;
      const pathname = getPathnameSafe(clean);
      if (!pathname || pathname === "/") {
        return [primary, `${clean}/models`];
      }
      return [primary];
    }
  }
}

export function buildEmbeddingsEndpointUrls(
  baseUrl: string,
  format: ResolvedAiApiFormat,
): string[] {
  const clean = sanitizeAiBaseUrl(baseUrl);
  if (!clean) return [];
  if (format === "anthropic") return [];
  if (format === "ollama") {
    const root = getOllamaRootUrlFromBase(clean);
    return [`${root}/api/embed`, `${root}/api/embeddings`, `${root}/v1/embeddings`];
  }
  if (format === "gemini") {
    return [];
  }
  const primary = `${getOpenAiVersionedBaseUrl(clean)}/embeddings`;
  const pathname = getPathnameSafe(clean);
  if (!pathname || pathname === "/") {
    return [primary, `${clean}/embeddings`];
  }
  return [primary];
}

export function buildAiAuthHeaders(
  format: ResolvedAiApiFormat,
  apiKey?: string | null,
  options?: { isBrowser?: boolean },
): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const key = (apiKey || "").trim();

  if (format === "anthropic") {
    headers["anthropic-version"] = "2023-06-01";
    if (options?.isBrowser) {
      headers["anthropic-dangerous-direct-browser-access"] = "true";
    }
    if (key) {
      headers["x-api-key"] = key;
    }
    return headers;
  }

  if (format === "gemini") {
    if (key) {
      headers["x-goog-api-key"] = key;
    }
    return headers;
  }

  if (key) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

export function buildAiModelsHeaders(
  format: ResolvedAiApiFormat,
  apiKey?: string | null,
  options?: { isBrowser?: boolean },
): Record<string, string> {
  const headers: Record<string, string> = {};
  const key = (apiKey || "").trim();

  if (format === "anthropic") {
    headers["anthropic-version"] = "2023-06-01";
    if (options?.isBrowser) {
      headers["anthropic-dangerous-direct-browser-access"] = "true";
    }
    if (key) {
      headers["x-api-key"] = key;
    }
    return headers;
  }

  if (format === "gemini") {
    if (key) {
      headers["x-goog-api-key"] = key;
    }
    return headers;
  }

  if (key) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

export function extractTextFromContent(
  content:
    | string
    | null
    | Array<
        | { type: "text"; text: string }
        | { type: "image_url"; image_url: { url: string } }
      >,
): string {
  if (!content) return "";
  if (typeof content === "string") return content;
  return content
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join("\n");
}

function parseDataUrl(url: string): { mimeType: string; data: string } | null {
  const match = url.match(/^data:([^;]+);base64,(.+)$/i);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

function safeParseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed = raw.trim() ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export interface UniversalToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export interface UniversalToolDef {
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

export interface UniversalChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content:
    | string
    | null
    | Array<
        | { type: "text"; text: string }
        | { type: "image_url"; image_url: { url: string } }
      >;
  tool_calls?: UniversalToolCall[];
  tool_call_id?: string;
  name?: string;
}

/**
 * Builds the request body for Anthropic Messages API (/v1/messages).
 */
export function buildAnthropicRequestBody(options: {
  model: string;
  messages: UniversalChatMessage[];
  temperature?: number;
  maxTokens?: number;
  stream: boolean;
  tools?: UniversalToolDef[];
  jsonMode?: boolean;
  think?: boolean;
}): Record<string, unknown> {
  const systemParts: string[] = [];
  const anthropicMessages: Array<{ role: "user" | "assistant"; content: unknown }> = [];

  for (const m of options.messages) {
    if (m.role === "system") {
      const txt = extractTextFromContent(m.content).trim();
      if (txt) systemParts.push(txt);
      continue;
    }

    if (m.role === "tool") {
      const toolResultBlock = {
        type: "tool_result",
        tool_use_id: m.tool_call_id || `tool_${Date.now()}`,
        content: extractTextFromContent(m.content),
      };
      const prev = anthropicMessages[anthropicMessages.length - 1];
      if (prev && prev.role === "user" && Array.isArray(prev.content)) {
        prev.content.push(toolResultBlock);
      } else {
        anthropicMessages.push({ role: "user", content: [toolResultBlock] });
      }
      continue;
    }

    if (m.role === "assistant") {
      const blocks: Array<Record<string, unknown>> = [];
      const txt = extractTextFromContent(m.content);
      if (txt) blocks.push({ type: "text", text: txt });
      if (m.tool_calls?.length) {
        for (const tc of m.tool_calls) {
          blocks.push({
            type: "tool_use",
            id: tc.id,
            name: tc.function.name,
            input: safeParseJsonObject(tc.function.arguments),
          });
        }
      }
      if (blocks.length > 0) {
        anthropicMessages.push({ role: "assistant", content: blocks });
      }
      continue;
    }

    // user message
    const blocks: Array<Record<string, unknown>> = [];
    if (typeof m.content === "string") {
      if (m.content) blocks.push({ type: "text", text: m.content });
    } else if (Array.isArray(m.content)) {
      for (const part of m.content) {
        if (part.type === "text" && part.text) {
          blocks.push({ type: "text", text: part.text });
        } else if (part.type === "image_url") {
          const parsed = parseDataUrl(part.image_url.url);
          if (parsed) {
            blocks.push({
              type: "image",
              source: {
                type: "base64",
                media_type: parsed.mimeType,
                data: parsed.data,
              },
            });
          } else {
            blocks.push({
              type: "image",
              source: { type: "url", url: part.image_url.url },
            });
          }
        }
      }
    }
    if (blocks.length > 0) {
      const prev = anthropicMessages[anthropicMessages.length - 1];
      if (prev && prev.role === "user" && Array.isArray(prev.content)) {
        prev.content.push(...blocks);
      } else {
        anthropicMessages.push({ role: "user", content: blocks });
      }
    }
  }

  if (options.jsonMode) {
    systemParts.push("Respond ONLY with valid JSON matching the requested schema. No markdown fences.");
  }

  const maxTokens = Math.max(256, options.maxTokens || 4096);
  const body: Record<string, unknown> = {
    model: options.model,
    max_tokens: maxTokens,
    stream: options.stream,
    messages: anthropicMessages.length > 0
      ? anthropicMessages
      : [{ role: "user", content: [{ type: "text", text: "Hello" }] }],
  };

  if (systemParts.length > 0) {
    body.system = systemParts.join("\n\n");
  }
  if (options.temperature !== undefined && options.think !== true) {
    body.temperature = options.temperature;
  }
  if (options.tools?.length) {
    body.tools = options.tools.map((t) => ({
      name: t.function.name,
      description: t.function.description,
      input_schema: t.function.parameters,
    }));
  }
  return body;
}

/**
 * Builds the request body for Google Gemini Native REST API (:generateContent / :streamGenerateContent).
 */
export function buildGeminiRequestBody(options: {
  messages: UniversalChatMessage[];
  temperature?: number;
  maxTokens?: number;
  tools?: UniversalToolDef[];
  jsonMode?: boolean;
}): Record<string, unknown> {
  const systemParts: string[] = [];
  const contents: Array<{ role: "user" | "model"; parts: Array<Record<string, unknown>> }> = [];

  for (const m of options.messages) {
    if (m.role === "system") {
      const txt = extractTextFromContent(m.content).trim();
      if (txt) systemParts.push(txt);
      continue;
    }

    if (m.role === "tool") {
      const fnRespPart = {
        functionResponse: {
          name: m.name || "tool",
          response: { result: extractTextFromContent(m.content) },
        },
      };
      const prev = contents[contents.length - 1];
      if (prev && prev.role === "user") {
        prev.parts.push(fnRespPart);
      } else {
        contents.push({ role: "user", parts: [fnRespPart] });
      }
      continue;
    }

    const role: "user" | "model" = m.role === "assistant" ? "model" : "user";
    const parts: Array<Record<string, unknown>> = [];

    if (typeof m.content === "string") {
      if (m.content) parts.push({ text: m.content });
    } else if (Array.isArray(m.content)) {
      for (const p of m.content) {
        if (p.type === "text" && p.text) {
          parts.push({ text: p.text });
        } else if (p.type === "image_url") {
          const parsed = parseDataUrl(p.image_url.url);
          if (parsed) {
            parts.push({
              inlineData: { mimeType: parsed.mimeType, data: parsed.data },
            });
          }
        }
      }
    }

    if (m.role === "assistant" && m.tool_calls?.length) {
      for (const tc of m.tool_calls) {
        parts.push({
          functionCall: {
            name: tc.function.name,
            args: safeParseJsonObject(tc.function.arguments),
          },
        });
      }
    }

    if (parts.length > 0) {
      const prev = contents[contents.length - 1];
      if (prev && prev.role === role) {
        prev.parts.push(...parts);
      } else {
        contents.push({ role, parts });
      }
    }
  }

  const generationConfig: Record<string, unknown> = {};
  if (options.temperature !== undefined) {
    generationConfig.temperature = options.temperature;
  }
  if (options.maxTokens) {
    generationConfig.maxOutputTokens = options.maxTokens;
  }
  if (options.jsonMode) {
    generationConfig.responseMimeType = "application/json";
  }

  const body: Record<string, unknown> = {
    contents:
      contents.length > 0 ? contents : [{ role: "user", parts: [{ text: "Hello" }] }],
    ...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {}),
  };

  if (systemParts.length > 0) {
    body.systemInstruction = { parts: [{ text: systemParts.join("\n\n") }] };
  }
  if (options.tools?.length) {
    body.tools = [
      {
        functionDeclarations: options.tools.map((t) => ({
          name: t.function.name,
          description: t.function.description,
          parameters: t.function.parameters,
        })),
      },
    ];
  }
  return body;
}

/**
 * Builds the request body for OpenAI Responses API (/v1/responses).
 */
export function buildOpenAiResponsesRequestBody(options: {
  model: string;
  messages: UniversalChatMessage[];
  temperature?: number;
  maxTokens?: number;
  stream: boolean;
  tools?: UniversalToolDef[];
  jsonMode?: boolean;
  think?: boolean;
}): Record<string, unknown> {
  const systemParts: string[] = [];
  const input: Array<Record<string, unknown>> = [];

  for (const m of options.messages) {
    if (m.role === "system") {
      const txt = extractTextFromContent(m.content).trim();
      if (txt) systemParts.push(txt);
      continue;
    }

    if (m.role === "tool") {
      input.push({
        type: "function_call_output",
        call_id: m.tool_call_id || `call_${Date.now()}`,
        output: extractTextFromContent(m.content),
      });
      continue;
    }

    if (m.role === "assistant") {
      const txt = extractTextFromContent(m.content);
      if (txt) {
        input.push({
          role: "assistant",
          content: [{ type: "output_text", text: txt }],
        });
      }
      if (m.tool_calls?.length) {
        for (const tc of m.tool_calls) {
          input.push({
            type: "function_call",
            call_id: tc.id,
            name: tc.function.name,
            arguments: tc.function.arguments || "{}",
          });
        }
      }
      continue;
    }

    const parts: Array<Record<string, unknown>> = [];
    if (typeof m.content === "string") {
      if (m.content) parts.push({ type: "input_text", text: m.content });
    } else if (Array.isArray(m.content)) {
      for (const p of m.content) {
        if (p.type === "text" && p.text) {
          parts.push({ type: "input_text", text: p.text });
        } else if (p.type === "image_url") {
          parts.push({ type: "input_image", image_url: p.image_url.url });
        }
      }
    }
    if (parts.length > 0) {
      input.push({ role: "user", content: parts });
    }
  }

  const body: Record<string, unknown> = {
    model: options.model,
    stream: options.stream,
    input: input.length > 0 ? input : [{ role: "user", content: "Hello" }],
  };
  if (systemParts.length > 0) {
    body.instructions = systemParts.join("\n\n");
  }
  if (options.temperature !== undefined) {
    body.temperature = options.temperature;
  }
  if (options.maxTokens) {
    body.max_output_tokens = options.maxTokens;
  }
  if (options.think === false) {
    body.reasoning = { effort: "minimal" };
  }
  if (options.jsonMode) {
    body.text = { format: { type: "json_object" } };
  }
  if (options.tools?.length) {
    body.tools = options.tools.map((t) => ({
      type: "function",
      name: t.function.name,
      description: t.function.description,
      parameters: t.function.parameters,
    }));
  }
  return body;
}

export function parseAnthropicNonStreamResponse(
  json: Record<string, unknown>,
  fallbackModel: string,
  round: number,
): { content: string; thinking: string; model: string; toolCalls: UniversalToolCall[] } {
  const blocks = Array.isArray(json.content) ? json.content : [];
  const textParts: string[] = [];
  const thinkParts: string[] = [];
  const toolCalls: UniversalToolCall[] = [];

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Record<string, unknown> | null;
    if (!b || typeof b !== "object") continue;
    if (b.type === "text" && typeof b.text === "string") {
      textParts.push(b.text);
    } else if (b.type === "thinking" && typeof b.thinking === "string") {
      thinkParts.push(b.thinking);
    } else if (b.type === "tool_use" && typeof b.name === "string") {
      toolCalls.push({
        id: typeof b.id === "string" ? b.id : `call_${round}_${i}`,
        type: "function",
        function: {
          name: b.name,
          arguments: JSON.stringify(b.input && typeof b.input === "object" ? b.input : {}),
        },
      });
    }
  }

  return {
    content: textParts.join("").trim(),
    thinking: thinkParts.join("\n\n").trim(),
    model: typeof json.model === "string" ? json.model : fallbackModel,
    toolCalls,
  };
}

export function parseGeminiNonStreamResponse(
  json: Record<string, unknown>,
  fallbackModel: string,
  round: number,
): { content: string; thinking: string; model: string; toolCalls: UniversalToolCall[] } {
  const candidates = Array.isArray(json.candidates) ? json.candidates : [];
  const first = candidates[0] as { content?: { parts?: Array<Record<string, unknown>> } } | undefined;
  const parts = Array.isArray(first?.content?.parts) ? first.content.parts : [];
  const textParts: string[] = [];
  const thinkParts: string[] = [];
  const toolCalls: UniversalToolCall[] = [];

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p || typeof p !== "object") continue;
    if (p.thought === true && typeof p.text === "string") {
      thinkParts.push(p.text);
    } else if (typeof p.text === "string") {
      textParts.push(p.text);
    } else if (p.functionCall && typeof p.functionCall === "object") {
      const fc = p.functionCall as { name?: string; args?: unknown };
      if (fc.name) {
        toolCalls.push({
          id: `gemini_call_${round}_${i}`,
          type: "function",
          function: {
            name: fc.name,
            arguments: JSON.stringify(fc.args && typeof fc.args === "object" ? fc.args : {}),
          },
        });
      }
    }
  }

  return {
    content: textParts.join("").trim(),
    thinking: thinkParts.join("\n\n").trim(),
    model: typeof json.modelVersion === "string" ? json.modelVersion : fallbackModel,
    toolCalls,
  };
}

export function parseOpenAiResponsesNonStreamResponse(
  json: Record<string, unknown>,
  fallbackModel: string,
  round: number,
): { content: string; thinking: string; model: string; toolCalls: UniversalToolCall[] } {
  const textParts: string[] = [];
  const thinkParts: string[] = [];
  const toolCalls: UniversalToolCall[] = [];

  if (typeof json.output_text === "string" && json.output_text.trim()) {
    textParts.push(json.output_text);
  }

  const outputItems = Array.isArray(json.output) ? json.output : [];
  for (let i = 0; i < outputItems.length; i++) {
    const item = outputItems[i] as Record<string, unknown> | null;
    if (!item || typeof item !== "object") continue;
    if (item.type === "function_call" && typeof item.name === "string") {
      toolCalls.push({
        id:
          typeof item.call_id === "string"
            ? item.call_id
            : typeof item.id === "string"
              ? item.id
              : `call_${round}_${i}`,
        type: "function",
        function: {
          name: item.name,
          arguments:
            typeof item.arguments === "string"
              ? item.arguments
              : JSON.stringify(item.arguments || {}),
        },
      });
    } else if (item.type === "reasoning" && Array.isArray(item.summary)) {
      for (const s of item.summary) {
        if (s && typeof s === "object" && typeof (s as { text?: unknown }).text === "string") {
          thinkParts.push((s as { text: string }).text);
        }
      }
    } else if (item.type === "message" && Array.isArray(item.content) && textParts.length === 0) {
      for (const c of item.content) {
        if (c && typeof c === "object" && typeof (c as { text?: unknown }).text === "string") {
          textParts.push((c as { text: string }).text);
        }
      }
    }
  }

  return {
    content: textParts.join("").trim(),
    thinking: thinkParts.join("\n\n").trim(),
    model: typeof json.model === "string" ? json.model : fallbackModel,
    toolCalls,
  };
}

export function extractModelsFromApiResponse(
  data: unknown,
  format: ResolvedAiApiFormat,
): { models: string[]; contextLengths: Record<string, number> } {
  const models: string[] = [];
  const contextLengths: Record<string, number> = {};
  if (!data || typeof data !== "object") return { models, contextLengths };
  const rec = data as Record<string, unknown>;

  if (format === "ollama") {
    const list = Array.isArray(rec.models) ? rec.models : [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const m = item as Record<string, unknown>;
      const id =
        typeof m.name === "string"
          ? m.name
          : typeof m.model === "string"
            ? m.model
            : typeof m.id === "string"
              ? m.id
              : "";
      if (id) models.push(id);
    }
    return { models, contextLengths };
  }

  if (format === "gemini") {
    const list = Array.isArray(rec.models) ? rec.models : [];
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const m = item as Record<string, unknown>;
      const rawName = typeof m.name === "string" ? m.name : "";
      const id = rawName.replace(/^models\//i, "");
      if (!id) continue;
      models.push(id);
      if (typeof m.inputTokenLimit === "number" && m.inputTokenLimit >= 2048) {
        contextLengths[id] = m.inputTokenLimit;
      }
    }
    return { models, contextLengths };
  }

  // OpenAI / OpenAI Responses / Anthropic all return { data: [{ id, ... }] }
  const dataArr = Array.isArray(rec.data) ? rec.data : [];
  for (const item of dataArr) {
    if (!item || typeof item !== "object") continue;
    const m = item as {
      id?: string;
      context_length?: number;
      max_model_len?: number;
      meta?: { n_ctx_train?: number };
    };
    if (!m.id) continue;
    models.push(m.id);
    const ctx = m.context_length || m.max_model_len || m.meta?.n_ctx_train;
    if (typeof ctx === "number" && ctx >= 2048) {
      contextLengths[m.id] = ctx;
    }
  }

  // Fallback if an endpoint returns { models: [...] }
  if (models.length === 0 && Array.isArray(rec.models)) {
    for (const item of rec.models) {
      if (!item || typeof item !== "object") continue;
      const m = item as { id?: string; name?: string; context_length?: number };
      const id = m.id || m.name || "";
      if (!id) continue;
      models.push(id);
      if (typeof m.context_length === "number" && m.context_length >= 2048) {
        contextLengths[id] = m.context_length;
      }
    }
  }

  return { models, contextLengths };
}
