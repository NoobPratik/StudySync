import "server-only";
import path from "path";
import fs from "fs/promises";
import http from "http";
import https from "https";
import { prisma } from "./prisma";
import { expandCalendarEvents } from "./calendar-recurrence";
import { resolveTimeZone } from "./timezone";
import { extractTextFromBuffer } from "./document-parser";
import { AI_PROMPTS } from "./ai-prompts";
import { ensureActiveTerm } from "./terms";
import {
  getProviderKeyFromBaseUrl,
  isCloudProviderUrl,
  parseProviderApiKeys,
  parseSavedPresets,
  type AiPreset,
} from "./ai-presets";
import {
  buildAiAuthHeaders,
  buildAnthropicRequestBody,
  buildChatEndpointUrl,
  buildFallbackOpenAiEndpointUrl,
  buildGeminiRequestBody,
  buildOpenAiResponsesRequestBody,
  normalizeAiApiFormat,
  parseAnthropicNonStreamResponse,
  parseGeminiNonStreamResponse,
  parseOpenAiResponsesNonStreamResponse,
  resolveEffectiveApiFormat,
  sanitizeAiBaseUrl,
  type AiApiFormat,
} from "./ai-protocol";
import { cleanExtractedDocumentText } from "./text-sanitize";
import {
  computeDynamicAiBudgets,
  containsRawToolCallMarkup,
  extractInlineToolCallsFromText,
  scaleTokensForProfile,
  stripRawToolCallMarkup,
  type DynamicAiBudgets,
} from "./model-capabilities";
import { logError, logWarn } from "./logger";
import type { AiToolCall, AiToolDefinition } from "./note-tools";

const UPLOAD_ROOT = path.resolve(
  process.cwd(),
  process.env.UPLOAD_DIR || "./uploads",
);

export type AiMessageContent =
  | string
  | Array<
    | { type: "text"; text: string }
    | { type: "image_url"; image_url: { url: string } }
  >;

export interface ChatMessageInput {
  role: "system" | "user" | "assistant" | "tool";
  content: AiMessageContent | null;
  tool_calls?: AiToolCall[];
  tool_call_id?: string;
  name?: string;
}

/**
 * Low-level HTTP/HTTPS JSON POST helper using Node's native http/https modules
 * so long-running local LLM requests bypass Node's hardcoded 300s undici headersTimeout.
 */
export function postAiHttpStream(options: {
  url: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<{
  statusCode: number;
  statusMessage: string;
  headers: http.IncomingHttpHeaders;
  stream: http.IncomingMessage;
}> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new Error("Request stopped by user"));
      return;
    }

    const parsed = new URL(options.url);
    const isHttps = parsed.protocol === "https:";
    const transport = isHttps ? https : http;

    let settled = false;
    const req = transport.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: "POST",
        headers: {
          ...options.headers,
          "Content-Length": Buffer.byteLength(options.body),
        },
      },
      (res) => {
        if (settled) return;
        settled = true;
        resolve({
          statusCode: res.statusCode || 500,
          statusMessage: res.statusMessage || "",
          headers: res.headers,
          stream: res,
        });
      },
    );

    const onAbort = () => {
      const abortErr = new Error("Request stopped by user");
      if (!settled) {
        settled = true;
        req.destroy(abortErr);
        reject(abortErr);
      } else {
        req.destroy(abortErr);
      }
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });

    req.setTimeout(options.timeoutMs, () => {
      if (settled) return;
      settled = true;
      options.signal?.removeEventListener("abort", onAbort);
      req.destroy(
        new Error(
          `AI provider timed out after ${Math.round(options.timeoutMs / 1000)}s`,
        ),
      );
    });

    req.on("error", (err) => {
      options.signal?.removeEventListener("abort", onAbort);
      if (settled) return;
      settled = true;
      reject(err);
    });

    req.on("close", () => {
      options.signal?.removeEventListener("abort", onAbort);
    });

    req.write(options.body);
    req.end();
  });
}

export async function readIncomingText(
  stream: http.IncomingMessage,
): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

export interface AiConfigData {
  aiEnabled: boolean;
  apiFormat: AiApiFormat;
  baseUrl: string;
  apiKey: string | null;
  providerApiKeys: Record<string, string>;
  savedPresets: AiPreset[];
  activePresetId: string | null;
  model: string;
  fastModel: string | null;
  contextWindow: number;
  timeoutSeconds: number;
  customInstructions: string | null;
  temperature: number;
  debugMode: boolean;
}

export type { DynamicAiBudgets };

/**
 * Scales all context, chunking, and generation token budgets dynamically
 * based on the user's configured model contextWindow and detected model tier.
 */
export function computeAiBudgets(
  contextWindow = 32768,
  modelName = "",
): DynamicAiBudgets {
  return computeDynamicAiBudgets(contextWindow, modelName);
}

function summarizeMessageForCompaction(
  role: "user" | "assistant",
  content: string,
  maxLineChars = 280,
): string {
  const cleaned = content.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  if (role === "user") {
    return `- Student: ${cleaned.slice(0, maxLineChars)}${cleaned.length > maxLineChars ? "..." : ""}`;
  }
  const headings = Array.from(content.matchAll(/^#{1,4}\s+(.+)$/gm))
    .map((m) => m[1].trim())
    .slice(0, 4);
  const questionMatches = Array.from(content.matchAll(/(?:^|\n)\s*(?:Q\d+|\d+[.)])\s+([^\n]{8,140})/g))
    .map((m) => m[1].trim())
    .slice(0, 4);
  const parts: string[] = [];
  if (headings.length > 0) parts.push(`Sections: ${headings.join("; ")}`);
  if (questionMatches.length > 0) parts.push(`Questions: ${questionMatches.join(" | ")}`);
  const snippet = cleaned.slice(0, maxLineChars);
  parts.push(snippet + (cleaned.length > maxLineChars ? "..." : ""));
  return `- Tutor: ${parts.join(" — ")}`;
}

/**
 * Compacts chat history within the context budget while preserving the most
 * recent conversation turns verbatim so follow-ups ("give me the answers",
 * "explain Q2", quiz grading) always retain full immediate context.
 */
export function compactChatHistory(
  history: Array<{ role: "user" | "assistant"; content: string }>,
  options: { maxChars: number; maxMessages?: number; minRecentVerbatim?: number },
): Array<{ role: "user" | "assistant"; content: string }> {
  const clean = history
    .map((m) => ({ role: m.role, content: (m.content || "").trim() }))
    .filter((m) => Boolean(m.content));

  if (clean.length === 0) return [];

  const maxChars = Math.max(2000, options.maxChars);
  const maxMessages = Math.max(6, options.maxMessages ?? 48);
  const totalChars = clean.reduce((sum, m) => sum + m.content.length, 0);

  if (clean.length <= maxMessages && totalChars <= maxChars) {
    return clean;
  }

  const minRecent = Math.min(clean.length, options.minRecentVerbatim ?? 6);
  const recentBudget = Math.floor(maxChars * 0.78);
  const recent: Array<{ role: "user" | "assistant"; content: string }> = [];
  let recentChars = 0;

  for (let i = clean.length - 1; i >= 0; i--) {
    const msg = clean[i];
    const mustKeep = recent.length < minRecent;
    if (
      !mustKeep &&
      (recent.length >= maxMessages - 2 || recentChars + msg.content.length > recentBudget)
    ) {
      break;
    }
    const clampedContent =
      msg.content.length > Math.floor(maxChars * 0.45)
        ? `${msg.content.slice(0, Math.floor(maxChars * 0.45))}\n...[trimmed earlier long message]`
        : msg.content;
    recent.unshift({ role: msg.role, content: clampedContent });
    recentChars += clampedContent.length;
  }

  const olderCount = clean.length - recent.length;
  if (olderCount <= 0) return recent;

  const summaryBudget = Math.max(800, maxChars - recentChars - 200);
  const older = clean.slice(0, olderCount);
  const summaryLines: string[] = [];
  let usedSummary = 0;

  for (const m of older) {
    const line = summarizeMessageForCompaction(m.role, m.content);
    if (!line) continue;
    if (usedSummary + line.length + 1 > summaryBudget) break;
    summaryLines.push(line);
    usedSummary += line.length + 1;
  }

  if (summaryLines.length === 0) return recent;

  return [
    {
      role: "user",
      content: `[Earlier conversation summary (${olderCount} earlier message(s) in this chat)]\n${summaryLines.join("\n")}`,
    },
    {
      role: "assistant",
      content: "Understood. I have the summary of our earlier discussion and will continue seamlessly from the recent messages below.",
    },
    ...recent,
  ];
}

export async function getUserAiConfig(userId: string): Promise<AiConfigData> {
  const cfg = await prisma.aiConfig.findUnique({ where: { userId } });
  const baseUrl = sanitizeAiBaseUrl(cfg?.baseUrl || "");
  const apiFormat = normalizeAiApiFormat(
    (cfg as { apiFormat?: string | null } | null)?.apiFormat,
  );
  const providerApiKeys = parseProviderApiKeys(cfg?.providerApiKeys);
  const providerKey = getProviderKeyFromBaseUrl(baseUrl);
  // Seed vault from legacy single apiKey column if needed
  if (cfg?.apiKey && !providerApiKeys[providerKey]) {
    providerApiKeys[providerKey] = cfg.apiKey;
  }
  const resolvedApiKey = cfg?.apiKey || providerApiKeys[providerKey] || null;

  return {
    aiEnabled: cfg?.aiEnabled ?? true,
    apiFormat,
    baseUrl,
    apiKey: resolvedApiKey,
    providerApiKeys,
    savedPresets: parseSavedPresets(cfg?.savedPresets),
    activePresetId: cfg?.activePresetId || null,
    model: (cfg?.model || "").trim(),
    fastModel: cfg?.fastModel || null,
    contextWindow: cfg?.contextWindow ?? 32768,
    timeoutSeconds: cfg?.timeoutSeconds ?? 300,
    customInstructions: cfg?.customInstructions || null,
    temperature: cfg?.temperature ?? 0.4,
    debugMode: cfg?.debugMode ?? false,
  };
}

export function formatMessagesForLog(messages: ChatMessageInput[]): string {
  return messages
    .map((m) => {
      const contentText = !m.content
        ? ""
        : typeof m.content === "string"
          ? m.content
          : m.content
            .map((p) => (p.type === "text" ? p.text : "[image]"))
            .join("\n");
      const toolText =
        m.tool_calls && m.tool_calls.length > 0
          ? m.tool_calls
            .map((tc) => `[tool_call: ${tc.function.name}(${tc.function.arguments})]`)
            .join("\n")
          : "";
      const body = [contentText, toolText].filter(Boolean).join("\n");
      const header = m.name ? `${m.role.toUpperCase()}:${m.name}` : m.role.toUpperCase();
      return `=== ${header} ===\n${body}`;
    })
    .join("\n\n");
}

export async function recordAiLog(entry: {
  userId: string;
  feature: string;
  model: string;
  durationMs: number;
  status?: "SUCCESS" | "ERROR" | "STOPPED";
  inputPrompt: string;
  thinking?: string | null;
  rawOutput?: string | null;
  parsedOutput?: string | null;
  errorMessage?: string | null;
}): Promise<string | null> {
  try {
    const effectiveStatus = entry.status || "SUCCESS";
    if (effectiveStatus === "ERROR") {
      logError("ai_log", "request_failed", {
        userId: entry.userId,
        feature: entry.feature,
        model: entry.model,
        durationMs: Math.max(0, Math.round(entry.durationMs)),
        error: entry.errorMessage || "Unknown AI error",
      });
    } else if (entry.rawOutput && containsRawToolCallMarkup(entry.rawOutput)) {
      logWarn("ai_log", "raw_tool_call_in_output", {
        userId: entry.userId,
        feature: entry.feature,
        model: entry.model,
        durationMs: Math.max(0, Math.round(entry.durationMs)),
        snippet: entry.rawOutput.slice(0, 400),
      });
    }

    const created = await prisma.aiLog.create({
      data: {
        userId: entry.userId,
        feature: entry.feature,
        model: entry.model,
        durationMs: Math.max(0, Math.round(entry.durationMs)),
        status: effectiveStatus,
        inputPrompt: entry.inputPrompt.slice(0, 120000),
        thinking: entry.thinking ? entry.thinking.slice(0, 80000) : null,
        rawOutput: entry.rawOutput ? entry.rawOutput.slice(0, 80000) : null,
        parsedOutput: entry.parsedOutput
          ? entry.parsedOutput.slice(0, 40000)
          : null,
        errorMessage: entry.errorMessage
          ? entry.errorMessage.slice(0, 2000)
          : null,
      },
      select: { id: true },
    });

    // Keep latest 50 logs per user so SQLite stays lean
    const oldLogs = await prisma.aiLog.findMany({
      where: { userId: entry.userId },
      orderBy: { createdAt: "desc" },
      skip: 50,
      select: { id: true },
    });
    if (oldLogs.length > 0) {
      await prisma.aiLog.deleteMany({
        where: { id: { in: oldLogs.map((l) => l.id) } },
      });
    }
    return created.id;
  } catch (err) {
    logError("ai_log", "persist_failed", {
      userId: entry.userId,
      feature: entry.feature,
      model: entry.model,
      error: err,
    });
    return null;
  }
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

  // Some local engines prefill "<think>\n" inside the prompt template so output begins directly in thinking and closes with </think>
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

function toOllamaMessagesPayload(messages: ChatMessageInput[]) {
  return messages.map((m) => {
    const baseText = !m.content
      ? ""
      : typeof m.content === "string"
        ? m.content
        : m.content
          .filter((p): p is { type: "text"; text: string } => p.type === "text")
          .map((p) => p.text)
          .join("\n");

    const images =
      Array.isArray(m.content)
        ? m.content
          .filter((p): p is { type: "image_url"; image_url: { url: string } } => p.type === "image_url")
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
): AiToolCall[] {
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

export async function callAiChat(options: {
  userId: string;
  messages: ChatMessageInput[];
  tier?: "primary" | "fast";
  jsonMode?: boolean;
  think?: boolean;
  temperature?: number;
  topP?: number;
  presencePenalty?: number;
  repeatPenalty?: number;
  maxTokens?: number;
  logFeature?: string;
  skipLog?: boolean;
  signal?: AbortSignal;
  allowWhenDisabled?: boolean;
  tools?: AiToolDefinition[];
  onToolCall?: (
    name: string,
    argsJson: string,
  ) => Promise<{ resultJson: string; summary?: string }>;
  maxToolRounds?: number;
  onToolsUnsupported?: () => Promise<ChatMessageInput[] | null>;
}): Promise<{ content: string; thinking: string; model: string }> {
  const startedAt = Date.now();
  const cfg = await getUserAiConfig(options.userId);
  if (!cfg.aiEnabled && !options.allowWhenDisabled) {
    throw new Error(
      "AI features are turned off in Settings. Enable AI to run AI tools.",
    );
  }
  const selectedModel =
    options.tier === "fast" && cfg.fastModel?.trim()
      ? cfg.fastModel.trim()
      : cfg.model;

  if (!cfg.baseUrl || !selectedModel) {
    throw new Error(
      "AI endpoint URL or model is not configured. Open Settings -> AI Engine to set your API URL and model.",
    );
  }

  const effectiveFormat = resolveEffectiveApiFormat(cfg.baseUrl, cfg.apiFormat);
  const endpoint = buildChatEndpointUrl(cfg.baseUrl, effectiveFormat, selectedModel, false);
  const timeoutMs = Math.max(30, Math.min(900, cfg.timeoutSeconds)) * 1000;
  const isOllama = effectiveFormat === "ollama";
  const budgets = computeAiBudgets(cfg.contextWindow, selectedModel);
  const effectiveMaxTokens = scaleTokensForProfile(options.maxTokens, budgets);
  const promptText = formatMessagesForLog(options.messages);

  const saveLog = async (res: {
    status: "SUCCESS" | "ERROR";
    model: string;
    thinking?: string;
    rawOutput?: string;
    errorMessage?: string;
  }) => {
    if (options.skipLog) return;
    await recordAiLog({
      userId: options.userId,
      feature: options.logFeature || "ai_chat",
      model: res.model,
      durationMs: Date.now() - startedAt,
      status: res.status,
      inputPrompt: promptText,
      thinking: res.thinking || null,
      rawOutput: res.rawOutput || null,
      errorMessage: res.errorMessage || null,
    });
  };

  try {
    let currentMessages = [...options.messages];
    let toolsAllowed = Boolean(
      options.tools?.length && options.onToolCall && budgets.profile.supportsTools,
    );
    if (
      options.tools?.length &&
      !budgets.profile.supportsTools &&
      options.onToolsUnsupported
    ) {
      const fallbackMsgs = await options.onToolsUnsupported();
      if (fallbackMsgs) currentMessages = fallbackMsgs;
    }
    const maxRounds = toolsAllowed
      ? Math.min(options.maxToolRounds ?? 4, Math.max(1, budgets.maxToolRounds))
      : 0;
    let combinedThinking = "";
    let combinedContent = "";
    let resolvedModel = selectedModel;
    let didNudgeNoTools = false;
    let didRecoverLeakedToolCall = false;

    for (let round = 0; round <= maxRounds + (didRecoverLeakedToolCall ? 1 : 0); round++) {
      const offerTools = toolsAllowed && round < maxRounds;
      if (!offerTools && toolsAllowed && maxRounds > 0 && !didNudgeNoTools) {
        didNudgeNoTools = true;
        currentMessages = [
          ...currentMessages,
          {
            role: "user",
            content:
              "You have reached the tool call limit. Do not call any more tools or output <tool_call> tags. Provide your complete final answer for the student now using the information already retrieved.",
          },
        ];
      }
      let roundHandled = false;
      let roundToolCalls: AiToolCall[] = [];
      let roundContent = "";

      // Use Ollama native /api/chat when format is ollama and think is explicitly set
      if (isOllama && options.think !== undefined) {
        const ollamaEndpoint = endpoint;
        const nativeBody = JSON.stringify({
          model: selectedModel,
          messages: toOllamaMessagesPayload(currentMessages),
          stream: false,
          think: options.think,
          ...(offerTools ? { tools: options.tools } : {}),
          ...(!offerTools && options.jsonMode ? { format: "json" } : {}),
          options: {
            num_ctx: budgets.contextWindow,
            temperature: options.temperature ?? cfg.temperature,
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

        try {
          const nativeRes = await postAiHttpStream({
            url: ollamaEndpoint,
            headers: buildAiAuthHeaders("ollama", cfg.apiKey),
            body: nativeBody,
            timeoutMs,
            signal: options.signal,
          });
          const nativeText = await readIncomingText(nativeRes.stream);
          if (nativeRes.statusCode >= 200 && nativeRes.statusCode < 300) {
            const parsed = JSON.parse(nativeText) as {
              model?: string;
              message?: {
                content?: string;
                thinking?: string;
                tool_calls?: Array<{
                  id?: string;
                  function?: { name?: string; arguments?: unknown };
                }>;
              };
            };
            resolvedModel = parsed.model || selectedModel;
            const rawMsg = parsed.message?.content?.trim() || "";
            const { cleanContent, extractedThinking } = splitInlineThinkTags(rawMsg);
            const roundThinking = [parsed.message?.thinking?.trim(), extractedThinking]
              .filter(Boolean)
              .join("\n\n");
            if (roundThinking) {
              combinedThinking = [combinedThinking, roundThinking]
                .filter(Boolean)
                .join("\n\n");
            }
            roundContent = cleanContent || rawMsg;
            roundToolCalls = normalizeNativeToolCalls(parsed.message?.tool_calls, round);
            if (roundContent || roundToolCalls.length > 0) {
              roundHandled = true;
            }
          }
        } catch {
          // Fall through to OpenAI-compatible endpoint
        }
      }

      if (!roundHandled) {
        const headers = buildAiAuthHeaders(effectiveFormat, cfg.apiKey);

        if (effectiveFormat === "anthropic" || effectiveFormat === "gemini" || effectiveFormat === "openai_responses") {
          const reqBody =
            effectiveFormat === "anthropic"
              ? buildAnthropicRequestBody({
                  model: selectedModel,
                  messages: currentMessages,
                  temperature: options.temperature ?? cfg.temperature,
                  maxTokens: effectiveMaxTokens,
                  stream: false,
                  tools: offerTools ? options.tools : undefined,
                  jsonMode: !offerTools && options.jsonMode,
                  think: options.think,
                })
              : effectiveFormat === "gemini"
                ? buildGeminiRequestBody({
                    messages: currentMessages,
                    temperature: options.temperature ?? cfg.temperature,
                    maxTokens: effectiveMaxTokens,
                    tools: offerTools ? options.tools : undefined,
                    jsonMode: !offerTools && options.jsonMode,
                  })
                : buildOpenAiResponsesRequestBody({
                    model: selectedModel,
                    messages: currentMessages,
                    temperature: options.temperature ?? cfg.temperature,
                    maxTokens: effectiveMaxTokens,
                    stream: false,
                    tools: offerTools ? options.tools : undefined,
                    jsonMode: !offerTools && options.jsonMode,
                    think: options.think,
                  });

          let httpRes = await postAiHttpStream({
            url: endpoint,
            headers,
            body: JSON.stringify(reqBody),
            timeoutMs,
            signal: options.signal,
          });
          let resText = await readIncomingText(httpRes.stream);

          if (httpRes.statusCode === 404 && effectiveFormat === "openai_responses") {
            const fallbackUrl = buildFallbackOpenAiEndpointUrl(cfg.baseUrl, effectiveFormat);
            if (fallbackUrl) {
              httpRes = await postAiHttpStream({
                url: fallbackUrl,
                headers,
                body: JSON.stringify(reqBody),
                timeoutMs,
                signal: options.signal,
              });
              resText = await readIncomingText(httpRes.stream);
            }
          }

          if (httpRes.statusCode < 200 || httpRes.statusCode >= 300) {
            throw new Error(
              `AI provider returned HTTP ${httpRes.statusCode}: ${resText.slice(0, 240) || httpRes.statusMessage}`,
            );
          }

          const parsedJson = JSON.parse(resText) as Record<string, unknown>;
          const normalized =
            effectiveFormat === "anthropic"
              ? parseAnthropicNonStreamResponse(parsedJson, selectedModel, round)
              : effectiveFormat === "gemini"
                ? parseGeminiNonStreamResponse(parsedJson, selectedModel, round)
                : parseOpenAiResponsesNonStreamResponse(parsedJson, selectedModel, round);

          resolvedModel = normalized.model;
          const { cleanContent, extractedThinking } = splitInlineThinkTags(normalized.content);
          const roundThinking = [normalized.thinking, extractedThinking].filter(Boolean).join("\n\n");
          if (roundThinking) {
            combinedThinking = [combinedThinking, roundThinking].filter(Boolean).join("\n\n");
          }
          roundContent = cleanContent || normalized.content;
          roundToolCalls = normalized.toolCalls;
          roundHandled = true;
        } else {
          const openaiEndpoint = isOllama
            ? buildChatEndpointUrl(cfg.baseUrl, "openai", selectedModel, false)
            : endpoint;
          const isCloud = isCloudProviderUrl(cfg.baseUrl);
          const bodyObj: Record<string, unknown> = {
            model: selectedModel,
            messages: currentMessages,
            temperature: options.temperature ?? cfg.temperature,
            ...(options.topP !== undefined ? { top_p: options.topP } : {}),
            ...(options.presencePenalty !== undefined
              ? { presence_penalty: options.presencePenalty }
              : {}),
            ...(isOllama && options.repeatPenalty !== undefined
              ? { repeat_penalty: options.repeatPenalty }
              : {}),
            ...(options.think === false
              ? isCloud
                ? { reasoning_effort: "none" }
                : {
                    reasoning_effort: "none",
                    chat_template_kwargs: { enable_thinking: false },
                  }
              : {}),
            ...(effectiveMaxTokens ? { max_tokens: effectiveMaxTokens } : {}),
            ...(!offerTools && options.jsonMode
              ? { response_format: { type: "json_object" } }
              : {}),
            ...(offerTools ? { tools: options.tools, tool_choice: "auto" } : {}),
          };

          let activeUrl = openaiEndpoint;
          let httpRes: Awaited<ReturnType<typeof postAiHttpStream>>;
          try {
            httpRes = await postAiHttpStream({
              url: activeUrl,
              headers: buildAiAuthHeaders("openai", cfg.apiKey),
              body: JSON.stringify(bodyObj),
              timeoutMs,
              signal: options.signal,
            });
          } catch (err) {
            if (options.signal?.aborted) {
              throw new Error("Request stopped by user");
            }
            const msg = err instanceof Error ? err.message : "Network error";
            throw new Error(
              `Could not reach AI provider at ${cfg.baseUrl} (${msg}). Check AI Settings or ensure your AI server is running.`,
            );
          }

          let resText = await readIncomingText(httpRes.stream);

          if (httpRes.statusCode === 404 && !isOllama) {
            const fallbackUrl = buildFallbackOpenAiEndpointUrl(cfg.baseUrl, "openai");
            if (fallbackUrl && fallbackUrl !== activeUrl) {
              activeUrl = fallbackUrl;
              httpRes = await postAiHttpStream({
                url: activeUrl,
                headers: buildAiAuthHeaders("openai", cfg.apiKey),
                body: JSON.stringify(bodyObj),
                timeoutMs,
                signal: options.signal,
              });
              resText = await readIncomingText(httpRes.stream);
            }
          }

          if (httpRes.statusCode === 400 || httpRes.statusCode === 422) {
            // Pass 1: strip optional vendor extensions before touching tools/jsonMode
            const hadVendorExt =
              "repeat_penalty" in bodyObj ||
              "presence_penalty" in bodyObj ||
              "reasoning_effort" in bodyObj ||
              "chat_template_kwargs" in bodyObj;
            delete bodyObj.repeat_penalty;
            delete bodyObj.presence_penalty;
            delete bodyObj.reasoning_effort;
            delete bodyObj.chat_template_kwargs;

            if (hadVendorExt) {
              httpRes = await postAiHttpStream({
                url: activeUrl,
                headers: buildAiAuthHeaders("openai", cfg.apiKey),
                body: JSON.stringify(bodyObj),
                timeoutMs,
                signal: options.signal,
              });
              resText = await readIncomingText(httpRes.stream);
            }

            if (httpRes.statusCode === 400 || httpRes.statusCode === 422) {
              const hadTools = offerTools && "tools" in bodyObj;
              if (offerTools && /tool/i.test(resText)) {
                toolsAllowed = false;
              }
              delete bodyObj.tools;
              delete bodyObj.tool_choice;
              if (/response_format|json_object/i.test(resText)) {
                delete bodyObj.response_format;
              }
              if (hadTools && round === 0 && options.onToolsUnsupported) {
                const fallbackMsgs = await options.onToolsUnsupported().catch(() => null);
                if (fallbackMsgs) {
                  currentMessages = fallbackMsgs;
                  bodyObj.messages = fallbackMsgs;
                }
              }
              httpRes = await postAiHttpStream({
                url: activeUrl,
                headers: buildAiAuthHeaders("openai", cfg.apiKey),
                body: JSON.stringify(bodyObj),
                timeoutMs,
                signal: options.signal,
              });
              resText = await readIncomingText(httpRes.stream);
              if ((httpRes.statusCode === 400 || httpRes.statusCode === 422) && bodyObj.response_format) {
                delete bodyObj.response_format;
                httpRes = await postAiHttpStream({
                  url: activeUrl,
                  headers: buildAiAuthHeaders("openai", cfg.apiKey),
                  body: JSON.stringify(bodyObj),
                  timeoutMs,
                  signal: options.signal,
                });
                resText = await readIncomingText(httpRes.stream);
              }
            }
          }

          if (httpRes.statusCode < 200 || httpRes.statusCode >= 300) {
            throw new Error(
              `AI provider returned HTTP ${httpRes.statusCode}: ${resText.slice(0, 240) || httpRes.statusMessage}`,
            );
          }

          const data = JSON.parse(resText) as {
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
          resolvedModel = data.model || selectedModel;
          const msgObj = data.choices?.[0]?.message;
          const rawContent = msgObj?.content?.trim() || "";
          const { cleanContent, extractedThinking } = splitInlineThinkTags(rawContent);
          const roundThinking = [
            msgObj?.reasoning?.trim(),
            msgObj?.reasoning_content?.trim(),
            msgObj?.thinking?.trim(),
            extractedThinking,
          ]
            .filter(Boolean)
            .join("\n\n");
          if (roundThinking) {
            combinedThinking = [combinedThinking, roundThinking]
              .filter(Boolean)
              .join("\n\n");
          }
          roundContent = cleanContent || rawContent;
          roundToolCalls = normalizeNativeToolCalls(msgObj?.tool_calls, round);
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
        } else if (containsRawToolCallMarkup(roundContent)) {
          logWarn("ai_chat", "inline_tool_call_parse_failed", {
            model: resolvedModel,
            round,
            snippet: roundContent.slice(0, 400),
          });
        }
      }

      if (roundToolCalls.length > 0 && offerTools && options.onToolCall) {
        currentMessages.push({
          role: "assistant",
          content: roundContent || null,
          tool_calls: roundToolCalls,
        });
        for (const tc of roundToolCalls) {
          const exec = await options.onToolCall(tc.function.name, tc.function.arguments);
          if (exec.summary) {
            combinedThinking = [combinedThinking, exec.summary]
              .filter(Boolean)
              .join("\n");
          }
          currentMessages.push({
            role: "tool",
            tool_call_id: tc.id,
            name: tc.function.name,
            content: exec.resultJson,
          });
        }
        if (roundContent) {
          combinedContent = [combinedContent, roundContent].filter(Boolean).join("\n\n");
        }
        continue;
      }

      if (containsRawToolCallMarkup(roundContent)) {
        logWarn("ai_chat", "raw_tool_call_leaked", {
          model: resolvedModel,
          round,
          offerTools,
          snippet: roundContent.slice(0, 400),
        });
        if (!didRecoverLeakedToolCall) {
          didRecoverLeakedToolCall = true;
          toolsAllowed = false;
          currentMessages = [
            ...currentMessages,
            {
              role: "user",
              content:
                "Do not output <tool_call> or <function=...> XML tags. Tools are disabled now. Write your complete final explanation directly for the student using the notes and data you already retrieved.",
            },
          ];
          continue;
        }
        roundContent = stripRawToolCallMarkup(roundContent);
      }

      if (!roundContent && round > 0 && round < maxRounds) {
        toolsAllowed = false;
        currentMessages = [
          ...currentMessages,
          {
            role: "user",
            content:
              "Provide your complete final answer for the student now using the retrieved notes (do not call any more tools).",
          },
        ];
        continue;
      }

      if (roundContent) {
        combinedContent = [combinedContent, roundContent].filter(Boolean).join("\n\n");
      }
      break;
    }

    const finalText = stripRawToolCallMarkup(combinedContent);
    if (!finalText) {
      throw new Error("AI provider returned an empty response.");
    }

    await saveLog({
      status: "SUCCESS",
      model: resolvedModel,
      thinking: combinedThinking,
      rawOutput: finalText,
    });

    return { content: finalText, thinking: combinedThinking, model: resolvedModel };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "AI request failed";
    await saveLog({
      status: "ERROR",
      model: selectedModel,
      errorMessage: errMsg,
    });
    throw err;
  }
}

export async function callAiChatStream(options: {
  userId: string;
  messages: ChatMessageInput[];
  tier?: "primary" | "fast";
  temperature?: number;
  topP?: number;
  presencePenalty?: number;
  repeatPenalty?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  think?: boolean;
  maxThinkingChars?: number;
  logFeature?: string;
  skipLog?: boolean;
  signal?: AbortSignal;
  tools?: AiToolDefinition[];
  onToolCall?: (
    name: string,
    argsJson: string,
  ) => Promise<{ resultJson: string; summary?: string }>;
  maxToolRounds?: number;
  onToolsUnsupported?: () => Promise<ChatMessageInput[] | null>;
  onToken: (token: string) => void;
  onThinking?: (thinkingToken: string) => void;
}): Promise<{ content: string; thinking: string; model: string }> {
  const startedAt = Date.now();
  const cfg = await getUserAiConfig(options.userId);
  if (!cfg.aiEnabled) {
    throw new Error(
      "AI features are turned off in Settings. Enable AI to run AI tools.",
    );
  }
  const selectedModel =
    options.tier === "fast" && cfg.fastModel?.trim()
      ? cfg.fastModel.trim()
      : cfg.model;
  const promptText = formatMessagesForLog(options.messages);

  const saveStreamLog = async (res: {
    status: "SUCCESS" | "ERROR" | "STOPPED";
    model: string;
    thinking?: string;
    rawOutput?: string;
    errorMessage?: string;
  }) => {
    if (options.skipLog) return;
    await recordAiLog({
      userId: options.userId,
      feature: options.logFeature || "ai_stream",
      model: res.model,
      durationMs: Date.now() - startedAt,
      status: res.status,
      inputPrompt: promptText,
      thinking: res.thinking || null,
      rawOutput: res.rawOutput || null,
      errorMessage: res.errorMessage || null,
    });
  };

  if (!cfg.baseUrl || !selectedModel) {
    throw new Error(
      "AI endpoint URL or model is not configured. Open Settings -> AI Engine to set your API URL and model.",
    );
  }

  const effectiveFormat = resolveEffectiveApiFormat(cfg.baseUrl, cfg.apiFormat);
  const endpoint = buildChatEndpointUrl(cfg.baseUrl, effectiveFormat, selectedModel, true);
  const timeoutMs = Math.max(30, Math.min(900, cfg.timeoutSeconds)) * 1000;
  const isOllama = effectiveFormat === "ollama";
  const budgets = computeAiBudgets(cfg.contextWindow, selectedModel);
  const effectiveMaxTokens = scaleTokensForProfile(options.maxTokens, budgets);
  const effectiveMaxThinkingChars = options.maxThinkingChars
    ? Math.min(options.maxThinkingChars, budgets.profile.maxThinkingCharsCap)
    : options.think === false
      ? Math.min(4000, budgets.profile.maxThinkingCharsCap)
      : budgets.maxThinkingChars;

  const preparedMessages: ChatMessageInput[] = options.messages;
  const headers = buildAiAuthHeaders(effectiveFormat, cfg.apiKey);

  // Detect true stuck repetition loops OR full-block restarts before emitting JSON/text
  const detectThinkingAbort = (thinkBuf: string): string | null => {
    if (effectiveMaxThinkingChars && thinkBuf.length > effectiveMaxThinkingChars) {
      return `AI thinking exceeded ${effectiveMaxThinkingChars} characters before emitting final output.`;
    }
    if (thinkBuf.length >= 2400) {
      // Catch full "Thinking Process:" block restart
      const headNeedle = thinkBuf.slice(0, 260).trim();
      if (headNeedle.length >= 160 && thinkBuf.indexOf(headNeedle, 400) !== -1) {
        return "Stopped early because the model restarted the exact same thinking block.";
      }
      const window = thinkBuf.slice(-3200);
      const needle = window.slice(-240).trim();
      if (needle.length >= 160) {
        const before = window.slice(0, -240);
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
    options.tools?.length && options.onToolCall && budgets.profile.supportsTools,
  );
  if (
    options.tools?.length &&
    !budgets.profile.supportsTools &&
    options.onToolsUnsupported
  ) {
    const fallbackMsgs = await options.onToolsUnsupported();
    if (fallbackMsgs) currentMessages = fallbackMsgs;
  }
  const maxToolRounds = toolsAllowed
    ? Math.min(options.maxToolRounds ?? 4, Math.max(1, budgets.maxToolRounds))
    : 0;
  let fullContent = "";
  let fullThinking = "";
  let resolvedModel = selectedModel;
  let didNudgeNoTools = false;
  let didRecoverLeakedToolCall = false;

  for (let round = 0; round <= maxToolRounds + (didRecoverLeakedToolCall ? 1 : 0); round++) {
    const offerTools = toolsAllowed && round < maxToolRounds;
    if (!offerTools && toolsAllowed && maxToolRounds > 0 && !didNudgeNoTools) {
      didNudgeNoTools = true;
      currentMessages = [
        ...currentMessages,
        {
          role: "user",
          content:
            "You have reached the tool call limit. Do not call any more tools or output <tool_call> tags. Provide your complete final answer for the student now using the information already retrieved.",
        },
      ];
    }
    let roundContent = "";
    let roundThinking = "";
    let roundToolCalls: AiToolCall[] = [];
    let roundHandled = false;

    // When Ollama + think=false (Fast Mode), use Ollama's native /api/chat endpoint
    if (isOllama && options.think === false) {
      const ollamaEndpoint = endpoint;
      const nativeBody = JSON.stringify({
        model: selectedModel,
        messages: toOllamaMessagesPayload(currentMessages),
        stream: true,
        think: false,
        ...(offerTools ? { tools: options.tools } : {}),
        ...(!offerTools && options.jsonMode ? { format: "json" } : {}),
        options: {
          num_ctx: budgets.contextWindow,
          temperature: options.temperature ?? cfg.temperature,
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

      let nativeRes: Awaited<ReturnType<typeof postAiHttpStream>> | null = null;
      try {
        nativeRes = await postAiHttpStream({
          url: ollamaEndpoint,
          headers: buildAiAuthHeaders("ollama", cfg.apiKey),
          body: nativeBody,
          timeoutMs,
          signal: options.signal,
        });
      } catch {
        nativeRes = null;
      }

      if (nativeRes && nativeRes.statusCode >= 200 && nativeRes.statusCode < 300) {
        let nBuf = "";
        const nativeCalls: AiToolCall[] = [];

        nativeRes.stream.setTimeout(timeoutMs, () => {
          nativeRes?.stream.destroy(
            new Error(`AI stream idle timeout after ${Math.round(timeoutMs / 1000)}s`),
          );
        });

        const parseNativeLine = (line: string) => {
          const clean = line.trim();
          if (!clean) return;
          try {
            const chunk = JSON.parse(clean) as {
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
            if (chunk.error) throw new Error(chunk.error);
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
              roundContent += chunk.message.content;
              options.onToken(chunk.message.content);
            }
          } catch (err) {
            if (err instanceof Error && !err.message.includes("JSON")) throw err;
          }
        };

        const onNativeAbort = () => {
          nativeRes?.stream.destroy(new Error("Request stopped by user"));
        };
        options.signal?.addEventListener("abort", onNativeAbort, { once: true });

        try {
          for await (const chunk of nativeRes.stream) {
            nBuf += Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
            const lines = nBuf.split(/\r?\n/);
            nBuf = lines.pop() || "";
            for (const l of lines) parseNativeLine(l);
          }
          if (nBuf.trim()) parseNativeLine(nBuf);
        } catch (err) {
          if (options.signal?.aborted) {
            await saveStreamLog({
              status: "STOPPED",
              model: resolvedModel,
              thinking: fullThinking.trim(),
              rawOutput: (fullContent + roundContent).trim() || undefined,
              errorMessage: "Stopped by user",
            });
            throw new Error("Request stopped by user");
          }
          throw err;
        } finally {
          options.signal?.removeEventListener("abort", onNativeAbort);
        }

        if (roundContent.trim() || nativeCalls.length > 0) {
          roundToolCalls = nativeCalls;
          roundHandled = true;
        }
      } else if (nativeRes) {
        await readIncomingText(nativeRes.stream).catch(() => "");
      }
    }

    if (!roundHandled && (effectiveFormat === "anthropic" || effectiveFormat === "gemini" || effectiveFormat === "openai_responses")) {
      const reqBody =
        effectiveFormat === "anthropic"
          ? buildAnthropicRequestBody({
              model: selectedModel,
              messages: currentMessages,
              temperature: options.temperature ?? cfg.temperature,
              maxTokens: effectiveMaxTokens,
              stream: true,
              tools: offerTools ? options.tools : undefined,
              jsonMode: !offerTools && options.jsonMode,
              think: options.think,
            })
          : effectiveFormat === "gemini"
            ? buildGeminiRequestBody({
                messages: currentMessages,
                temperature: options.temperature ?? cfg.temperature,
                maxTokens: effectiveMaxTokens,
                tools: offerTools ? options.tools : undefined,
                jsonMode: !offerTools && options.jsonMode,
              })
            : buildOpenAiResponsesRequestBody({
                model: selectedModel,
                messages: currentMessages,
                temperature: options.temperature ?? cfg.temperature,
                maxTokens: effectiveMaxTokens,
                stream: true,
                tools: offerTools ? options.tools : undefined,
                jsonMode: !offerTools && options.jsonMode,
                think: options.think,
              });

      let httpRes = await postAiHttpStream({
        url: endpoint,
        headers,
        body: JSON.stringify(reqBody),
        timeoutMs,
        signal: options.signal,
      });
      if (httpRes.statusCode === 404 && effectiveFormat === "openai_responses") {
        await readIncomingText(httpRes.stream).catch(() => "");
        const fallbackUrl = buildFallbackOpenAiEndpointUrl(cfg.baseUrl, effectiveFormat);
        if (fallbackUrl) {
          httpRes = await postAiHttpStream({
            url: fallbackUrl,
            headers,
            body: JSON.stringify(reqBody),
            timeoutMs,
            signal: options.signal,
          });
        }
      }
      if (httpRes.statusCode < 200 || httpRes.statusCode >= 300) {
        const errText = await readIncomingText(httpRes.stream).catch(() => "");
        throw new Error(
          `AI provider returned HTTP ${httpRes.statusCode}: ${errText.slice(0, 240) || httpRes.statusMessage}`,
        );
      }

      const contentType = String(httpRes.headers["content-type"] || "");
      if (contentType.includes("application/json")) {
        const rawJson = await readIncomingText(httpRes.stream);
        const parsedJson = JSON.parse(rawJson) as Record<string, unknown>;
        const normalized =
          effectiveFormat === "anthropic"
            ? parseAnthropicNonStreamResponse(parsedJson, selectedModel, round)
            : effectiveFormat === "gemini"
              ? parseGeminiNonStreamResponse(parsedJson, selectedModel, round)
              : parseOpenAiResponsesNonStreamResponse(parsedJson, selectedModel, round);
        resolvedModel = normalized.model;
        if (normalized.thinking) {
          roundThinking += normalized.thinking;
          fullThinking += normalized.thinking;
          options.onThinking?.(normalized.thinking);
        }
        if (normalized.content) {
          roundContent = normalized.content;
          options.onToken(normalized.content);
        }
        roundToolCalls = normalized.toolCalls;
      } else {
        let buffer = "";
        let currentEvent = "";
        const anthropicTools = new Map<number, AiToolCall>();
        const responseTools = new Map<string, AiToolCall>();
        const geminiTools: AiToolCall[] = [];

        httpRes.stream.setTimeout(timeoutMs, () => {
          httpRes.stream.destroy(
            new Error(`AI stream idle timeout after ${Math.round(timeoutMs / 1000)}s`),
          );
        });

        const processProtoLine = (rawLine: string) => {
          const line = rawLine.trim();
          if (!line) {
            currentEvent = "";
            return;
          }
          if (line.startsWith("event:")) {
            currentEvent = line.slice(6).trim();
            return;
          }
          if (!line.startsWith("data:")) return;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") return;

          try {
            const chunk = JSON.parse(payload) as Record<string, unknown>;

            if (effectiveFormat === "anthropic") {
              const evtType = String(chunk.type || currentEvent);
              if (evtType === "message_start") {
                const msg = chunk.message as { model?: string } | undefined;
                if (msg?.model) resolvedModel = msg.model;
              } else if (evtType === "content_block_start") {
                const idx = typeof chunk.index === "number" ? chunk.index : anthropicTools.size;
                const block = chunk.content_block as { type?: string; id?: string; name?: string } | undefined;
                if (block?.type === "tool_use" && block.name) {
                  anthropicTools.set(idx, {
                    id: block.id || `call_${round}_${idx}`,
                    type: "function",
                    function: { name: block.name, arguments: "" },
                  });
                }
              } else if (evtType === "content_block_delta") {
                const idx = typeof chunk.index === "number" ? chunk.index : 0;
                const delta = chunk.delta as {
                  type?: string;
                  text?: string;
                  thinking?: string;
                  partial_json?: string;
                } | undefined;
                if (delta?.type === "text_delta" && delta.text) {
                  roundContent += delta.text;
                  options.onToken(delta.text);
                } else if (delta?.type === "thinking_delta" && delta.thinking) {
                  roundThinking += delta.thinking;
                  fullThinking += delta.thinking;
                  options.onThinking?.(delta.thinking);
                } else if (delta?.type === "input_json_delta" && delta.partial_json) {
                  const tc = anthropicTools.get(idx);
                  if (tc) tc.function.arguments += delta.partial_json;
                }
              }
            } else if (effectiveFormat === "gemini") {
              const parsed = parseGeminiNonStreamResponse(chunk, resolvedModel, round);
              resolvedModel = parsed.model;
              if (parsed.thinking) {
                roundThinking += parsed.thinking;
                fullThinking += parsed.thinking;
                options.onThinking?.(parsed.thinking);
              }
              if (parsed.content) {
                roundContent += parsed.content;
                options.onToken(parsed.content);
              }
              if (parsed.toolCalls.length > 0) {
                geminiTools.push(...parsed.toolCalls);
              }
            } else {
              // openai_responses
              const evtType = String(chunk.type || currentEvent);
              if (evtType === "response.output_text.delta" && typeof chunk.delta === "string") {
                roundContent += chunk.delta;
                options.onToken(chunk.delta);
              } else if (
                (evtType === "response.reasoning_summary_text.delta" ||
                  evtType === "response.reasoning_text.delta") &&
                typeof chunk.delta === "string"
              ) {
                roundThinking += chunk.delta;
                fullThinking += chunk.delta;
                options.onThinking?.(chunk.delta);
              } else if (evtType === "response.output_item.added") {
                const item = chunk.item as { type?: string; id?: string; call_id?: string; name?: string } | undefined;
                if (item?.type === "function_call" && item.name) {
                  const key = item.id || item.call_id || `call_${round}_${responseTools.size}`;
                  responseTools.set(key, {
                    id: item.call_id || key,
                    type: "function",
                    function: { name: item.name, arguments: "" },
                  });
                }
              } else if (evtType === "response.function_call_arguments.delta" && typeof chunk.delta === "string") {
                const key = typeof chunk.item_id === "string" ? chunk.item_id : "";
                const tc = responseTools.get(key);
                if (tc) tc.function.arguments += chunk.delta;
              } else if (evtType === "response.function_call_arguments.done") {
                const key = typeof chunk.item_id === "string" ? chunk.item_id : "";
                const tc = responseTools.get(key);
                if (tc && typeof chunk.arguments === "string") {
                  tc.function.arguments = chunk.arguments;
                }
              } else if (evtType === "response.completed") {
                const resp = chunk.response as { model?: string } | undefined;
                if (resp?.model) resolvedModel = resp.model;
              }
            }
          } catch {
            // Ignore partial or keepalive lines
          }
        };

        const onProtoAbort = () => {
          httpRes.stream.destroy(new Error("Request stopped by user"));
        };
        options.signal?.addEventListener("abort", onProtoAbort, { once: true });

        try {
          for await (const chunk of httpRes.stream) {
            buffer += Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() || "";
            for (const l of lines) processProtoLine(l);
          }
          if (buffer.trim()) processProtoLine(buffer);
        } catch (err) {
          if (options.signal?.aborted) {
            await saveStreamLog({
              status: "STOPPED",
              model: resolvedModel,
              thinking: fullThinking.trim(),
              rawOutput: (fullContent + roundContent).trim() || undefined,
              errorMessage: "Stopped by user",
            });
            throw new Error("Request stopped by user");
          }
          throw err;
        } finally {
          options.signal?.removeEventListener("abort", onProtoAbort);
        }

        if (effectiveFormat === "anthropic") {
          roundToolCalls = Array.from(anthropicTools.entries())
            .sort((a, b) => a[0] - b[0])
            .map(([, tc]) => tc);
        } else if (effectiveFormat === "gemini") {
          roundToolCalls = geminiTools;
        } else {
          roundToolCalls = Array.from(responseTools.values());
        }
      }
      roundHandled = true;
    }

    if (!roundHandled) {
      const openaiEndpoint = isOllama
        ? buildChatEndpointUrl(cfg.baseUrl, "openai", selectedModel, true)
        : endpoint;
      const openaiHeaders = buildAiAuthHeaders("openai", cfg.apiKey);
      const isCloud = isCloudProviderUrl(cfg.baseUrl);
      const bodyObj: Record<string, unknown> = {
        model: selectedModel,
        messages: currentMessages,
        temperature: options.temperature ?? cfg.temperature,
        ...(options.topP !== undefined ? { top_p: options.topP } : {}),
        ...(options.presencePenalty !== undefined
          ? { presence_penalty: options.presencePenalty }
          : {}),
        ...(isOllama && options.repeatPenalty !== undefined
          ? { repeat_penalty: options.repeatPenalty }
          : {}),
        ...(options.think === false
          ? isCloud
            ? { reasoning_effort: "none" }
            : {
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

      let activeUrl = openaiEndpoint;
      let httpRes: Awaited<ReturnType<typeof postAiHttpStream>>;
      try {
        httpRes = await postAiHttpStream({
          url: activeUrl,
          headers: openaiHeaders,
          body: JSON.stringify(bodyObj),
          timeoutMs,
          signal: options.signal,
        });
      } catch (err) {
        if (options.signal?.aborted) {
          await saveStreamLog({
            status: "STOPPED",
            model: resolvedModel,
            thinking: fullThinking.trim(),
            rawOutput: fullContent.trim() || undefined,
            errorMessage: "Stopped by user",
          });
          throw new Error("Request stopped by user");
        }
        const msg = err instanceof Error ? err.message : "Network error";
        throw new Error(
          `Could not reach AI provider at ${cfg.baseUrl} (${msg}). Check AI Settings or ensure your AI server is running.`,
        );
      }

      if (httpRes.statusCode === 404 && !isOllama) {
        await readIncomingText(httpRes.stream).catch(() => "");
        const fallbackUrl = buildFallbackOpenAiEndpointUrl(cfg.baseUrl, "openai");
        if (fallbackUrl && fallbackUrl !== activeUrl) {
          activeUrl = fallbackUrl;
          httpRes = await postAiHttpStream({
            url: activeUrl,
            headers: openaiHeaders,
            body: JSON.stringify(bodyObj),
            timeoutMs,
            signal: options.signal,
          });
        }
      }

      if (httpRes.statusCode === 400 || httpRes.statusCode === 422) {
        let errBody = await readIncomingText(httpRes.stream).catch(() => "");
        const hadVendorExt =
          "repeat_penalty" in bodyObj ||
          "presence_penalty" in bodyObj ||
          "reasoning_effort" in bodyObj ||
          "chat_template_kwargs" in bodyObj;
        delete bodyObj.repeat_penalty;
        delete bodyObj.presence_penalty;
        delete bodyObj.reasoning_effort;
        delete bodyObj.chat_template_kwargs;

        if (hadVendorExt) {
          httpRes = await postAiHttpStream({
            url: activeUrl,
            headers: openaiHeaders,
            body: JSON.stringify(bodyObj),
            timeoutMs,
            signal: options.signal,
          });
          if (httpRes.statusCode === 400 || httpRes.statusCode === 422) {
            errBody = await readIncomingText(httpRes.stream).catch(() => "");
          }
        }

        if (httpRes.statusCode === 400 || httpRes.statusCode === 422) {
          const hadTools = offerTools && "tools" in bodyObj;
          if (offerTools && /tool/i.test(errBody)) {
            toolsAllowed = false;
          }
          delete bodyObj.tools;
          delete bodyObj.tool_choice;
          if (/response_format|json_object/i.test(errBody)) {
            delete bodyObj.response_format;
          }
          if (hadTools && round === 0 && options.onToolsUnsupported) {
            const fallbackMsgs = await options.onToolsUnsupported().catch(() => null);
            if (fallbackMsgs) {
              currentMessages = fallbackMsgs;
              bodyObj.messages = fallbackMsgs;
            }
          }
          httpRes = await postAiHttpStream({
            url: activeUrl,
            headers: openaiHeaders,
            body: JSON.stringify(bodyObj),
            timeoutMs,
            signal: options.signal,
          });
          if ((httpRes.statusCode === 400 || httpRes.statusCode === 422) && bodyObj.response_format) {
            await readIncomingText(httpRes.stream).catch(() => "");
            delete bodyObj.response_format;
            httpRes = await postAiHttpStream({
              url: activeUrl,
              headers: openaiHeaders,
              body: JSON.stringify(bodyObj),
              timeoutMs,
              signal: options.signal,
            });
          }
        }
      }

      if (httpRes.statusCode < 200 || httpRes.statusCode >= 300) {
        const errText = await readIncomingText(httpRes.stream).catch(() => "");
        throw new Error(
          `AI provider returned HTTP ${httpRes.statusCode}: ${errText.slice(0, 240) || httpRes.statusMessage}`,
        );
      }

      const contentType = String(httpRes.headers["content-type"] || "");
      if (contentType.includes("application/json")) {
        const rawJson = await readIncomingText(httpRes.stream);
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
        const think =
          msg?.reasoning || msg?.reasoning_content || msg?.thinking || "";
        if (think) {
          roundThinking += think;
          fullThinking += think;
          options.onThinking?.(think);
        }
        const text = msg?.content?.trim() || "";
        if (text) {
          roundContent = text;
          options.onToken(text);
        }
        roundToolCalls = normalizeNativeToolCalls(msg?.tool_calls, round);
      } else {
        let buffer = "";
        let insideThinkTag = false;
        const streamedCallsMap = new Map<
          number,
          { id: string; type: "function"; function: { name: string; arguments: string } }
        >();

        httpRes.stream.setTimeout(timeoutMs, () => {
          httpRes.stream.destroy(
            new Error(
              `AI stream idle timeout after ${Math.round(timeoutMs / 1000)}s`,
            ),
          );
        });

        const processLine = (rawLine: string) => {
          const line = rawLine.trim();
          if (!line || !line.startsWith("data:")) return;
          const payload = line.slice(5).trim();
          if (payload === "[DONE]") return;

          try {
            const chunk = JSON.parse(payload) as {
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
                if (tc.function?.name) existing.function.name += tc.function.name;
                if (tc.function?.arguments) {
                  existing.function.arguments += tc.function.arguments;
                }
                streamedCallsMap.set(idx, existing);
              }
            }
            if (choice?.message?.tool_calls && streamedCallsMap.size === 0) {
              const normalized = normalizeNativeToolCalls(choice.message.tool_calls, round);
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
          } catch {
            // Ignore partial or keepalive lines
          }
        };

        const onStreamAbort = () => {
          httpRes.stream.destroy(new Error("Request stopped by user"));
        };
        options.signal?.addEventListener("abort", onStreamAbort, { once: true });

        try {
          for await (const chunk of httpRes.stream) {
            buffer += Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() || "";
            for (const rawLine of lines) processLine(rawLine);
            if (!roundContent && streamedCallsMap.size === 0) {
              const abortReason = detectThinkingAbort(roundThinking);
              if (abortReason) {
                httpRes.stream.destroy();
                await saveStreamLog({
                  status: "ERROR",
                  model: resolvedModel,
                  thinking: fullThinking.trim(),
                  errorMessage: abortReason,
                });
                throw new Error(abortReason);
              }
            }
          }
          if (buffer.trim()) processLine(buffer);
        } catch (err) {
          if (options.signal?.aborted) {
            await saveStreamLog({
              status: "STOPPED",
              model: resolvedModel,
              thinking: fullThinking.trim(),
              rawOutput: (fullContent + roundContent).trim() || undefined,
              errorMessage: "Stopped by user",
            });
            throw new Error("Request stopped by user");
          }
          throw err;
        } finally {
          options.signal?.removeEventListener("abort", onStreamAbort);
        }

        roundToolCalls = Array.from(streamedCallsMap.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([, call]) => call)
          .filter((call) => Boolean(call.function.name));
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
      } else if (containsRawToolCallMarkup(roundContent)) {
        logWarn("ai_stream", "inline_tool_call_parse_failed", {
          model: resolvedModel,
          round,
          snippet: roundContent.slice(0, 400),
        });
      }
    }

    if (roundToolCalls.length > 0 && offerTools && options.onToolCall) {
      currentMessages.push({
        role: "assistant",
        content: roundContent || null,
        tool_calls: roundToolCalls,
      });

      for (const tc of roundToolCalls) {
        const exec = await options.onToolCall(tc.function.name, tc.function.arguments);
        if (exec.summary) {
          const line = `\n${exec.summary}\n`;
          fullThinking += line;
          options.onThinking?.(line);
        }
        currentMessages.push({
          role: "tool",
          tool_call_id: tc.id,
          name: tc.function.name,
          content: exec.resultJson,
        });
      }

      if (roundContent.trim()) {
        fullContent += roundContent;
        options.onToken("\n\n");
        fullContent += "\n\n";
      }
      continue;
    }

    if (containsRawToolCallMarkup(roundContent)) {
      logWarn("ai_stream", "raw_tool_call_leaked", {
        model: resolvedModel,
        round,
        offerTools,
        snippet: roundContent.slice(0, 400),
      });
      if (!didRecoverLeakedToolCall) {
        didRecoverLeakedToolCall = true;
        toolsAllowed = false;
        currentMessages = [
          ...currentMessages,
          {
            role: "user",
            content:
              "Do not output <tool_call> or <function=...> XML tags. Tools are disabled now. Write your complete final explanation directly for the student using the notes and data you already retrieved.",
          },
        ];
        continue;
      }
      roundContent = stripRawToolCallMarkup(roundContent);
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

  const trimmed = stripRawToolCallMarkup(fullContent);
  if (!trimmed) {
    const errMsg = fullThinking.trim()
      ? "AI spent its entire response thinking without emitting final output. Try a faster model (e.g. Gemini 2.5 Flash) or increase max timeout."
      : "AI provider stream ended with an empty response.";
    await saveStreamLog({
      status: "ERROR",
      model: resolvedModel,
      thinking: fullThinking.trim(),
      errorMessage: errMsg,
    });
    throw new Error(errMsg);
  }

  await saveStreamLog({
    status: "SUCCESS",
    model: resolvedModel,
    thinking: fullThinking.trim(),
    rawOutput: trimmed,
  });

  return {
    content: trimmed,
    thinking: fullThinking.trim(),
    model: resolvedModel,
  };
}

function repairJsonCandidate(text: string): string {
  // Fix invalid escape sequences inside JSON strings (e.g. unescaped LaTeX \frac, \begin, \lambda, \[)
  // while preserving valid escapes (\", \\, \/, \b, \f, \n, \r, \t, \uXXXX).
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (!inString) {
      if (ch === '"') inString = true;
      out += ch;
      continue;
    }
    if (ch === '"') {
      inString = false;
      out += ch;
      continue;
    }
    if (ch === "\\") {
      const next = text[i + 1] ?? "";
      if (next === '"' || next === "\\" || next === "/" || next === "n" || next === "r" || next === "t") {
        out += ch + next;
        i++;
      } else if (next === "u" && /^[0-9a-fA-F]{4}/.test(text.slice(i + 2, i + 6))) {
        out += text.slice(i, i + 6);
        i += 5;
      } else if (next === "b" || next === "f") {
        // Note: \begin or \frac or \bmatrix in LaTeX often starts with \b or \f!
        const after = text[i + 2] ?? "";
        if (/[a-zA-Z]/.test(after)) {
          out += "\\\\";
        } else {
          out += ch + next;
          i++;
        }
      } else {
        out += "\\\\";
      }
      continue;
    }
    if (ch === "\n") {
      out += "\\n";
    } else if (ch === "\r") {
      out += "\\r";
    } else if (ch === "\t") {
      out += "\\t";
    } else {
      out += ch;
    }
  }
  // Remove trailing commas before } or ]
  return out.replace(/,\s*([}\]])/g, "$1");
}

export function extractJsonFromAi<T>(raw: string): T {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const fenced = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : withoutThink).trim();
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  const sliced =
    firstBrace !== -1 && lastBrace > firstBrace
      ? candidate.slice(firstBrace, lastBrace + 1)
      : candidate;

  for (const attempt of [candidate, sliced, repairJsonCandidate(sliced)]) {
    try {
      return JSON.parse(attempt) as T;
    } catch {
      // Try next repair pass
    }
  }
  throw new Error("AI did not return valid JSON.");
}

export async function ensureNoteText(
  note: {
    id: string;
    fileName: string;
    fileType: string;
    filePath: string;
    extractedText: string | null;
  },
  options?: { refreshIfLegacyTruncated?: boolean },
): Promise<string | null> {
  const legacyTruncated =
    options?.refreshIfLegacyTruncated &&
    note.extractedText &&
    note.extractedText.length >= 34800 &&
    note.extractedText.length <= 35100;

  if (note.extractedText && !legacyTruncated) {
    return cleanExtractedDocumentText(note.extractedText);
  }

  const fullPath = path.resolve(UPLOAD_ROOT, note.filePath);
  if (!fullPath.startsWith(UPLOAD_ROOT)) {
    return note.extractedText ? cleanExtractedDocumentText(note.extractedText) : null;
  }
  const buffer = await fs.readFile(fullPath).catch(() => null);
  if (!buffer) {
    return note.extractedText ? cleanExtractedDocumentText(note.extractedText) : null;
  }
  const text = await extractTextFromBuffer(buffer, note.fileName, note.fileType);
  if (text && text !== note.extractedText) {
    await prisma.note
      .update({ where: { id: note.id }, data: { extractedText: text } })
      .catch(() => { });
    return text;
  }
  return (note.extractedText ? cleanExtractedDocumentText(note.extractedText) : null) || text;
}

const QUERY_STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "without",
  "that",
  "this",
  "from",
  "what",
  "when",
  "where",
  "which",
  "how",
  "why",
  "can",
  "you",
  "help",
  "explain",
  "describe",
  "discuss",
  "about",
  "into",
  "notes",
  "note",
  "module",
  "modules",
  "subject",
  "please",
  "tell",
  "give",
  "write",
  "following",
  "assignment",
  "assignments",
  "question",
  "questions",
  "answer",
  "answers",
  "solution",
  "solutions",
  "related",
  "respective",
  "properties",
  "application",
  "applications",
  "numerical",
  "numericals",
  "equation",
  "equations",
  "structure",
  "synthesis",
  "calculate",
  "define",
  "determine",
  "derive",
  "compare",
  "contrast",
  "sheet",
  "sheets",
  "given",
  "any",
  "all",
  "number",
  "average",
  "value",
  "values",
  "example",
  "examples",
  "type",
  "types",
  "topic",
  "topics",
  "unit",
  "units",
  "chapter",
  "list",
  "state",
  "short",
  "brief",
  "detail",
  "detailed",
  "none",
]);

function tokenizeQuery(q: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of q
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)) {
    if (w.length >= 3 && !QUERY_STOP_WORDS.has(w) && !seen.has(w)) {
      seen.add(w);
      out.push(w);
    }
  }
  return out;
}

function getWordSet(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 2),
  );
}

export interface StudentProfileContext {
  name: string;
  institution: string | null;
  program: string | null;
  branch: string | null;
  year: string | null;
  semester: string | null;
  section: string | null;
  rollNo: string | null;
  usn: string | null;
  customFields: Array<{ label: string; value: string }>;
  summaryLine: string;
  formattedBlock: string;
}

export async function getStudentProfileContext(
  userId: string,
): Promise<StudentProfileContext> {
  const [user, profile] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { name: true },
    }),
    prisma.profile.findUnique({ where: { userId } }),
  ]);

  let customFields: Array<{ label: string; value: string }> = [];
  if (profile?.customFields) {
    try {
      const parsed = JSON.parse(profile.customFields);
      if (Array.isArray(parsed)) {
        customFields = parsed.filter(
          (f) => f && typeof f.label === "string" && typeof f.value === "string" && f.value.trim(),
        );
      }
    } catch {
      customFields = [];
    }
  }

  const name = user?.name || "Student";
  const lines: string[] = [`Name: ${name}`];
  if (profile?.usn) lines.push(`USN / Student ID: ${profile.usn}`);
  if (profile?.rollNo) lines.push(`Roll Number: ${profile.rollNo}`);
  if (profile?.section) lines.push(`Section / Batch: ${profile.section}`);
  if (profile?.program) lines.push(`Program: ${profile.program}`);
  if (profile?.branch) lines.push(`Branch / Department: ${profile.branch}`);
  if (profile?.year) lines.push(`Year: ${profile.year}`);
  if (profile?.semester) lines.push(`Semester: ${profile.semester}`);
  if (profile?.institution) lines.push(`Institution: ${profile.institution}`);
  for (const f of customFields) {
    lines.push(`${f.label}: ${f.value}`);
  }

  const summaryParts = [
    name,
    profile?.program,
    profile?.branch,
    profile?.semester ? `Sem ${profile.semester}` : null,
    profile?.section ? `Sec ${profile.section}` : null,
    profile?.usn ? `USN ${profile.usn}` : null,
    profile?.institution,
  ].filter(Boolean);

  return {
    name,
    institution: profile?.institution || null,
    program: profile?.program || null,
    branch: profile?.branch || null,
    year: profile?.year || null,
    semester: profile?.semester || null,
    section: profile?.section || null,
    rollNo: profile?.rollNo || null,
    usn: profile?.usn || null,
    customFields,
    summaryLine: summaryParts.join(" | "),
    formattedBlock: lines.join("\n"),
  };
}

export async function buildSmartTutorContext(options: {
  userId: string;
  query: string;
  subjectId?: string | null;
  maxNoteChars?: number;
  includeScheduleAndDeadlines?: boolean;
}): Promise<{
  context: string;
  openedNotes: Array<{
    id: string;
    title: string;
    fileName: string;
    subjectName: string | null;
  }>;
}> {
  const {
    userId,
    query,
    subjectId,
    maxNoteChars: explicitMaxNoteChars,
    includeScheduleAndDeadlines = true,
  } = options;
  const now = new Date();
  const in7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const tokens = tokenizeQuery(query);
  const activeTerm = await ensureActiveTerm(userId);

  const [user, profile, subjects, deadlines, rawEvents, allNotes, aiConfig] =
    await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { name: true },
      }),
      prisma.profile.findUnique({ where: { userId } }),
      prisma.subject.findMany({
        where: { userId, termId: activeTerm.id },
        include: {
          modules: {
            orderBy: { order: "asc" },
            include: { topics: { orderBy: { order: "asc" } } },
          },
        },
      }),
      prisma.deadline.findMany({
        where: { userId, termId: activeTerm.id, status: { not: "COMPLETED" } },
        include: { subject: { select: { name: true, code: true } } },
        orderBy: { dueAt: "asc" },
        take: 10,
      }),
      prisma.calendarEvent.findMany({
        where: { userId, termId: activeTerm.id },
      }),
      prisma.note.findMany({
        where: { userId, termId: activeTerm.id },
        include: {
          subject: { select: { id: true, name: true, code: true } },
        },
        orderBy: { uploadedAt: "desc" },
      }),
      getUserAiConfig(userId),
    ]);
  const maxNoteChars =
    explicitMaxNoteChars ??
    computeAiBudgets(aiConfig.contextWindow, aiConfig.model).tutorMaterialChars;

  // Score subjects automatically against user query
  const scoredSubjects = subjects.map((s) => {
    let score = subjectId && s.id === subjectId ? 100 : 0;
    const subLower = `${s.name} ${s.code || ""}`.toLowerCase();
    for (const tok of tokens) {
      if (subLower.includes(tok)) score += 12;
    }
    for (const m of s.modules) {
      const mLower = m.name.toLowerCase();
      for (const tok of tokens) {
        if (mLower.includes(tok)) score += 6;
      }
      for (const t of m.topics) {
        const tLower = t.name.toLowerCase();
        for (const tok of tokens) {
          if (tLower.includes(tok)) score += 4;
        }
      }
    }
    return { subject: s, score };
  });

  scoredSubjects.sort((a, b) => b.score - a.score);
  const matchedSubjectIds = new Set(
    scoredSubjects.filter((x) => x.score > 0).map((x) => x.subject.id),
  );

  // Score and open the most relevant notes automatically (keeps prompt fast for 8GB VRAM!)
  const scoredNotes = allNotes.map((n) => {
    let score = 0;
    if (n.subjectId && matchedSubjectIds.has(n.subjectId)) score += 15;
    if (subjectId && n.subjectId === subjectId) score += 20;
    const meta = `${n.title} ${n.fileName} ${n.subject?.name || ""}`.toLowerCase();
    const contentLower = (n.extractedText || "").slice(0, 4000).toLowerCase();
    for (const tok of tokens) {
      if (meta.includes(tok)) score += 10;
      if (contentLower.includes(tok)) score += 3;
    }
    return { note: n, score };
  });

  scoredNotes.sort((a, b) => b.score - a.score);
  const topNotes = scoredNotes
    .filter((x, idx) => x.score > 0 || (matchedSubjectIds.size === 0 && idx < 2))
    .slice(0, 3)
    .map((x) => x.note);

  const openedNotes: Array<{
    id: string;
    title: string;
    fileName: string;
    subjectName: string | null;
  }> = [];

  const noteSnippets: string[] = [];
  let usedChars = 0;
  for (const n of topNotes) {
    if (usedChars >= maxNoteChars) break;
    const text = await ensureNoteText(n);
    openedNotes.push({
      id: n.id,
      title: n.title,
      fileName: n.fileName,
      subjectName: n.subject?.name || null,
    });
    if (text) {
      const perNoteMax = Math.max(2500, Math.round(maxNoteChars * 0.45));
      // Find best window around matching query tokens if note is long
      let slice = text.slice(0, perNoteMax);
      if (text.length > perNoteMax && tokens.length > 0) {
        const lower = text.toLowerCase();
        for (const tok of tokens) {
          const hit = lower.indexOf(tok);
          if (hit !== -1) {
            const start = Math.max(0, hit - 400);
            slice = text.slice(start, start + perNoteMax);
            break;
          }
        }
      }
      const budget = Math.min(slice.length, maxNoteChars - usedChars);
      noteSnippets.push(
        `[File: ${n.title} (${n.fileName})${n.subject ? ` | Subject: ${n.subject.name}` : ""}]\n${slice.slice(0, budget)}`,
      );
      usedChars += budget;
    }
  }

  const aiTz = resolveTimeZone();
  const upcomingEvents = expandCalendarEvents(rawEvents, now, in7Days, aiTz).slice(
    0,
    8,
  );

  const lines: string[] = [];
  lines.push(`Current Date: ${now.toISOString().slice(0, 10)}`);
  lines.push(
    `Student: ${user?.name || "Student"}${profile?.program ? ` | ${profile.program}` : ""}${profile?.branch ? ` ${profile.branch}` : ""}${profile?.semester ? ` | Sem ${profile.semester}` : ""}`,
  );
  if (profile?.semesterEndDate) {
    const daysLeft = Math.max(
      0,
      Math.ceil(
        (new Date(profile.semesterEndDate).getTime() - now.getTime()) /
        (1000 * 60 * 60 * 24),
      ),
    );
    lines.push(`Target Exam Date: ${profile.semesterEndDate.toISOString().slice(0, 10)} (${daysLeft} days left)`);
  }
  if (aiConfig.customInstructions) {
    lines.push(`Student Instructions: ${aiConfig.customInstructions}`);
  }

  if (subjects.length > 0) {
    lines.push("\n--- SYLLABUS & PROGRESS ---");
    for (const { subject: s, score } of scoredSubjects) {
      const total = s.modules.reduce((a, m) => a + m.topics.length, 0);
      const done = s.modules.reduce(
        (a, m) => a + m.topics.filter((t) => t.isCompleted).length,
        0,
      );
      lines.push(
        `Subject: ${s.name}${s.code ? ` (${s.code})` : ""} — ${done}/${total} topics covered`,
      );
      // Only expand detailed module/topic lists for matched subjects (or when <= 3 subjects) to keep local context lean
      if (score > 0 || subjects.length <= 3) {
        for (const m of s.modules) {
          const cov = m.topics.filter((t) => t.isCompleted).map((t) => t.name);
          const rem = m.topics.filter((t) => !t.isCompleted).map((t) => t.name);
          lines.push(
            `  • ${m.name}: Covered=[${cov.join("; ") || "none"}] | Remaining=[${rem.join("; ") || "none"}]`,
          );
        }
      }
    }
  }

  if (allNotes.length > 0) {
    lines.push(
      `\nAvailable Uploaded Files: ${allNotes.map((n) => `${n.title}${n.subject ? ` (${n.subject.name})` : ""}`).join(", ")}`,
    );
  }

  if (includeScheduleAndDeadlines && deadlines.length > 0) {
    lines.push("\n--- UPCOMING DEADLINES ---");
    for (const d of deadlines.slice(0, 6)) {
      lines.push(
        `- [${d.priority}] ${d.title} (${d.deadlineType}) due ${d.dueAt.toISOString().slice(0, 16)}${d.subject ? ` | ${d.subject.name}` : ""}`,
      );
    }
  }

  if (includeScheduleAndDeadlines && upcomingEvents.length > 0) {
    lines.push("\n--- NEXT SCHEDULED CLASSES/EVENTS ---");
    for (const ev of upcomingEvents.slice(0, 6)) {
      lines.push(
        `- ${ev.startAt.slice(0, 16)} | ${ev.title} (${ev.eventType})${ev.location ? ` @ ${ev.location}` : ""}`,
      );
    }
  }

  if (noteSnippets.length > 0) {
    lines.push("\n--- OPENED NOTE CONTENTS ---\n" + noteSnippets.join("\n\n"));
  }

  return { context: lines.join("\n"), openedNotes };
}

export async function buildStudentContext(
  userId: string,
  subjectId?: string | null,
): Promise<string> {
  const { context } = await buildSmartTutorContext({
    userId,
    query: "",
    subjectId,
    maxNoteChars: 5000,
  });
  return context;
}

// ─── Course-Grounded Topic & Material Extraction Engine ─────────────────────

interface NoteSegment {
  index: number;
  text: string;
  lower: string;
}

function extractModNumHint(str: string): string | null {
  const m = str.match(/\b(?:module|unit|chapter|part|mod)\s*[-:#]?\s*(\d+)\b/i);
  if (m) return m[1];
  const short = str.match(/\bm\s*[-_]?(\d+)\b/i);
  return short ? short[1] : null;
}

function normalizePhrase(str: string): string {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const TOPIC_STOP_WORDS = new Set([
  "and",
  "the",
  "for",
  "with",
  "into",
  "from",
  "using",
  "based",
  "introduction",
  "overview",
  "basics",
  "basic",
  "concepts",
  "concept",
  "principles",
  "theory",
  "applications",
  "method",
  "methods",
  "analysis",
  "study",
  "types",
  "of",
  "in",
  "on",
  "to",
  "an",
  "a",
]);

function significantTokens(str: string): string[] {
  return normalizePhrase(str)
    .split(" ")
    .filter((w) => w.length >= 2 && !TOPIC_STOP_WORDS.has(w));
}

function segmentNoteText(rawText: string, targetChunkChars = 650): NoteSegment[] {
  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  // Split first by page/slide markers or blank lines
  const rawBlocks = normalized
    .split(/(?=\[(?:Page|Slide)\s+\d+\])|\n{2,}/g)
    .map((b) => b.trim())
    .filter(Boolean);

  const merged: string[] = [];
  let buf = "";

  for (const block of rawBlocks) {
    if (block.length > targetChunkChars * 1.6) {
      if (buf) {
        merged.push(buf);
        buf = "";
      }
      // Split overly long block cleanly by single newlines or sentences
      const lines = block.split("\n");
      let sub = "";
      for (const line of lines) {
        if (sub.length + line.length + 1 > targetChunkChars && sub.length > 220) {
          merged.push(sub.trim());
          sub = line;
        } else {
          sub = sub ? `${sub}\n${line}` : line;
        }
      }
      if (sub.trim()) merged.push(sub.trim());
      continue;
    }

    if (buf && buf.length + block.length + 2 > targetChunkChars) {
      merged.push(buf);
      buf = block;
    } else {
      buf = buf ? `${buf}\n\n${block}` : block;
    }
  }
  if (buf) merged.push(buf);

  return merged.map((text, index) => ({
    index,
    text,
    lower: text.toLowerCase(),
  }));
}

function scoreSegmentForTopic(seg: NoteSegment, topicName: string): number {
  const normTopic = normalizePhrase(topicName);
  if (!normTopic) return 0;

  const segNorm = normalizePhrase(seg.text);
  let score = 0;

  if (segNorm.includes(normTopic)) {
    score += 35;
    // Bonus if it appears near the start of the segment / line (heading match)
    const firstLines = normalizePhrase(seg.text.split("\n").slice(0, 3).join(" "));
    if (firstLines.includes(normTopic)) score += 20;
  }

  const tokens = significantTokens(topicName);
  if (tokens.length > 0) {
    let matched = 0;
    for (const tok of tokens) {
      if (seg.lower.includes(tok)) matched++;
    }
    const ratio = matched / tokens.length;
    score += Math.round(ratio * 18);
    if (tokens.length >= 2 && matched === tokens.length) score += 10;

    // Check first 2 lines for strong heading token overlap
    const headLower = seg.text.split("\n").slice(0, 2).join(" ").toLowerCase();
    let headMatched = 0;
    for (const tok of tokens) {
      if (headLower.includes(tok)) headMatched++;
    }
    if (tokens.length >= 2 && headMatched >= Math.ceil(tokens.length * 0.7)) {
      score += 12;
    }
  }

  return score;
}

function clampSpanText(parts: string[], maxChars: number): string {
  const joined = parts.join("\n\n").trim();
  if (joined.length <= maxChars) return joined;
  const headLen = Math.floor(maxChars * 0.75);
  const tailLen = Math.max(0, maxChars - headLen - 40);
  if (tailLen < 300) return joined.slice(0, maxChars);
  return `${joined.slice(0, headLen).trim()}\n\n[...middle section trimmed for context budget...]\n\n${joined.slice(-tailLen).trim()}`;
}

async function extractTopicSpanFromNote(options: {
  userId: string;
  noteText: string;
  topicName: string;
  nextTopics: string[];
  maxChars: number;
  allowFastModelFallback: boolean;
}): Promise<{ excerpt: string; confidence: number }> {
  const { userId, noteText, topicName, nextTopics, maxChars, allowFastModelFallback } =
    options;
  const segments = segmentNoteText(noteText, 650);
  if (segments.length === 0) return { excerpt: "", confidence: 0 };

  // Fast path if entire note easily fits
  if (noteText.length <= maxChars) {
    return { excerpt: noteText, confidence: 100 };
  }

  const scores = segments.map((seg) => scoreSegmentForTopic(seg, topicName));
  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < scores.length; i++) {
    if (scores[i] > bestScore) {
      bestScore = scores[i];
      bestIdx = i;
    }
  }

  // Optional 4B fastModel segment selector if heuristic match is weak
  if (bestScore < 14 && allowFastModelFallback && segments.length >= 4) {
    try {
      const stride = Math.max(1, Math.ceil(segments.length / 45));
      const sampled = segments.filter((_, idx) => idx % stride === 0).slice(0, 45);
      const previews = sampled
        .map(
          (s) =>
            `[${s.index}] ${s.text.replace(/\s+/g, " ").slice(0, 110)}`,
        )
        .join("\n");
      const reqPayload = AI_PROMPTS.selectTopicSegments({
        topicName,
        nextTopicName: nextTopics[0] || null,
        segmentPreviews: previews,
      });
      const { content } = await callAiChat({ userId, ...reqPayload });
      const parsed = extractJsonFromAi<{ indices?: number[] }>(content);
      const valid = (parsed.indices || [])
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 0 && n < segments.length)
        .sort((a, b) => a - b);

      if (valid.length > 0) {
        const start = Math.max(0, valid[0]);
        const end = Math.min(
          segments.length - 1,
          valid[valid.length - 1] + (stride > 1 ? stride : 1),
        );
        const picked = segments.slice(start, end + 1).map((s) => s.text);
        return {
          excerpt: clampSpanText(picked, maxChars),
          confidence: 30,
        };
      }
    } catch {
      // Fall back to deterministic scoring below
    }
  }

  if (bestScore <= 0) {
    return { excerpt: "", confidence: 0 };
  }

  // Expand forward until the next chronological topic clearly starts or budget fills
  let startIdx = Math.max(0, bestIdx);
  // Include 1 preceding segment if the match started mid-discussion without heading
  if (bestIdx > 0 && scores[bestIdx] < 30 && scores[bestIdx - 1] >= 8) {
    startIdx = bestIdx - 1;
  }

  let endIdx = startIdx;
  let runningLen = segments[startIdx].text.length;

  for (let i = startIdx + 1; i < segments.length && i <= startIdx + 32; i++) {
    // Check if any immediate next topic clearly starts here
    let nextStartsHere = false;
    for (const nt of nextTopics.slice(0, 2)) {
      const ntScore = scoreSegmentForTopic(segments[i], nt);
      if (ntScore >= 24 && ntScore > scores[i] + 6) {
        nextStartsHere = true;
        break;
      }
    }
    if (nextStartsHere && i > startIdx + 1) break;

    if (runningLen + segments[i].text.length > maxChars * 1.25 && i > startIdx + 2) {
      break;
    }
    endIdx = i;
    runningLen += segments[i].text.length;
  }

  const spanParts = segments.slice(startIdx, endIdx + 1).map((s) => s.text);
  return {
    excerpt: clampSpanText(spanParts, maxChars),
    confidence: bestScore,
  };
}

function extractQuerySpanFromNote(
  noteText: string,
  query: string,
  maxChars: number,
  options?: {
    minDistinctHits?: number;
    minSegmentHits?: number;
    excludeTokens?: Set<string>;
  },
): { excerpt: string; score: number; distinctHits: number; bestSegmentHits: number } {
  const segments = segmentNoteText(noteText, 600);
  if (segments.length === 0) {
    return { excerpt: "", score: 0, distinctHits: 0, bestSegmentHits: 0 };
  }

  const excluded = options?.excludeTokens;
  const tokens = tokenizeQuery(query).filter((t) => !excluded?.has(t));
  if (tokens.length === 0) {
    if (options?.minDistinctHits && options.minDistinctHits > 0) {
      return { excerpt: "", score: 0, distinctHits: 0, bestSegmentHits: 0 };
    }
    return {
      excerpt: noteText.slice(0, maxChars),
      score: 1,
      distinctHits: 0,
      bestSegmentHits: 0,
    };
  }

  const normQuery = normalizePhrase(query);
  const fullWordSet = getWordSet(noteText);
  let docDistinctHits = 0;
  for (const t of tokens) {
    if (fullWordSet.has(t)) docDistinctHits++;
  }

  const minHits = options?.minDistinctHits ?? 1;
  const minSegHits = options?.minSegmentHits ?? 1;
  const hasPhraseInDoc =
    normQuery.length >= 6 && normalizePhrase(noteText).includes(normQuery);

  if (docDistinctHits < minHits && !hasPhraseInDoc) {
    return {
      excerpt: "",
      score: 0,
      distinctHits: docDistinctHits,
      bestSegmentHits: 0,
    };
  }

  const segScores = segments.map((s) => {
    let sc = 0;
    const sNorm = normalizePhrase(s.text);
    const hasPhrase = normQuery.length >= 6 && sNorm.includes(normQuery);
    if (hasPhrase) sc += 25;
    const words = getWordSet(s.text);
    let hits = 0;
    for (const t of tokens) {
      if (words.has(t)) hits++;
    }
    sc += hits * 6;
    if (tokens.length >= 2 && hits === tokens.length) sc += 10;
    return { sc, hits, hasPhrase };
  });

  // Pick top non-overlapping peak indices and expand ±1 neighbor
  const ranked = segScores
    .map((x, idx) => ({ sc: x.sc, hits: x.hits, hasPhrase: x.hasPhrase, idx }))
    .filter((x) => x.sc > 0)
    .sort((a, b) => b.sc - a.sc);

  const bestSegHits = ranked[0]?.hits ?? 0;
  const bestHasPhrase = ranked[0]?.hasPhrase ?? false;
  if (ranked.length === 0 || (bestSegHits < minSegHits && !bestHasPhrase)) {
    return {
      excerpt: "",
      score: 0,
      distinctHits: docDistinctHits,
      bestSegmentHits: bestSegHits,
    };
  }

  if (noteText.length <= maxChars) {
    return {
      excerpt: noteText,
      score: ranked[0].sc,
      distinctHits: docDistinctHits,
      bestSegmentHits: bestSegHits,
    };
  }

  const chosenIndices = new Set<number>();
  for (const peak of ranked.slice(0, 6)) {
    for (
      let j = Math.max(0, peak.idx - 1);
      j <= Math.min(segments.length - 1, peak.idx + 1);
      j++
    ) {
      chosenIndices.add(j);
    }
    const approxLen = Array.from(chosenIndices).reduce(
      (sum, idx) => sum + segments[idx].text.length,
      0,
    );
    if (approxLen >= maxChars) break;
  }

  const ordered = Array.from(chosenIndices).sort((a, b) => a - b);
  const parts: string[] = [];
  let prev = -2;
  for (const idx of ordered) {
    if (prev !== -2 && idx > prev + 1) {
      parts.push("[...]");
    }
    parts.push(segments[idx].text);
    prev = idx;
  }

  return {
    excerpt: clampSpanText(parts, maxChars),
    score: ranked[0].sc,
    distinctHits: docDistinctHits,
    bestSegmentHits: bestSegHits,
  };
}

function cleanPdfWhitespace(text: string): string {
  return cleanExtractedDocumentText(text);
}

function extractPageRangeFromNote(
  noteText: string,
  startPage: number,
  endPage: number,
  maxChars: number,
): string | null {
  const safeStart = Math.max(1, startPage);
  const safeEnd = Math.max(safeStart, endPage);
  const markerRe = /\[(Page|Slide)\s+(\d+)\]/gi;
  const markers: Array<{ page: number; index: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = markerRe.exec(noteText)) !== null) {
    markers.push({ page: Number(m[2]), index: m.index });
  }
  if (markers.length === 0) return null;

  const startMarker =
    markers.find((mk) => mk.page >= safeStart) || markers[0];
  const afterEndMarker = markers.find((mk) => mk.page > safeEnd);
  const sliceStart = startMarker.index;
  const sliceEnd = afterEndMarker ? afterEndMarker.index : noteText.length;

  if (sliceEnd <= sliceStart) return null;
  const cleaned = cleanPdfWhitespace(noteText.slice(sliceStart, sliceEnd));
  if (!cleaned) return null;
  if (cleaned.length <= maxChars) return cleaned;
  return clampSpanText([cleaned], maxChars);
}

function countNotePageMarkers(text: string | null): number | null {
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

export interface CourseStudyContext {
  termId: string;
  subject: { id: string; name: string; code: string | null } | null;
  module: {
    id: string;
    name: string;
    topics: Array<{ id: string; name: string; isCompleted: boolean; order: number }>;
  } | null;
  topic: {
    id: string;
    name: string;
    isCompleted: boolean;
    order: number;
    index: number;
    total: number;
    sourceNoteId?: string | null;
    startPage?: number | null;
    endPage?: number | null;
  } | null;
  prevTopic: { id: string; name: string; isCompleted: boolean } | null;
  nextTopic: { id: string; name: string; isCompleted: boolean } | null;
  moduleRoadmap: string;
  syllabusContext: string;
  materialExcerpts: string;
  notesInventory: Array<{
    id: string;
    title: string;
    fileName: string;
    subjectName: string | null;
    totalPages: number | null;
    charCount: number;
  }>;
  openedNotes: Array<{
    id: string;
    title: string;
    fileName: string;
    subjectName: string | null;
  }>;
}

export async function buildGlobalWorkspaceSnapshot(userId: string): Promise<{
  termId: string;
  snapshotText: string;
  notesInventory: Array<{
    id: string;
    title: string;
    fileName: string;
    subjectName: string | null;
    totalPages: number | null;
    charCount: number;
  }>;
}> {
  const activeTerm = await ensureActiveTerm(userId);
  const [subjects, deadlines, allNotes] = await Promise.all([
    prisma.subject.findMany({
      where: { userId, termId: activeTerm.id },
      include: {
        modules: {
          orderBy: { order: "asc" },
          include: { topics: { orderBy: { order: "asc" } } },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.deadline.findMany({
      where: { userId, termId: activeTerm.id, status: { not: "COMPLETED" } },
      include: { subject: { select: { name: true, code: true } } },
      orderBy: { dueAt: "asc" },
      take: 10,
    }),
    prisma.note.findMany({
      where: { userId, termId: activeTerm.id },
      include: { subject: { select: { id: true, name: true, code: true } } },
      orderBy: { uploadedAt: "desc" },
      take: 25,
    }),
  ]);

  const lines: string[] = [`Active Term: ${activeTerm.name}`];
  let totalTopicsAll = 0;
  let totalDoneAll = 0;

  if (subjects.length === 0) {
    lines.push("Subjects: None created yet.");
  } else {
    lines.push("\n=== SUBJECTS, MODULES & LIVE PROGRESS ===");
    for (const s of subjects) {
      let sTotal = 0;
      let sDone = 0;
      for (const m of s.modules) {
        sTotal += m.topics.length;
        sDone += m.topics.filter((t) => t.isCompleted).length;
      }
      totalTopicsAll += sTotal;
      totalDoneAll += sDone;
      const sPct = sTotal > 0 ? Math.round((sDone / sTotal) * 100) : 0;
      lines.push(
        `\nSubject: ${s.name}${s.code ? ` (${s.code})` : ""} — ${sDone}/${sTotal} topics done (${sPct}%)`,
      );
      if (s.modules.length === 0) {
        lines.push("  (No modules added yet)");
      } else {
        for (const m of s.modules) {
          const mDone = m.topics.filter((t) => t.isCompleted).length;
          const mTotal = m.topics.length;
          const remTopics = m.topics
            .filter((t) => !t.isCompleted)
            .map((t) => t.name);
          const allTopicsPreview = m.topics
            .slice(0, 10)
            .map((t) => `${t.name}${t.isCompleted ? " [Done]" : ""}`)
            .join(", ");
          lines.push(
            `  - ${m.name} (${mDone}/${mTotal} done)${
              remTopics.length > 0
                ? ` | Next remaining: ${remTopics.slice(0, 4).join(", ")}${remTopics.length > 4 ? ` (+${remTopics.length - 4} more)` : ""}`
                : mTotal > 0
                  ? " | Completed"
                  : ""
            }${mTotal > 0 && remTopics.length === 0 ? "" : mTotal > 0 ? ` | Topics: ${allTopicsPreview}${m.topics.length > 10 ? ", ..." : ""}` : ""}`,
          );
        }
      }
    }
    const overallPct =
      totalTopicsAll > 0 ? Math.round((totalDoneAll / totalTopicsAll) * 100) : 0;
    lines.splice(
      1,
      0,
      `Overall Progress: ${totalDoneAll}/${totalTopicsAll} topics completed (${overallPct}%) across ${subjects.length} subject(s)`,
    );
  }

  if (deadlines.length > 0) {
    lines.push("\n=== UPCOMING DEADLINES / EXAMS ===");
    for (const d of deadlines) {
      lines.push(
        `- [${d.deadlineType} | ${d.priority}] ${d.title}${d.subject ? ` (${d.subject.code || d.subject.name})` : ""} — Due: ${d.dueAt.toISOString().slice(0, 16)} (${d.status})`,
      );
    }
  }

  const notesInventory = allNotes.map((n) => ({
    id: n.id,
    title: n.title,
    fileName: n.fileName,
    subjectName: n.subject?.name || null,
    totalPages: countNotePageMarkers(n.extractedText),
    charCount: (n.extractedText || "").length,
  }));

  return {
    termId: activeTerm.id,
    snapshotText: lines.join("\n"),
    notesInventory,
  };
}

export async function buildCourseStudyContext(options: {
  userId: string;
  query: string;
  subjectId?: string | null;
  moduleId?: string | null;
  topicId?: string | null;
  maxMaterialChars?: number;
  strictQueryMatch?: boolean;
  skipPreloadExcerptsIfNotesExist?: boolean;
  disableAutoScope?: boolean;
}): Promise<CourseStudyContext> {
  const {
    userId,
    query,
    subjectId: reqSubjectId,
    moduleId: reqModuleId,
    topicId: reqTopicId,
    maxMaterialChars: explicitMaxMaterialChars,
    strictQueryMatch = false,
    skipPreloadExcerptsIfNotesExist = false,
    disableAutoScope = false,
  } = options;

  const activeTerm = await ensureActiveTerm(userId);
  const [subjects, allNotes, aiConfig] = await Promise.all([
    prisma.subject.findMany({
      where: { userId, termId: activeTerm.id },
      include: {
        modules: {
          orderBy: { order: "asc" },
          include: { topics: { orderBy: { order: "asc" } } },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.note.findMany({
      where: { userId, termId: activeTerm.id },
      include: { subject: { select: { id: true, name: true, code: true } } },
      orderBy: { uploadedAt: "desc" },
    }),
    getUserAiConfig(userId),
  ]);
  const maxMaterialChars =
    explicitMaxMaterialChars ??
    computeAiBudgets(aiConfig.contextWindow, aiConfig.model).tutorMaterialChars;

  // Resolve target topic/module/subject cleanly (explicit IDs take top priority)
  let activeSubject =
    (reqSubjectId ? subjects.find((s) => s.id === reqSubjectId) : undefined) ||
    null;
  let activeModule: (typeof subjects)[number]["modules"][number] | null = null;
  let activeTopic:
    | (typeof subjects)[number]["modules"][number]["topics"][number]
    | null = null;

  if (reqTopicId) {
    for (const s of subjects) {
      for (const m of s.modules) {
        const found = m.topics.find((t) => t.id === reqTopicId);
        if (found) {
          activeSubject = s;
          activeModule = m;
          activeTopic = found;
          break;
        }
      }
      if (activeTopic) break;
    }
  }

  if (!activeModule && reqModuleId) {
    for (const s of subjects) {
      const found = s.modules.find((m) => m.id === reqModuleId);
      if (found) {
        activeSubject = s;
        activeModule = found;
        break;
      }
    }
  }

  // Auto-detect subject/module/topic from query if not explicitly pinned (unless disableAutoScope is set)
  const queryTokens = tokenizeQuery(query);
  if (!disableAutoScope && !activeSubject && subjects.length > 0 && queryTokens.length > 0) {
    let bestSubScore = 0;
    for (const s of subjects) {
      let sc = 0;
      const sText = `${s.name} ${s.code || ""}`.toLowerCase();
      for (const tok of queryTokens) {
        if (sText.includes(tok)) sc += 15;
      }
      for (const m of s.modules) {
        const mText = m.name.toLowerCase();
        for (const tok of queryTokens) {
          if (mText.includes(tok)) sc += 8;
        }
        for (const t of m.topics) {
          const tText = t.name.toLowerCase();
          for (const tok of queryTokens) {
            if (tText.includes(tok)) sc += 5;
          }
        }
      }
      if (sc > bestSubScore) {
        bestSubScore = sc;
        activeSubject = s;
      }
    }
  }

  if (activeSubject && !activeModule && queryTokens.length > 0) {
    let bestModScore = 0;
    let bestDistinctModHits = 0;
    const explicitModMatch = query.match(/\bmodule\s*[-:#]?\s*(\d+)\b/i);
    const explicitModNum = explicitModMatch ? explicitModMatch[1] : null;

    for (const m of activeSubject.modules) {
      let sc = 0;
      const matchedModTokens = new Set<string>();
      const mWords = getWordSet(m.name);
      if (explicitModNum) {
        const modNum = extractModNumHint(m.name);
        if (modNum && modNum === explicitModNum) {
          sc += 30;
          matchedModTokens.add(`mod:${modNum}`);
        }
      }
      for (const tok of queryTokens) {
        if (mWords.has(tok)) {
          sc += 10;
          matchedModTokens.add(tok);
        }
      }
      for (const t of m.topics) {
        const tWords = getWordSet(t.name);
        for (const tok of queryTokens) {
          if (tWords.has(tok)) {
            sc += 6;
            matchedModTokens.add(tok);
          }
        }
      }
      const requiredScore = strictQueryMatch ? 14 : 6;
      const requiredHits = strictQueryMatch && queryTokens.length >= 2 ? 2 : 1;
      if (
        sc >= requiredScore &&
        matchedModTokens.size >= requiredHits &&
        (sc > bestModScore ||
          (sc === bestModScore && matchedModTokens.size > bestDistinctModHits))
      ) {
        bestModScore = sc;
        bestDistinctModHits = matchedModTokens.size;
        activeModule = m;
      }
    }
  }

  // Fallback if only 1 subject exists
  if (!disableAutoScope && !activeSubject && subjects.length === 1) {
    activeSubject = subjects[0];
  }

  // Build compact roadmap & syllabus strings (ONLY for active subject!)
  let moduleRoadmap = "";
  let prevTopic: { id: string; name: string; isCompleted: boolean } | null = null;
  let nextTopic: { id: string; name: string; isCompleted: boolean } | null = null;
  let topicMeta: CourseStudyContext["topic"] = null;

  if (activeModule) {
    const idx = activeTopic
      ? activeModule.topics.findIndex((t) => t.id === activeTopic!.id)
      : -1;
    if (idx !== -1 && activeTopic) {
      topicMeta = {
        id: activeTopic.id,
        name: activeTopic.name,
        isCompleted: activeTopic.isCompleted,
        order: activeTopic.order,
        index: idx,
        total: activeModule.topics.length,
        sourceNoteId: activeTopic.sourceNoteId,
        startPage: activeTopic.startPage,
        endPage: activeTopic.endPage,
      };
      if (idx > 0) {
        const p = activeModule.topics[idx - 1];
        prevTopic = { id: p.id, name: p.name, isCompleted: p.isCompleted };
      }
      if (idx + 1 < activeModule.topics.length) {
        const n = activeModule.topics[idx + 1];
        nextTopic = { id: n.id, name: n.name, isCompleted: n.isCompleted };
      }
    }

    moduleRoadmap = activeModule.topics
      .map((t, i) => {
        const status =
          activeTopic?.id === t.id
            ? "CURRENT"
            : t.isCompleted
              ? "Done"
              : "Remaining";
        return `${i + 1}. ${t.name} [${status}]`;
      })
      .join("\n");
  }

  const syllabusLines: string[] = [];
  if (activeSubject) {
    syllabusLines.push(
      `Subject: ${activeSubject.name}${activeSubject.code ? ` (${activeSubject.code})` : ""}`,
    );
    if (activeModule) {
      syllabusLines.push(`Module: ${activeModule.name}`);
      syllabusLines.push(moduleRoadmap || "(No topics in this module)");
    } else {
      for (const m of activeSubject.modules) {
        const done = m.topics.filter((t) => t.isCompleted).length;
        const rem = m.topics.filter((t) => !t.isCompleted).map((t) => t.name);
        syllabusLines.push(
          `• ${m.name} (${done}/${m.topics.length} done)${rem.length > 0 ? ` — Remaining: ${rem.slice(0, 8).join(", ")}` : ""}`,
        );
      }
    }
  } else if (subjects.length > 0) {
    syllabusLines.push(
      `Available Subjects: ${subjects.map((s) => s.name).join(", ")}`,
    );
  } else {
    syllabusLines.push("No subjects or syllabus created yet.");
  }

  // Filter candidate notes strictly to active subject & module
  const subjectScopedNotes = activeSubject
    ? allNotes.filter((n) => n.subjectId === activeSubject!.id)
    : allNotes;
  let candidateNotes = subjectScopedNotes;

  if (activeModule && candidateNotes.length > 1) {
    const targetModNum = extractModNumHint(activeModule.name);
    if (targetModNum) {
      const matchingOrUntagged = candidateNotes.filter((n) => {
        const nNum = extractModNumHint(`${n.title} ${n.fileName}`);
        return !nNum || nNum === targetModNum;
      });
      if (matchingOrUntagged.length > 0) {
        candidateNotes = matchingOrUntagged;
      }
    }
  }

  const openedNotes: CourseStudyContext["openedNotes"] = [];
  const excerptBlocks: string[] = [];
  const loadedTextMap = new Map<string, string>();
  const allowFastFallback = Boolean(aiConfig.fastModel?.trim());
  const deferToNoteTools =
    skipPreloadExcerptsIfNotesExist && subjectScopedNotes.length > 0;

  if (!deferToNoteTools) {
    const loadedNotes: Array<{
      note: (typeof candidateNotes)[number];
      text: string;
      score: number;
    }> = [];

    const targetModNum = activeModule ? extractModNumHint(activeModule.name) : null;
    const subjectWords = activeSubject
      ? getWordSet(`${activeSubject.name} ${activeSubject.code || ""}`)
      : new Set<string>();
    const effectiveQueryTokens = strictQueryMatch
      ? queryTokens.filter((t) => !subjectWords.has(t))
      : queryTokens;
    const searchTerms = activeTopic
      ? significantTokens(activeTopic.name)
      : effectiveQueryTokens;

    for (const n of candidateNotes.slice(0, 12)) {
      const text = await ensureNoteText(n);
      if (!text) continue;
      loadedTextMap.set(n.id, text);

      let score = 1;
      const header = `${n.title} ${n.fileName}`;
      const nModNum = extractModNumHint(header);
      if (targetModNum && nModNum === targetModNum) score += 60;

      if (activeTopic) {
        const normTopic = normalizePhrase(activeTopic.name);
        if (normTopic && normalizePhrase(text).includes(normTopic)) {
          score += 45;
        }
      }

      const headerLower = header.toLowerCase();
      const textLower = text.toLowerCase();
      for (const tok of searchTerms) {
        if (headerLower.includes(tok)) score += 10;
        if (textLower.includes(tok)) score += 4;
      }

      loadedNotes.push({ note: n, text, score });
    }

    loadedNotes.sort((a, b) => b.score - a.score);

    let remainingBudget = maxMaterialChars;

    if (activeTopic) {
      const nextTopicNames = activeModule
        ? activeModule.topics
          .slice((topicMeta?.index ?? 0) + 1)
          .map((t) => t.name)
        : [];
      const usedNoteIds = new Set<string>();

      // Fast exact-page lookup when startPage/endPage were captured during topic extraction
      if (activeTopic.startPage != null) {
        const targetNoteItem =
          (activeTopic.sourceNoteId
            ? loadedNotes.find((l) => l.note.id === activeTopic.sourceNoteId)
            : undefined) || loadedNotes[0];

        if (targetNoteItem) {
          const endP = activeTopic.endPage ?? activeTopic.startPage + 2;
          const pageExcerpt = extractPageRangeFromNote(
            targetNoteItem.text,
            activeTopic.startPage,
            endP,
            Math.min(remainingBudget, Math.round(maxMaterialChars * 0.72)),
          );
          if (pageExcerpt) {
            usedNoteIds.add(targetNoteItem.note.id);
            openedNotes.push({
              id: targetNoteItem.note.id,
              title: targetNoteItem.note.title,
              fileName: targetNoteItem.note.fileName,
              subjectName: targetNoteItem.note.subject?.name || null,
            });
            excerptBlocks.push(
              `[Source: ${targetNoteItem.note.title} (${targetNoteItem.note.fileName}) | Pages ${activeTopic.startPage}–${endP}]\n${pageExcerpt}`,
            );
            remainingBudget -= pageExcerpt.length;
          }
        }
      }

      // Pull primary or supplementary excerpts from remaining matching notes within budget
      for (const item of loadedNotes.slice(0, 3)) {
        if (usedNoteIds.has(item.note.id)) continue;
        if (remainingBudget < (excerptBlocks.length === 0 ? 500 : 2200)) break;
        const { excerpt, confidence } = await extractTopicSpanFromNote({
          userId,
          noteText: cleanPdfWhitespace(item.text),
          topicName: activeTopic.name,
          nextTopics: nextTopicNames,
          maxChars: Math.min(remainingBudget, Math.round(maxMaterialChars * 0.7)),
          allowFastModelFallback:
            allowFastFallback && excerptBlocks.length === 0,
        });

        const minConf = excerptBlocks.length === 0 ? 0 : 16;
        if (excerpt && (confidence > minConf || (excerptBlocks.length === 0 && confidence === 0))) {
          usedNoteIds.add(item.note.id);
          openedNotes.push({
            id: item.note.id,
            title: item.note.title,
            fileName: item.note.fileName,
            subjectName: item.note.subject?.name || null,
          });
          excerptBlocks.push(
            `[Source: ${item.note.title} (${item.note.fileName})]\n${excerpt}`,
          );
          remainingBudget -= excerpt.length;
        }
      }
    } else {
      const minNoteHits =
        strictQueryMatch && effectiveQueryTokens.length >= 2
          ? 2
          : strictQueryMatch && effectiveQueryTokens.length >= 1
            ? 1
            : 1;
      const minSegHits = strictQueryMatch && effectiveQueryTokens.length >= 2 ? 2 : 1;
      for (const item of loadedNotes.slice(0, 3)) {
        if (remainingBudget < 500) break;
        const { excerpt, score, distinctHits, bestSegmentHits } =
          extractQuerySpanFromNote(
            item.text,
            query,
            Math.min(remainingBudget, Math.round(maxMaterialChars * 0.55)),
            {
              minDistinctHits: strictQueryMatch ? minNoteHits : 0,
              minSegmentHits: strictQueryMatch ? minSegHits : 1,
              excludeTokens: strictQueryMatch ? subjectWords : undefined,
            },
          );
        if (
          excerpt &&
          (score > 0 || (!strictQueryMatch && excerptBlocks.length === 0)) &&
          (!strictQueryMatch ||
            (distinctHits >= minNoteHits && bestSegmentHits >= minSegHits) ||
            score >= 25)
        ) {
          openedNotes.push({
            id: item.note.id,
            title: item.note.title,
            fileName: item.note.fileName,
            subjectName: item.note.subject?.name || null,
          });
          excerptBlocks.push(
            `[Source: ${item.note.title} (${item.note.fileName})]\n${excerpt}`,
          );
          remainingBudget -= excerpt.length;
        }
      }
    }
  }

  const notesInventory = await Promise.all(
    subjectScopedNotes.slice(0, 15).map(async (n) => {
      const resolved =
        loadedTextMap.get(n.id) ??
        n.extractedText ??
        (await ensureNoteText(n)) ??
        "";
      return {
        id: n.id,
        title: n.title,
        fileName: n.fileName,
        subjectName: n.subject?.name || null,
        totalPages: countNotePageMarkers(resolved),
        charCount: resolved.length,
      };
    }),
  );

  return {
    termId: activeTerm.id,
    subject: activeSubject
      ? {
        id: activeSubject.id,
        name: activeSubject.name,
        code: activeSubject.code,
      }
      : null,
    module: activeModule
      ? {
        id: activeModule.id,
        name: activeModule.name,
        topics: activeModule.topics.map((t) => ({
          id: t.id,
          name: t.name,
          isCompleted: t.isCompleted,
          order: t.order,
        })),
      }
      : null,
    topic: topicMeta,
    prevTopic,
    nextTopic,
    moduleRoadmap,
    syllabusContext: syllabusLines.join("\n"),
    materialExcerpts: excerptBlocks.join("\n\n---\n\n"),
    notesInventory,
    openedNotes,
  };
}
