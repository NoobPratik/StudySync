import { normalizeAiApiFormat, type AiApiFormat } from "./ai-protocol";

export interface AiPreset {
  id: string;
  name: string;
  apiFormat?: AiApiFormat;
  baseUrl: string;
  model: string;
  fastModel?: string | null;
  contextWindow: number;
  timeoutSeconds: number;
  temperature: number;
}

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
        apiFormat: normalizeAiApiFormat(
          typeof obj.apiFormat === "string" ? obj.apiFormat : "auto",
        ),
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
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function formatContextShort(tokens: number): string {
  if (tokens >= 1024) return `${Math.round(tokens / 1024)}K`;
  return String(tokens);
}
