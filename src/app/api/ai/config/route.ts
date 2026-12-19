import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";
import { callAiChat, getUserAiConfig } from "@/lib/ai";
import { AI_PROMPTS } from "@/lib/ai-prompts";
import {
  parseOllamaShowResponse,
  type ModelMetadata,
} from "@/lib/model-capabilities";
import {
  getProviderKeyFromBaseUrl,
  isCloudProviderUrl,
  maskApiKey,
  parseProviderApiKeys,
  parseSavedPresets,
  type AiPreset,
} from "@/lib/ai-presets";
import {
  buildAiModelsHeaders,
  buildModelsEndpointUrls,
  extractModelsFromApiResponse,
  getOllamaRootUrlFromBase,
  normalizeAiApiFormat,
  resolveEffectiveApiFormat,
  sanitizeAiBaseUrl,
  type AiApiFormat,
} from "@/lib/ai-protocol";

const apiFormatSchema = z
  .enum(["auto", "openai", "openai_responses", "anthropic", "gemini", "ollama"])
  .optional()
  .default("auto");

const updateAiConfigSchema = z
  .object({
    aiEnabled: z.boolean().optional().default(true),
    apiFormat: apiFormatSchema,
    baseUrl: z.string().max(500).optional().default(""),
    apiKey: z.string().max(300).optional().nullable(),
    clearApiKey: z.boolean().optional().default(false),
    activePresetId: z.string().max(120).optional().nullable(),
    model: z.string().max(160).optional().default(""),
    fastModel: z.string().max(160).optional().nullable(),
    contextWindow: z.number().int().min(4096).max(2097152).default(32768),
    timeoutSeconds: z.number().int().min(30).max(900).default(300),
    customInstructions: z.string().max(2000).optional().nullable(),
    temperature: z.number().min(0).max(2).default(0.4),
    debugMode: z.boolean().default(false),
  })
  .superRefine((data, ctx) => {
    const cleanUrl = sanitizeAiBaseUrl(data.baseUrl || "");
    if (data.aiEnabled) {
      if (!cleanUrl) {
        ctx.addIssue({
          code: "custom",
          path: ["baseUrl"],
          message: "API Base URL is required when AI is enabled",
        });
      } else {
        try {
          const parsed = new URL(cleanUrl);
          if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
            ctx.addIssue({
              code: "custom",
              path: ["baseUrl"],
              message: "API Base URL must start with http:// or https://",
            });
          }
        } catch {
          ctx.addIssue({
            code: "custom",
            path: ["baseUrl"],
            message: "Enter a valid API Base URL (http:// or https://)",
          });
        }
      }
      if (!data.model.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["model"],
          message: "Primary model name is required when AI is enabled",
        });
      }
    }
  });

const presetPayloadSchema = z.object({
  id: z.string().max(120).optional(),
  name: z.string().min(1, "Preset name is required").max(60),
  apiFormat: apiFormatSchema,
  baseUrl: z.string().url("Valid Base URL is required"),
  model: z.string().min(1, "Model is required").max(160),
  fastModel: z.string().max(160).optional().nullable(),
  contextWindow: z.number().int().min(4096).max(2097152).default(32768),
  timeoutSeconds: z.number().int().min(30).max(900).default(300),
  temperature: z.number().min(0).max(2).default(0.4),
  apiKey: z.string().max(300).optional().nullable(),
  activate: z.boolean().optional().default(false),
});

function buildProviderKeyStatus(vault: Record<string, string>) {
  const status: Record<string, { hasKey: boolean; maskedKey: string }> = {};
  for (const [key, val] of Object.entries(vault)) {
    if (val) {
      status[key] = { hasKey: true, maskedKey: maskApiKey(val) };
    }
  }
  return status;
}

function serializeConfigResponse(params: {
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
}) {
  return {
    config: {
      aiEnabled: params.aiEnabled,
      apiFormat: params.apiFormat,
      baseUrl: params.baseUrl,
      hasApiKey: Boolean(params.apiKey),
      maskedApiKey: maskApiKey(params.apiKey),
      model: params.model,
      fastModel: params.fastModel || "",
      contextWindow: params.contextWindow,
      timeoutSeconds: params.timeoutSeconds,
      customInstructions: params.customInstructions || "",
      temperature: params.temperature,
      debugMode: params.debugMode,
      activePresetId: params.activePresetId,
      savedPresets: params.savedPresets,
      providerKeyStatus: buildProviderKeyStatus(params.providerApiKeys),
    },
  };
}

export async function GET() {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const cfg = await getUserAiConfig(user.id);
  return NextResponse.json(serializeConfigResponse(cfg));
}

export async function PUT(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const parsed = updateAiConfigSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid AI config" },
        { status: 400 },
      );
    }

    const d = parsed.data;
    const cleanBaseUrl = sanitizeAiBaseUrl(d.baseUrl || "");
    const providerKey = getProviderKeyFromBaseUrl(cleanBaseUrl);

    const existing = await prisma.aiConfig.findUnique({
      where: { userId: user.id },
    });

    const vault = parseProviderApiKeys(existing?.providerApiKeys);
    if (existing?.apiKey && existing.baseUrl) {
      const prevKey = getProviderKeyFromBaseUrl(existing.baseUrl);
      if (!vault[prevKey]) vault[prevKey] = existing.apiKey;
    }

    let nextApiKey: string | null = null;
    if (d.clearApiKey) {
      delete vault[providerKey];
      nextApiKey = null;
    } else if (typeof d.apiKey === "string" && d.apiKey.trim() !== "") {
      nextApiKey = d.apiKey.trim();
      vault[providerKey] = nextApiKey;
    } else {
      nextApiKey = vault[providerKey] ?? null;
    }

    const saved = await prisma.aiConfig.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        aiEnabled: d.aiEnabled,
        apiFormat: d.apiFormat,
        baseUrl: cleanBaseUrl,
        apiKey: nextApiKey,
        providerApiKeys: JSON.stringify(vault),
        activePresetId: d.activePresetId ?? null,
        model: d.model.trim(),
        fastModel: d.fastModel?.trim() || null,
        contextWindow: d.contextWindow,
        timeoutSeconds: d.timeoutSeconds,
        customInstructions: d.customInstructions?.trim() || null,
        temperature: d.temperature,
        debugMode: d.debugMode,
      },
      update: {
        aiEnabled: d.aiEnabled,
        apiFormat: d.apiFormat,
        baseUrl: cleanBaseUrl,
        apiKey: nextApiKey,
        providerApiKeys: JSON.stringify(vault),
        ...(d.activePresetId !== undefined
          ? { activePresetId: d.activePresetId }
          : {}),
        model: d.model.trim(),
        fastModel: d.fastModel?.trim() || null,
        contextWindow: d.contextWindow,
        timeoutSeconds: d.timeoutSeconds,
        customInstructions: d.customInstructions?.trim() || null,
        temperature: d.temperature,
        debugMode: d.debugMode,
      },
    });

    return NextResponse.json(
      serializeConfigResponse({
        aiEnabled: saved.aiEnabled,
        apiFormat: normalizeAiApiFormat(saved.apiFormat),
        baseUrl: saved.baseUrl,
        apiKey: saved.apiKey,
        providerApiKeys: vault,
        savedPresets: parseSavedPresets(saved.savedPresets),
        activePresetId: saved.activePresetId,
        model: saved.model,
        fastModel: saved.fastModel,
        contextWindow: saved.contextWindow,
        timeoutSeconds: saved.timeoutSeconds,
        customInstructions: saved.customInstructions,
        temperature: saved.temperature,
        debugMode: saved.debugMode,
      }),
    );
  } catch {
    return NextResponse.json(
      { error: "Failed to save AI configuration" },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const action = body.action as string | undefined;

    if (action === "save_preset") {
      const parsed = presetPayloadSchema.safeParse(body.preset ?? body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Invalid preset" },
          { status: 400 },
        );
      }
      const p = parsed.data;
      const cleanBaseUrl = sanitizeAiBaseUrl(p.baseUrl);
      const existing = await prisma.aiConfig.findUnique({
        where: { userId: user.id },
      });
      const vault = parseProviderApiKeys(existing?.providerApiKeys);
      if (existing?.apiKey && existing.baseUrl) {
        const prevKey = getProviderKeyFromBaseUrl(existing.baseUrl);
        if (!vault[prevKey]) vault[prevKey] = existing.apiKey;
      }
      const providerKey = getProviderKeyFromBaseUrl(cleanBaseUrl);
      if (typeof p.apiKey === "string" && p.apiKey.trim()) {
        vault[providerKey] = p.apiKey.trim();
      }

      const presets = parseSavedPresets(existing?.savedPresets);
      const presetId =
        p.id && !p.id.startsWith("builtin-")
          ? p.id
          : `custom-${Date.now().toString(36)}`;
      const nextPreset: AiPreset = {
        id: presetId,
        name: p.name.trim(),
        apiFormat: p.apiFormat,
        baseUrl: cleanBaseUrl,
        model: p.model.trim(),
        fastModel: p.fastModel?.trim() || "",
        contextWindow: p.contextWindow,
        timeoutSeconds: p.timeoutSeconds,
        temperature: p.temperature,
      };
      const idx = presets.findIndex((item) => item.id === presetId);
      if (idx >= 0) presets[idx] = nextPreset;
      else presets.unshift(nextPreset);

      const restoredKey = vault[providerKey] ?? null;
      const saved = await prisma.aiConfig.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
          apiFormat: p.apiFormat,
          baseUrl: cleanBaseUrl,
          apiKey: restoredKey,
          providerApiKeys: JSON.stringify(vault),
          savedPresets: JSON.stringify(presets),
          activePresetId: p.activate ? nextPreset.id : null,
          model: nextPreset.model,
          fastModel: nextPreset.fastModel || null,
          contextWindow: nextPreset.contextWindow,
          timeoutSeconds: nextPreset.timeoutSeconds,
          temperature: nextPreset.temperature,
        },
        update: {
          providerApiKeys: JSON.stringify(vault),
          savedPresets: JSON.stringify(presets),
          ...(p.activate
            ? {
                apiFormat: p.apiFormat,
                baseUrl: cleanBaseUrl,
                apiKey: restoredKey,
                activePresetId: nextPreset.id,
                model: nextPreset.model,
                fastModel: nextPreset.fastModel || null,
                contextWindow: nextPreset.contextWindow,
                timeoutSeconds: nextPreset.timeoutSeconds,
                temperature: nextPreset.temperature,
              }
            : {}),
        },
      });

      return NextResponse.json({
        preset: nextPreset,
        ...serializeConfigResponse({
          aiEnabled: saved.aiEnabled,
          apiFormat: normalizeAiApiFormat(saved.apiFormat),
          baseUrl: saved.baseUrl,
          apiKey: saved.apiKey,
          providerApiKeys: vault,
          savedPresets: presets,
          activePresetId: saved.activePresetId,
          model: saved.model,
          fastModel: saved.fastModel,
          contextWindow: saved.contextWindow,
          timeoutSeconds: saved.timeoutSeconds,
          customInstructions: saved.customInstructions,
          temperature: saved.temperature,
          debugMode: saved.debugMode,
        }),
      });
    }

    if (action === "delete_preset") {
      const presetId = typeof body.presetId === "string" ? body.presetId : "";
      const existing = await prisma.aiConfig.findUnique({
        where: { userId: user.id },
      });
      if (!existing) {
        return NextResponse.json({ error: "Config not found" }, { status: 404 });
      }
      const presets = parseSavedPresets(existing.savedPresets).filter(
        (p) => p.id !== presetId,
      );
      const saved = await prisma.aiConfig.update({
        where: { userId: user.id },
        data: {
          savedPresets: JSON.stringify(presets),
          ...(existing.activePresetId === presetId
            ? { activePresetId: null }
            : {}),
        },
      });
      const vault = parseProviderApiKeys(saved.providerApiKeys);
      return NextResponse.json(
        serializeConfigResponse({
          aiEnabled: saved.aiEnabled,
          apiFormat: normalizeAiApiFormat(saved.apiFormat),
          baseUrl: saved.baseUrl,
          apiKey: saved.apiKey,
          providerApiKeys: vault,
          savedPresets: presets,
          activePresetId: saved.activePresetId,
          model: saved.model,
          fastModel: saved.fastModel,
          contextWindow: saved.contextWindow,
          timeoutSeconds: saved.timeoutSeconds,
          customInstructions: saved.customInstructions,
          temperature: saved.temperature,
          debugMode: saved.debugMode,
        }),
      );
    }

    if (action === "apply_preset") {
      const presetId = typeof body.presetId === "string" ? body.presetId : "";
      const existing = await prisma.aiConfig.findUnique({
        where: { userId: user.id },
      });
      const savedPresets = parseSavedPresets(existing?.savedPresets);
      const targetPreset = savedPresets.find((p) => p.id === presetId);

      if (!targetPreset) {
        return NextResponse.json({ error: "Preset not found" }, { status: 404 });
      }

      const vault = parseProviderApiKeys(existing?.providerApiKeys);
      if (existing?.apiKey && existing.baseUrl) {
        const prevKey = getProviderKeyFromBaseUrl(existing.baseUrl);
        if (!vault[prevKey]) vault[prevKey] = existing.apiKey;
      }

      const cleanBaseUrl = sanitizeAiBaseUrl(targetPreset.baseUrl);
      const targetFormat = normalizeAiApiFormat(targetPreset.apiFormat);
      const providerKey = getProviderKeyFromBaseUrl(cleanBaseUrl);
      const restoredKey = vault[providerKey] ?? null;

      const saved = await prisma.aiConfig.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
          apiFormat: targetFormat,
          baseUrl: cleanBaseUrl,
          apiKey: restoredKey,
          providerApiKeys: JSON.stringify(vault),
          savedPresets: JSON.stringify(savedPresets),
          activePresetId: targetPreset.id,
          model: targetPreset.model,
          fastModel: targetPreset.fastModel?.trim() || null,
          contextWindow: targetPreset.contextWindow,
          timeoutSeconds: targetPreset.timeoutSeconds,
          temperature: targetPreset.temperature,
        },
        update: {
          apiFormat: targetFormat,
          baseUrl: cleanBaseUrl,
          apiKey: restoredKey,
          providerApiKeys: JSON.stringify(vault),
          activePresetId: targetPreset.id,
          model: targetPreset.model,
          fastModel: targetPreset.fastModel?.trim() || null,
          contextWindow: targetPreset.contextWindow,
          timeoutSeconds: targetPreset.timeoutSeconds,
          temperature: targetPreset.temperature,
        },
      });

      const needsApiKey = isCloudProviderUrl(cleanBaseUrl) && !restoredKey;

      return NextResponse.json({
        preset: targetPreset,
        needsApiKey,
        ...serializeConfigResponse({
          aiEnabled: saved.aiEnabled,
          apiFormat: normalizeAiApiFormat(saved.apiFormat),
          baseUrl: saved.baseUrl,
          apiKey: saved.apiKey,
          providerApiKeys: vault,
          savedPresets,
          activePresetId: saved.activePresetId,
          model: saved.model,
          fastModel: saved.fastModel,
          contextWindow: saved.contextWindow,
          timeoutSeconds: saved.timeoutSeconds,
          customInstructions: saved.customInstructions,
          temperature: saved.temperature,
          debugMode: saved.debugMode,
        }),
      });
    }

    if (action === "list_models") {
      const cfg = await getUserAiConfig(user.id);
      const rawBaseUrl =
        typeof body.baseUrl === "string" && body.baseUrl.trim()
          ? body.baseUrl.trim()
          : cfg.baseUrl;
      const baseUrl = sanitizeAiBaseUrl(rawBaseUrl);
      if (!baseUrl) {
        return NextResponse.json(
          { error: "Enter an API Base URL first." },
          { status: 400 },
        );
      }

      const requestedFormat =
        typeof body.apiFormat === "string" ? body.apiFormat : cfg.apiFormat;
      const effectiveFormat = resolveEffectiveApiFormat(baseUrl, requestedFormat);
      const providerKey = getProviderKeyFromBaseUrl(baseUrl);
      const apiKey =
        typeof body.apiKey === "string" && body.apiKey.trim()
          ? body.apiKey.trim()
          : cfg.providerApiKeys[providerKey] || cfg.apiKey;

      const candidateUrls = buildModelsEndpointUrls(baseUrl, effectiveFormat);
      const headers = buildAiModelsHeaders(effectiveFormat, apiKey);

      let lastStatus = 0;
      let parsedData: unknown = null;
      let foundOk = false;

      for (const url of candidateUrls) {
        const res = await fetch(url, {
          headers,
          signal: AbortSignal.timeout(15000),
        });
        if (res.ok) {
          parsedData = await res.json();
          foundOk = true;
          break;
        }
        lastStatus = res.status;
        if (res.status !== 404) break;
      }

      if (!foundOk) {
        return NextResponse.json(
          {
            error: `Failed to fetch models${lastStatus ? ` (HTTP ${lastStatus})` : ""} from ${candidateUrls[0] || baseUrl}`,
          },
          { status: 400 },
        );
      }

      const { models, contextLengths } = extractModelsFromApiResponse(
        parsedData,
        effectiveFormat,
      );
      const modelMeta: Record<string, ModelMetadata> = {};
      for (const [id, ctx] of Object.entries(contextLengths)) {
        modelMeta[id] = { contextWindow: ctx };
      }

      if (effectiveFormat === "ollama" && models.length > 0) {
        const ollamaRoot = getOllamaRootUrlFromBase(baseUrl);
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
              // Non-fatal Ollama metadata fetch
            }
          }),
        );
      }

      return NextResponse.json({ models, modelMeta, apiFormat: effectiveFormat });
    }

    const aiRequest = AI_PROMPTS.connectionTest(
      body.tier === "fast" ? "fast" : "primary",
    );
    const result = await callAiChat({
      userId: user.id,
      allowWhenDisabled: true,
      ...aiRequest,
    });

    return NextResponse.json({
      ok: true,
      reply: result.content,
      model: result.model,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to connect to AI model",
      },
      { status: 400 },
    );
  }
}
