import {
  runLocalLlmChatRelay,
  type RelayChatMessage,
  type RelayToolDefinition,
} from "./local-llm-relay";
import type { AiApiFormat } from "./ai-protocol";
import { readSseStream, safeReadJsonResponse } from "./sse-client";

export interface RelayDirectivePayload {
  relay: true;
  commitAction: string;
  aiConfig: {
    baseUrl: string;
    apiFormat?: AiApiFormat;
    model: string;
    contextWindow: number;
    timeoutSeconds: number;
    temperature: number;
  };
  relayRequest: {
    messages: RelayChatMessage[];
    tools?: RelayToolDefinition[];
    termId?: string;
    subjectId?: string | null;
    think?: boolean;
    temperature?: number;
    topP?: number;
    presencePenalty?: number;
    repeatPenalty?: number;
    maxTokens?: number;
    maxThinkingChars?: number;
    maxToolRounds?: number;
    jsonMode?: boolean;
  };
  commitContext: Record<string, unknown>;
}

export async function postWithStreamOrRelay<TResult = Record<string, unknown>>(options: {
  url: string;
  body: Record<string, unknown>;
  signal?: AbortSignal;
  onProgress?: (message: string) => void;
  onToken?: (token: string) => void;
  onThinking?: (thinking: string) => void;
}): Promise<TResult> {
  const res = await fetch(options.url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: options.signal,
    body: JSON.stringify({
      ...options.body,
      stream: true,
      allowBrowserRelay: true,
    }),
  });

  const contentType = String(res.headers.get("content-type") || "").toLowerCase();

  if (res.ok && contentType.includes("text/event-stream")) {
    let donePayload: TResult | null = null;
    await readSseStream<Record<string, unknown>, TResult>(res, {
      onToken: (tok) => options.onToken?.(tok),
      onThinking: (th) => options.onThinking?.(th),
      onEvent: (eventName, data) => {
        if (eventName === "progress" && typeof data.message === "string") {
          options.onProgress?.(data.message);
        }
      },
      onDone: (data) => {
        donePayload = data;
      },
    });
    if (!donePayload) {
      throw new Error("Stream ended without a final response payload");
    }
    return donePayload;
  }

  const data = await safeReadJsonResponse<
    Record<string, unknown> & Partial<RelayDirectivePayload> & { error?: string }
  >(res);

  if (!res.ok) {
    throw new Error(data.error || `Request failed (HTTP ${res.status})`);
  }

  if (data.relay === true && data.aiConfig && data.relayRequest) {
    options.onProgress?.(
      `Running on your local LLM (${data.aiConfig.model}) via browser relay...`,
    );
    const relayRes = await runLocalLlmChatRelay({
      baseUrl: data.aiConfig.baseUrl,
      apiFormat: data.aiConfig.apiFormat,
      model: data.aiConfig.model,
      contextWindow: data.aiConfig.contextWindow,
      timeoutSeconds: data.aiConfig.timeoutSeconds,
      messages: data.relayRequest.messages,
      tools: data.relayRequest.tools,
      termId: data.relayRequest.termId,
      subjectId: data.relayRequest.subjectId,
      think: data.relayRequest.think,
      temperature: data.relayRequest.temperature ?? data.aiConfig.temperature,
      topP: data.relayRequest.topP,
      presencePenalty: data.relayRequest.presencePenalty,
      repeatPenalty: data.relayRequest.repeatPenalty,
      maxTokens: data.relayRequest.maxTokens,
      maxThinkingChars: data.relayRequest.maxThinkingChars,
      maxToolRounds: data.relayRequest.maxToolRounds,
      jsonMode: data.relayRequest.jsonMode,
      signal: options.signal,
      onToken: (tok) => options.onToken?.(tok),
      onThinking: (th) => options.onThinking?.(th),
      onToolProgress: (summary) => options.onProgress?.(summary),
    });

    options.onProgress?.("Validating and saving generated output...");
    const commitRes = await fetch(options.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: options.signal,
      body: JSON.stringify({
        ...(data.commitContext || {}),
        action: data.commitAction,
        rawContent: relayRes.content,
        model: relayRes.model,
      }),
    });

    const commitJson = await safeReadJsonResponse<TResult & { error?: string }>(
      commitRes,
    );
    if (!commitRes.ok) {
      throw new Error(
        commitJson.error || `Failed to save result (HTTP ${commitRes.status})`,
      );
    }
    return commitJson;
  }

  return data as TResult;
}
