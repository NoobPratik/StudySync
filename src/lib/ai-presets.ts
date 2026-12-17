export interface AiPreset {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  fastModel?: string | null;
  contextWindow: number;
  timeoutSeconds: number;
  temperature: number;
  isBuiltIn?: boolean;
  hint?: string;
}

export const BUILTIN_AI_PRESETS: AiPreset[] = [
  {
    id: "builtin-qwen4-local",
    name: "Qwen 4 35B-A3B (Local 64K)",
    baseUrl: "http://127.0.0.1:8000/v1",
    model: "qwen4-35b-a3b",
    fastModel: "",
    contextWindow: 65536,
    timeoutSeconds: 420,
    temperature: 0.4,
    isBuiltIn: true,
    hint: "Local OpenAI-compatible server (Colibri / vLLM / SGLang) with 64K context.",
  },
  {
    id: "builtin-qwen35-9b",
    name: "Qwen 3.5 9B (Ollama Local)",
    baseUrl: "http://localhost:11434/v1",
    model: "qwen3.5:9b",
    fastModel: "",
    contextWindow: 32768,
    timeoutSeconds: 300,
    temperature: 0.4,
    isBuiltIn: true,
    hint: "Ollama local daemon — fast 9B model for everyday studying.",
  },
  {
    id: "builtin-llamacpp-local",
    name: "llama.cpp 35B-A3B (Local 64K)",
    baseUrl: "http://127.0.0.1:8080/v1",
    model: "Qwen3.6-35B-A3B",
    fastModel: "",
    contextWindow: 65536,
    timeoutSeconds: 360,
    temperature: 0.4,
    isBuiltIn: true,
    hint: "llama-server with hybrid GPU+RAM MoE offloading.",
  },
  {
    id: "builtin-gemini",
    name: "Gemini 2.5 Flash (Cloud)",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.5-flash",
    fastModel: "gemini-2.5-flash-lite",
    contextWindow: 262144,
    timeoutSeconds: 90,
    temperature: 0.4,
    isBuiltIn: true,
    hint: "Google Gemini OpenAI-compatible API — preserves your saved Gemini API key.",
  },
  {
    id: "builtin-groq",
    name: "Groq Llama 3.3 70B",
    baseUrl: "https://api.groq.com/openai/v1",
    model: "llama-3.3-70b-versatile",
    fastModel: "llama-3.1-8b-instant",
    contextWindow: 131072,
    timeoutSeconds: 60,
    temperature: 0.4,
    isBuiltIn: true,
    hint: "Ultra-fast cloud inference at console.groq.com.",
  },
  {
    id: "builtin-openrouter",
    name: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "qwen/qwen3.6-plus:free",
    fastModel: "",
    contextWindow: 131072,
    timeoutSeconds: 120,
    temperature: 0.4,
    isBuiltIn: true,
    hint: "Cloud aggregator at openrouter.ai.",
  },
  {
    id: "builtin-openai",
    name: "OpenAI GPT-4o",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o",
    fastModel: "gpt-4o-mini",
    contextWindow: 131072,
    timeoutSeconds: 120,
    temperature: 0.4,
    isBuiltIn: true,
    hint: "OpenAI API — preserves your saved OpenAI API key.",
  },
];

export function getProviderKeyFromBaseUrl(baseUrl: string): string {
  const clean = (baseUrl || "").trim().toLowerCase();
  if (!clean) return "custom:default";
  if (clean.includes("generativelanguage.googleapis.com")) return "gemini";
  if (clean.includes("api.openai.com")) return "openai";
  if (clean.includes("api.groq.com")) return "groq";
  if (clean.includes("openrouter.ai")) return "openrouter";
  if (clean.includes("anthropic.com")) return "anthropic";
  try {
    const u = new URL(clean);
    const port = u.port ? `:${u.port}` : "";
    if (
      (u.hostname === "localhost" || u.hostname === "127.0.0.1") &&
      u.port === "11434"
    ) {
      return "ollama";
    }
    if (
      (u.hostname === "localhost" || u.hostname === "127.0.0.1") &&
      u.port === "8000"
    ) {
      return "local-8000";
    }
    if (
      (u.hostname === "localhost" || u.hostname === "127.0.0.1") &&
      u.port === "8080"
    ) {
      return "local-8080";
    }
    return `host:${u.hostname}${port}`;
  } catch {
    return `raw:${clean.replace(/\/+$/, "")}`;
  }
}

export function isCloudProviderUrl(baseUrl: string): boolean {
  const clean = (baseUrl || "").trim().toLowerCase();
  if (!clean) return false;
  return !(
    clean.includes("localhost") ||
    clean.includes("127.0.0.1") ||
    clean.includes("0.0.0.0") ||
    clean.includes("192.168.") ||
    clean.includes("10.")
  );
}

export function maskApiKey(key?: string | null): string {
  const clean = (key || "").trim();
  if (!clean) return "";
  if (clean.length <= 8) return "••••••••";
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

export function parseProviderApiKeys(
  raw?: string | null,
): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string" && v.trim()) {
        out[k] = v.trim();
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function parseSavedPresets(raw?: string | null): AiPreset[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: AiPreset[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      if (
        typeof obj.id !== "string" ||
        typeof obj.name !== "string" ||
        typeof obj.baseUrl !== "string" ||
        typeof obj.model !== "string"
      ) {
        continue;
      }
      out.push({
        id: obj.id,
        name: obj.name.slice(0, 60),
        baseUrl: obj.baseUrl.replace(/\/+$/, ""),
        model: obj.model,
        fastModel: typeof obj.fastModel === "string" ? obj.fastModel : "",
        contextWindow: Math.max(
          4096,
          Math.min(2097152, Number(obj.contextWindow) || 32768),
        ),
        timeoutSeconds: Math.max(
          30,
          Math.min(900, Number(obj.timeoutSeconds) || 300),
        ),
        temperature: Math.max(
          0,
          Math.min(2, Number(obj.temperature ?? 0.4)),
        ),
        isBuiltIn: false,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function parseHiddenBuiltinPresets(raw?: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0)),
    );
  } catch {
    return [];
  }
}

export function formatContextShort(tokens: number): string {
  if (tokens >= 1024) return `${Math.round(tokens / 1024)}K`;
  return String(tokens);
}
