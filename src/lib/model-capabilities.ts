export type ModelTierClass = "compact" | "medium" | "large";

export interface ModelMetadata {
  contextWindow?: number;
  parameterSize?: string;
  parameterBillions?: number;
  family?: string;
  capabilities?: string[];
}

export interface ModelCapabilityProfile {
  modelName: string;
  tierClass: ModelTierClass;
  parameterBillions: number | null;
  parameterSizeLabel: string | null;
  contextWindow: number;
  supportsTools: boolean;
  supportsThinking: boolean;
  maxOutputTokensCap: number;
  maxThinkingCharsCap: number;
  maxToolRoundsCap: number;
  recommendedMindmapNodes: number;
  recommendedExamQuestionsCap: number;
}

export interface DynamicAiBudgets {
  contextWindow: number;
  scale: number;
  tutorMaterialChars: number;
  tutorHistoryChars: number;
  tutorHistoryMaxMessages: number;
  assignmentMaterialChars: number;
  flashcardNotesChars: number;
  mockExamNotesChars: number;
  mockExamSampleChars: number;
  extractChunkChars: number;
  extractMaxChunks: number;
  whatsappChars: number;
  maxThinkingChars: number;
  outputScale: number;
  maxToolRounds: number;
  profile: ModelCapabilityProfile;
}

function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(v)));
}

export function parseParameterBillions(raw?: string | null): number | null {
  if (!raw) return null;
  const text = raw.trim().toLowerCase();
  // Match e.g. "4b", "3.5b", "12b", "35b-a3b", ":9b", "-70b"
  const bMatch = text.match(/(?:^|[^a-z0-9.])(\d+(?:\.\d+)?)\s*b(?:[^a-z]|$)/i);
  if (bMatch) {
    const num = Number(bMatch[1]);
    if (Number.isFinite(num) && num > 0 && num <= 2000) return num;
  }
  const mMatch = text.match(/(?:^|[^a-z0-9.])(\d+(?:\.\d+)?)\s*m(?:[^a-z]|$)/i);
  if (mMatch) {
    const num = Number(mMatch[1]);
    if (Number.isFinite(num) && num > 0) return Number((num / 1000).toFixed(2));
  }
  return null;
}

export function inferDefaultContextWindowFromModel(modelName: string): number {
  const lower = (modelName || "").toLowerCase();
  if (!lower) return 32768;
  if (/gemini-2|gemini-1\.5|gemini-2\.5|claude|gpt-4o|gpt-4\.1|gpt-5|o1|o3|o4/.test(lower)) {
    return 131072;
  }
  if (/qwen3|qwen4|qwen2\.5|llama-3\.[123]|llama3\.[123]|gemma3|mistral-nemo|deepseek/.test(lower)) {
    return 32768;
  }
  if (/gemma2|phi-3|llama3(?!\.)|mistral:7b/.test(lower)) {
    return 8192;
  }
  return 32768;
}

export function parseOllamaShowResponse(
  showJson: Record<string, unknown> | null | undefined,
): ModelMetadata {
  if (!showJson || typeof showJson !== "object") return {};

  const details = (showJson.details && typeof showJson.details === "object"
    ? showJson.details
    : {}) as Record<string, unknown>;
  const modelInfo = (showJson.model_info && typeof showJson.model_info === "object"
    ? showJson.model_info
    : {}) as Record<string, unknown>;

  let contextWindow: number | undefined;
  for (const [key, val] of Object.entries(modelInfo)) {
    if (key.endsWith(".context_length") && typeof val === "number" && val >= 2048) {
      contextWindow = val;
      break;
    }
  }

  const parameterSize =
    typeof details.parameter_size === "string" && details.parameter_size.trim()
      ? details.parameter_size.trim()
      : undefined;
  const parameterBillions = parseParameterBillions(parameterSize) ?? undefined;
  const family =
    typeof details.family === "string" && details.family.trim()
      ? details.family.trim()
      : undefined;
  const capabilities = Array.isArray(showJson.capabilities)
    ? showJson.capabilities.filter((c): c is string => typeof c === "string")
    : undefined;

  return {
    ...(contextWindow ? { contextWindow } : {}),
    ...(parameterSize ? { parameterSize } : {}),
    ...(parameterBillions ? { parameterBillions } : {}),
    ...(family ? { family } : {}),
    ...(capabilities && capabilities.length > 0 ? { capabilities } : {}),
  };
}

export function resolveModelProfile(
  modelName = "",
  configuredContextWindow?: number | null,
  meta?: ModelMetadata | null,
): ModelCapabilityProfile {
  const cleanName = (modelName || "").trim();
  const lower = cleanName.toLowerCase();

  const paramB =
    meta?.parameterBillions ??
    parseParameterBillions(meta?.parameterSize) ??
    parseParameterBillions(cleanName);

  const isKnownCloudLarge =
    /gpt-4|gpt-5|o1|o3|o4|claude|gemini|grok|sonar|command-r|70b|72b|120b|405b|671b/.test(
      lower,
    ) && !/mini|nano|lite|8b|7b|4b|3b|2b|1b/.test(lower);

  let tierClass: ModelTierClass = "large";
  if (paramB !== null) {
    if (paramB <= 8) tierClass = "compact";
    else if (paramB <= 24) tierClass = "medium";
    else tierClass = "large";
  } else if (!isKnownCloudLarge) {
    if (/mini|nano|lite|flash-lite|haiku/.test(lower)) tierClass = "medium";
    else if (cleanName) tierClass = "medium";
  }

  const rawCtx =
    configuredContextWindow && configuredContextWindow >= 2048
      ? configuredContextWindow
      : meta?.contextWindow && meta.contextWindow >= 2048
        ? meta.contextWindow
        : inferDefaultContextWindowFromModel(cleanName);

  const contextWindow = clampNum(rawCtx, 4096, 2097152);

  let supportsTools = true;
  if (meta?.capabilities && meta.capabilities.length > 0) {
    supportsTools = meta.capabilities.includes("tools");
  } else if (/gemma2\b|gemma:2b|gemma:7b|phi-2|tinyllama/.test(lower)) {
    supportsTools = false;
  } else if (paramB !== null && paramB < 3) {
    supportsTools = false;
  }

  let supportsThinking = false;
  if (meta?.capabilities && meta.capabilities.length > 0) {
    supportsThinking = meta.capabilities.includes("thinking");
  } else if (/qwen3|qwen4|deepseek-r1|qwq|thinking|o1|o3|o4|gemini-2\.5/.test(lower)) {
    supportsThinking = true;
  }

  const ctxRatio = Math.min(1.5, Math.max(0.45, contextWindow / 32768));

  const maxOutputTokensCap =
    tierClass === "compact"
      ? clampNum(1800 * Math.min(1.15, ctxRatio), 900, 2200)
      : tierClass === "medium"
        ? clampNum(3000 * Math.min(1.25, ctxRatio), 1400, 3800)
        : clampNum(4600 * Math.min(1.4, ctxRatio), 2000, 6500);

  const maxThinkingCharsCap =
    tierClass === "compact"
      ? 6000
      : tierClass === "medium"
        ? 14000
        : 32000;

  const maxToolRoundsCap =
    !supportsTools
      ? 0
      : tierClass === "compact"
        ? 2
        : tierClass === "medium"
          ? 3
          : 4;

  const recommendedMindmapNodes =
    tierClass === "compact"
      ? contextWindow <= 8192
        ? 12
        : 15
      : tierClass === "medium"
        ? 20
        : 28;

  const recommendedExamQuestionsCap =
    tierClass === "compact" ? 8 : tierClass === "medium" ? 12 : 18;

  return {
    modelName: cleanName || "default",
    tierClass,
    parameterBillions: paramB,
    parameterSizeLabel:
      meta?.parameterSize || (paramB !== null ? `${paramB}B` : null),
    contextWindow,
    supportsTools,
    supportsThinking,
    maxOutputTokensCap,
    maxThinkingCharsCap,
    maxToolRoundsCap,
    recommendedMindmapNodes,
    recommendedExamQuestionsCap,
  };
}

/**
 * Scales all context, chunking, and generation token budgets dynamically
 * based on both the model's contextWindow AND its capability/size tier
 * (e.g. 4B compact vs 12B medium vs 35B/cloud large).
 */
export function computeDynamicAiBudgets(
  contextWindow = 32768,
  modelName = "",
  meta?: ModelMetadata | null,
): DynamicAiBudgets {
  const profile = resolveModelProfile(modelName, contextWindow, meta);
  const safeWindow = profile.contextWindow;
  const rawScale = safeWindow / 32768;

  const tierContextMultiplier =
    profile.tierClass === "compact"
      ? 0.65
      : profile.tierClass === "medium"
        ? 0.85
        : 1.0;

  const effectiveScale = rawScale * tierContextMultiplier;
  const rawOutputScale = Math.min(2.0, Math.max(0.55, Math.sqrt(rawScale)));
  const tierOutputMultiplier =
    profile.tierClass === "compact"
      ? 0.68
      : profile.tierClass === "medium"
        ? 0.88
        : 1.0;

  return {
    contextWindow: safeWindow,
    scale: rawScale,
    tutorMaterialChars: clampNum(12000 * effectiveScale, 3200, 48000),
    tutorHistoryChars: clampNum(18000 * effectiveScale, 4000, 72000),
    tutorHistoryMaxMessages: clampNum(24 * Math.min(rawScale, 2.5), 8, 60),
    assignmentMaterialChars: clampNum(12000 * effectiveScale, 3200, 48000),
    flashcardNotesChars: clampNum(9000 * effectiveScale, 2800, 36000),
    mockExamNotesChars: clampNum(11000 * effectiveScale, 3000, 40000),
    mockExamSampleChars: clampNum(9000 * effectiveScale, 2400, 36000),
    extractChunkChars: clampNum(6200 * Math.min(effectiveScale, 2.2), 2600, 15500),
    extractMaxChunks: clampNum(8 / Math.min(Math.max(effectiveScale, 0.5), 1.5), 4, 12),
    whatsappChars: clampNum(14000 * Math.min(effectiveScale, 2.5), 4000, 42000),
    maxThinkingChars: clampNum(
      20000 * Math.min(rawScale, 2.5),
      4000,
      profile.maxThinkingCharsCap,
    ),
    outputScale: Number(
      Math.min(1.8, Math.max(0.5, rawOutputScale * tierOutputMultiplier)).toFixed(2),
    ),
    maxToolRounds: profile.maxToolRoundsCap,
    profile,
  };
}

export function scaleTokensForProfile(
  requestedMaxTokens: number | undefined,
  budgets: DynamicAiBudgets,
): number | undefined {
  if (!requestedMaxTokens) return undefined;
  const scaled = Math.round(requestedMaxTokens * budgets.outputScale);
  return Math.max(128, Math.min(budgets.profile.maxOutputTokensCap, scaled));
}

export function containsRawToolCallMarkup(text: string): boolean {
  if (!text) return false;
  return /<\/?tool_call\b|<function\s*=/i.test(text);
}

export function stripRawToolCallMarkup(text: string): string {
  if (!text) return "";
  return text
    .replace(/<tool_call\b[^>]*>[\s\S]*?<\/tool_call>/gi, "")
    .replace(/<function\s*=\s*["']?[a-zA-Z0-9_.-]+["']?\s*>[\s\S]*?<\/function>/gi, "")
    .replace(/<\/?tool_call\b[^>]*>/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface ExtractedInlineToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

function parseXmlToolParamValue(raw: string): unknown {
  const val = raw.trim();
  if (val === "true") return true;
  if (val === "false") return false;
  if (val === "null") return null;
  if (val.startsWith("[") || val.startsWith("{")) {
    try {
      return JSON.parse(val);
    } catch {
      return val;
    }
  }
  return val;
}

function parseXmlToolCalls(
  cand: string,
  round: number,
  startIndex: number,
  allowedToolNames: Set<string>,
): ExtractedInlineToolCall[] {
  const out: ExtractedInlineToolCall[] = [];
  const fnMatches = Array.from(
    cand.matchAll(
      /<function\s*=\s*["']?([a-zA-Z0-9_.-]+)["']?\s*>([\s\S]*?)<\/function>/gi,
    ),
  );
  for (const fnMatch of fnMatches) {
    const name = fnMatch[1]?.trim() || "";
    if (!name || !allowedToolNames.has(name)) continue;

    const body = fnMatch[2] || "";
    const params: Record<string, unknown> = {};
    const paramMatches = Array.from(
      body.matchAll(
        /<parameter\s*=\s*["']?([a-zA-Z0-9_.-]+)["']?\s*>([\s\S]*?)<\/parameter>/gi,
      ),
    );
    for (const pm of paramMatches) {
      const key = pm[1]?.trim();
      if (!key) continue;
      params[key] = parseXmlToolParamValue(pm[2] ?? "");
    }

    out.push({
      id: `inline_call_${round}_${startIndex + out.length}`,
      type: "function",
      function: { name, arguments: JSON.stringify(params) },
    });
  }
  return out;
}

/**
 * Fallback detector for local/GGUF models (e.g. llama.cpp / Qwen) that emit
 * tool calls as JSON text (e.g. {"id":"tool_use","name":"...","input":{...}})
 * or Qwen XML (<tool_call><function=name><parameter=k>v</parameter></function></tool_call>)
 * in message.content instead of native OpenAI tool_calls.
 */
export function extractInlineToolCallsFromText(
  rawText: string,
  round: number,
  allowedToolNames: Set<string>,
): ExtractedInlineToolCall[] {
  const trimmed = (rawText || "").trim();
  if (!trimmed || allowedToolNames.size === 0) return [];

  const candidates: string[] = [];
  const tagMatches = Array.from(
    trimmed.matchAll(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi),
  );
  if (tagMatches.length > 0) {
    for (const m of tagMatches) {
      if (m[1]?.trim()) candidates.push(m[1].trim());
    }
  } else if (/<function\s*=/i.test(trimmed) && /<\/function>/i.test(trimmed)) {
    candidates.push(trimmed);
  } else {
    const unfenced = trimmed
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    if (unfenced.startsWith("{") || unfenced.startsWith("[")) {
      candidates.push(unfenced);
    }
  }

  const out: ExtractedInlineToolCall[] = [];
  const pushIfTool = (obj: unknown) => {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return;
    const rec = obj as Record<string, unknown>;
    const fnObj =
      rec.function && typeof rec.function === "object"
        ? (rec.function as Record<string, unknown>)
        : null;
    const name =
      typeof fnObj?.name === "string"
        ? fnObj.name.trim()
        : typeof rec.name === "string"
          ? rec.name.trim()
          : "";
    if (!name || !allowedToolNames.has(name)) return;

    const rawArgs =
      fnObj?.arguments ??
      rec.arguments ??
      rec.input ??
      rec.parameters ??
      rec.params;
    if (rawArgs === undefined && rec.id !== "tool_use") return;

    const argsStr =
      typeof rawArgs === "string"
        ? rawArgs
        : JSON.stringify(rawArgs && typeof rawArgs === "object" ? rawArgs : {});

    out.push({
      id: `inline_call_${round}_${out.length}`,
      type: "function",
      function: { name, arguments: argsStr },
    });
  };

  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) pushIfTool(item);
      } else {
        pushIfTool(parsed);
      }
    } catch {
      const xmlCalls = parseXmlToolCalls(cand, round, out.length, allowedToolNames);
      if (xmlCalls.length > 0) {
        out.push(...xmlCalls);
      }
    }
  }

  return out;
}
