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
  BUILTIN_AI_PRESETS,
  getProviderKeyFromBaseUrl,
  isCloudProviderUrl,
  maskApiKey,
  parseHiddenBuiltinPresets,
  parseProviderApiKeys,
  parseSavedPresets,
  type AiPreset,
} from "@/lib/ai-presets";

const updateAiConfigSchema = z.object({
  aiEnabled: z.boolean().optional().default(true),
  baseUrl: z.string().url("Valid API Base URL is required"),
  apiKey: z.string().max(300).optional().nullable(),
  clearApiKey: z.boolean().optional().default(false),
  activePresetId: z.string().max(120).optional().nullable(),
  model: z.string().min(1, "Primary model name is required").max(120),
  fastModel: z.string().max(120).optional().nullable(),
  contextWindow: z.number().int().min(4096).max(2097152).default(32768),
  timeoutSeconds: z.number().int().min(30).max(900).default(300),
  customInstructions: z.string().max(2000).optional().nullable(),
  temperature: z.number().min(0).max(2).default(0.4),
  debugMode: z.boolean().default(false),
});

const presetPayloadSchema = z.object({
  id: z.string().max(120).optional(),
  name: z.string().min(1, "Preset name is required").max(60),
  baseUrl: z.string().url("Valid Base URL is required"),
  model: z.string().min(1, "Model is required").max(120),
  fastModel: z.string().max(120).optional().nullable(),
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
  baseUrl: string;
  apiKey: string | null;
  providerApiKeys: Record<string, string>;
  savedPresets: AiPreset[];
  hiddenBuiltinPresets?: string[];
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
      hiddenBuiltinPresets: params.hiddenBuiltinPresets || [],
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
    const cleanBaseUrl = d.baseUrl.replace(/\/+$/, "");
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
        baseUrl: saved.baseUrl,
        apiKey: saved.apiKey,
        providerApiKeys: vault,
        savedPresets: parseSavedPresets(saved.savedPresets),
        hiddenBuiltinPresets: parseHiddenBuiltinPresets(saved.hiddenBuiltinPresets),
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
      const cleanBaseUrl = p.baseUrl.replace(/\/+$/, "");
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
        baseUrl: cleanBaseUrl,
        model: p.model.trim(),
        fastModel: p.fastModel?.trim() || "",
        contextWindow: p.contextWindow,
        timeoutSeconds: p.timeoutSeconds,
        temperature: p.temperature,
        isBuiltIn: false,
      };
      const idx = presets.findIndex((item) => item.id === presetId);
      if (idx >= 0) presets[idx] = nextPreset;
      else presets.unshift(nextPreset);

      const restoredKey = vault[providerKey] ?? null;
      const saved = await prisma.aiConfig.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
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
          baseUrl: saved.baseUrl,
          apiKey: saved.apiKey,
          providerApiKeys: vault,
          savedPresets: presets,
          hiddenBuiltinPresets: parseHiddenBuiltinPresets(saved.hiddenBuiltinPresets),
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
          baseUrl: saved.baseUrl,
          apiKey: saved.apiKey,
          providerApiKeys: vault,
          savedPresets: presets,
          hiddenBuiltinPresets: parseHiddenBuiltinPresets(saved.hiddenBuiltinPresets),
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

    if (action === "hide_builtin_preset" || action === "hide_all_builtin_presets" || action === "restore_builtin_presets") {
      const existing = await prisma.aiConfig.findUnique({
        where: { userId: user.id },
      });
      const currentHidden = parseHiddenBuiltinPresets(existing?.hiddenBuiltinPresets);
      let nextHidden: string[] = currentHidden;
      if (action === "hide_builtin_preset") {
        const presetId = typeof body.presetId === "string" ? body.presetId : "";
        if (presetId && !currentHidden.includes(presetId)) {
          nextHidden = [...currentHidden, presetId];
        }
      } else if (action === "hide_all_builtin_presets") {
        nextHidden = BUILTIN_AI_PRESETS.map((p) => p.id);
      } else {
        nextHidden = [];
      }

      const saved = await prisma.aiConfig.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
          hiddenBuiltinPresets: JSON.stringify(nextHidden),
        },
        update: {
          hiddenBuiltinPresets: JSON.stringify(nextHidden),
          ...(existing?.activePresetId && nextHidden.includes(existing.activePresetId)
            ? { activePresetId: null }
            : {}),
        },
      });
      const vault = parseProviderApiKeys(saved.providerApiKeys);
      return NextResponse.json(
        serializeConfigResponse({
          aiEnabled: saved.aiEnabled,
          baseUrl: saved.baseUrl,
          apiKey: saved.apiKey,
          providerApiKeys: vault,
          savedPresets: parseSavedPresets(saved.savedPresets),
          hiddenBuiltinPresets: nextHidden,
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
      const targetPreset =
        savedPresets.find((p) => p.id === presetId) ||
        BUILTIN_AI_PRESETS.find((p) => p.id === presetId);

      if (!targetPreset) {
        return NextResponse.json({ error: "Preset not found" }, { status: 404 });
      }

      const vault = parseProviderApiKeys(existing?.providerApiKeys);
      if (existing?.apiKey && existing.baseUrl) {
        const prevKey = getProviderKeyFromBaseUrl(existing.baseUrl);
        if (!vault[prevKey]) vault[prevKey] = existing.apiKey;
      }

      const cleanBaseUrl = targetPreset.baseUrl.replace(/\/+$/, "");
      const providerKey = getProviderKeyFromBaseUrl(cleanBaseUrl);
      const restoredKey = vault[providerKey] ?? null;

      const saved = await prisma.aiConfig.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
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
          baseUrl: saved.baseUrl,
          apiKey: saved.apiKey,
          providerApiKeys: vault,
          savedPresets,
          hiddenBuiltinPresets: parseHiddenBuiltinPresets(saved.hiddenBuiltinPresets),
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
      const baseUrl = (
        typeof body.baseUrl === "string" && body.baseUrl.trim()
          ? body.baseUrl.trim()
          : cfg.baseUrl
      ).replace(/\/+$/, "");
      const providerKey = getProviderKeyFromBaseUrl(baseUrl);
      const apiKey =
        typeof body.apiKey === "string" && body.apiKey.trim()
          ? body.apiKey.trim()
          : cfg.providerApiKeys[providerKey] || cfg.apiKey;

      const res = await fetch(`${baseUrl}/models`, {
        headers: {
          Authorization: `Bearer ${apiKey || "ollama"}`,
        },
        signal: AbortSignal.timeout(15000),
      });

      if (!res.ok) {
        return NextResponse.json(
          { error: `Failed to fetch models (HTTP ${res.status})` },
          { status: 400 },
        );
      }

      const data = (await res.json()) as {
        data?: Array<{
          id: string;
          context_length?: number;
          max_model_len?: number;
          meta?: { n_ctx_train?: number };
        }>;
        models?: Array<{ name?: string; id?: string; context_length?: number }>;
      };

      const isOllama = /11434|ollama/i.test(baseUrl);
      const modelMeta: Record<string, ModelMetadata> = {};
      const models: string[] = [];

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
          if (typeof m.context_length === "number" && m.context_length >= 2048) {
            modelMeta[id] = { contextWindow: m.context_length };
          }
        }
      }

      if (isOllama && models.length > 0) {
        const ollamaRoot = baseUrl.replace(/\/v1\/?$/i, "");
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

      return NextResponse.json({ models, modelMeta });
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
