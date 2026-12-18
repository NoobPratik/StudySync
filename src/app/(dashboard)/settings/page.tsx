"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Clock,
  Sparkles,
  Shield,
  Save,
  LogOut,
  Cpu,
  RefreshCw,
  CheckCircle2,
  Loader2,
  Zap,
  Bell,
  Smartphone,
  Settings,
  Users,
  BookmarkPlus,
  Trash2,
  KeyRound,
  X,
  RotateCcw,
  Palette,
  AlertTriangle,
  Copy,
  Check,
  Wifi,
} from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { signOut, useSession } from "@/lib/auth-client";
import { AiLogsButton } from "@/components/ui/ai-logs-dialog";
import { OnlinePrivacySettingsCard } from "@/components/online-privacy-settings-card";
import { StudioSwitch } from "@/components/ui/studio-controls";
import { StudioCustomizerPanel } from "@/components/theme-customizer";
import {
  BUILTIN_AI_PRESETS,
  formatContextShort,
  getProviderKeyFromBaseUrl,
  type AiPreset,
} from "@/lib/ai-presets";
import {
  fetchBrowserLocalModels,
  getLocalCorsSetupInstructions,
  isLocalLlmBaseUrl,
  testBrowserLocalLlmConnection,
} from "@/lib/local-llm-relay";
import {
  computeDynamicAiBudgets,
  resolveModelProfile,
  type ModelMetadata,
} from "@/lib/model-capabilities";
import { showDesktopNotification } from "@/components/pwa-registrar";
import { cn } from "@/lib/utils";

const CONTEXT_WINDOW_PRESETS = [
  { label: "8K", value: 8192 },
  { label: "16K", value: 16384 },
  { label: "32K", value: 32768 },
  { label: "64K", value: 65536 },
  { label: "128K", value: 131072 },
  { label: "256K", value: 262144 },
];

type SettingsSection = "appearance" | "privacy" | "ai" | "notifications" | "timer" | "account";

const SETTINGS_NAV: Array<{
  id: SettingsSection;
  label: string;
  desc: string;
  icon: typeof Users;
}> = [
  {
    id: "appearance",
    label: "Appearance & 3D",
    desc: "Themes, motion & UI",
    icon: Palette,
  },
  {
    id: "privacy",
    label: "Privacy & Online",
    desc: "Opt-in & visibility",
    icon: Users,
  },
  {
    id: "ai",
    label: "AI Engine",
    desc: "Models & budgets",
    icon: Cpu,
  },
  {
    id: "notifications",
    label: "Notifications",
    desc: "PWA & reminders",
    icon: Bell,
  },
  {
    id: "timer",
    label: "Focus Timer",
    desc: "Pomodoro lengths",
    icon: Clock,
  },
  {
    id: "account",
    label: "Account",
    desc: "Session & sign out",
    icon: Shield,
  },
];

function previewDynamicBudgets(
  contextWindow: number,
  modelName = "",
  meta?: ModelMetadata,
) {
  return computeDynamicAiBudgets(contextWindow, modelName, meta);
}

function urlBase64ToUint8Array(base64String: string): ArrayBuffer {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray.buffer;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function SettingsPage() {
  const router = useRouter();
  const { data: session } = useSession();

  const [section, setSection] = useState<SettingsSection>("appearance");

  const [focusMinutes, setFocusMinutes] = useState(25);
  const [shortBreakMinutes, setShortBreakMinutes] = useState(5);
  const [longBreakMinutes, setLongBreakMinutes] = useState(15);

  const [aiEnabled, setAiEnabled] = useState(true);
  const [baseUrl, setBaseUrl] = useState("http://localhost:11434/v1");
  const [apiKey, setApiKey] = useState("");
  const [maskedApiKey, setMaskedApiKey] = useState("");
  const [hasApiKey, setHasApiKey] = useState(false);
  const [providerKeyStatus, setProviderKeyStatus] = useState<
    Record<string, { hasKey: boolean; maskedKey: string }>
  >({});
  const [savedPresets, setSavedPresets] = useState<AiPreset[]>([]);
  const [hiddenBuiltinPresets, setHiddenBuiltinPresets] = useState<string[]>([]);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [newPresetName, setNewPresetName] = useState("");
  const [savingPreset, setSavingPreset] = useState(false);
  const [model, setModel] = useState("qwen3.5:9b");
  const [fastModel, setFastModel] = useState("");
  const [contextWindow, setContextWindow] = useState(32768);
  const [timeoutSeconds, setTimeoutSeconds] = useState(300);
  const [customInstructions, setCustomInstructions] = useState("");
  const [temperature, setTemperature] = useState(0.4);
  const [debugMode, setDebugMode] = useState(false);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [modelMeta, setModelMeta] = useState<Record<string, ModelMetadata>>({});
  const [pickingFor, setPickingFor] = useState<"primary" | "fast">("primary");

  const [savingAi, setSavingAi] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [testReply, setTestReply] = useState<string | null>(null);
  const [testingBrowserAi, setTestingBrowserAi] = useState(false);
  const [browserTestResult, setBrowserTestResult] = useState<{
    ok: boolean;
    latencyMs: number;
    message: string;
    isCorsOrNetwork?: boolean;
    hints?: string[];
  } | null>(null);
  const [isHttpsOrigin, setIsHttpsOrigin] = useState(false);
  const [pageOrigin, setPageOrigin] = useState("");
  const [copiedSnippetId, setCopiedSnippetId] = useState<string | null>(null);

  const [notifEnabled, setNotifEnabled] = useState(true);
  const [classLeadMinutes, setClassLeadMinutes] = useState(5);
  const [deadlineLeadHours, setDeadlineLeadHours] = useState(24);
  const [vapidPublicKey, setVapidPublicKey] = useState("");
  const [subCount, setSubCount] = useState(0);
  const [savingNotifs, setSavingNotifs] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [notifPerm, setNotifPerm] = useState<string>("default");
  const [localFallbackActive, setLocalFallbackActive] = useState(false);
  const [pushDiagnostic, setPushDiagnostic] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      if (typeof window !== "undefined") {
        setIsHttpsOrigin(window.location.protocol === "https:");
        setPageOrigin(window.location.origin);
        if ("Notification" in window) {
          setNotifPerm(Notification.permission);
        }
        setLocalFallbackActive(
          localStorage.getItem("studysync_local_notifs") === "1",
        );
        const sp = new URLSearchParams(window.location.search);
        const sec = sp.get("section");
        if (
          sec === "ai" ||
          sec === "privacy" ||
          sec === "notifications" ||
          sec === "timer" ||
          sec === "account"
        ) {
          setSection(sec);
        } else if (window.location.hash === "#online-privacy") {
          setSection("privacy");
        }
      }
      try {
        const saved = localStorage.getItem("studysync_pomodoro_prefs");
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed.focusMinutes) setFocusMinutes(parsed.focusMinutes);
          if (parsed.shortBreakMinutes)
            setShortBreakMinutes(parsed.shortBreakMinutes);
          if (parsed.longBreakMinutes)
            setLongBreakMinutes(parsed.longBreakMinutes);
        }
      } catch {
        // Ignore
      }
    });

    fetch("/api/ai/config")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.config) return;
        setAiEnabled(data.config.aiEnabled !== false);
        setBaseUrl(data.config.baseUrl || "http://localhost:11434/v1");
        setModel(data.config.model || "qwen3.5:9b");
        setFastModel(data.config.fastModel || "");
        setContextWindow(data.config.contextWindow ?? 32768);
        setTimeoutSeconds(data.config.timeoutSeconds ?? 300);
        setHasApiKey(Boolean(data.config.hasApiKey));
        setMaskedApiKey(data.config.maskedApiKey || "");
        setProviderKeyStatus(data.config.providerKeyStatus || {});
        setSavedPresets(data.config.savedPresets || []);
        setHiddenBuiltinPresets(data.config.hiddenBuiltinPresets || []);
        setActivePresetId(data.config.activePresetId || null);
        setCustomInstructions(data.config.customInstructions || "");
        setTemperature(data.config.temperature ?? 0.4);
        setDebugMode(Boolean(data.config.debugMode));
      })
      .catch(() => {});

    fetch("/api/notifications/preferences")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (data.preferences) {
          setNotifEnabled(Boolean(data.preferences.enabled));
          setClassLeadMinutes(data.preferences.classLeadMinutes ?? 5);
          setDeadlineLeadHours(data.preferences.deadlineLeadHours ?? 24);
        }
        setSubCount(data.subscriptionCount ?? 0);
        setVapidPublicKey(data.vapidPublicKey || "");
      })
      .catch(() => {});

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      if (active) setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);

    return () => {
      active = false;
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
    };
  }, []);

  function syncConfigFromResponse(cfgData: {
    hasApiKey?: boolean;
    maskedApiKey?: string;
    providerKeyStatus?: Record<string, { hasKey: boolean; maskedKey: string }>;
    savedPresets?: AiPreset[];
    hiddenBuiltinPresets?: string[];
    activePresetId?: string | null;
    baseUrl?: string;
    model?: string;
    fastModel?: string;
    contextWindow?: number;
    timeoutSeconds?: number;
    temperature?: number;
  }) {
    setHasApiKey(Boolean(cfgData.hasApiKey));
    setMaskedApiKey(cfgData.maskedApiKey || "");
    if (cfgData.providerKeyStatus) setProviderKeyStatus(cfgData.providerKeyStatus);
    if (cfgData.savedPresets) setSavedPresets(cfgData.savedPresets);
    if (cfgData.hiddenBuiltinPresets) setHiddenBuiltinPresets(cfgData.hiddenBuiltinPresets);
    if (cfgData.activePresetId !== undefined) {
      setActivePresetId(cfgData.activePresetId || null);
    }
    if (cfgData.baseUrl) setBaseUrl(cfgData.baseUrl);
    if (cfgData.model) setModel(cfgData.model);
    if (cfgData.fastModel !== undefined) setFastModel(cfgData.fastModel || "");
    if (cfgData.contextWindow) setContextWindow(cfgData.contextWindow);
    if (cfgData.timeoutSeconds) setTimeoutSeconds(cfgData.timeoutSeconds);
    if (cfgData.temperature !== undefined) setTemperature(cfgData.temperature);
  }

  function applyPresetDraft(p: AiPreset) {
    setBaseUrl(p.baseUrl);
    setModel(p.model);
    setFastModel(p.fastModel || "");
    setContextWindow(p.contextWindow);
    setTimeoutSeconds(p.timeoutSeconds);
    setTemperature(p.temperature ?? 0.4);
    setActivePresetId(p.id);
    setApiKey("");
    const pk = getProviderKeyFromBaseUrl(p.baseUrl);
    const savedKey = providerKeyStatus[pk];
    setHasApiKey(Boolean(savedKey?.hasKey));
    setMaskedApiKey(savedKey?.maskedKey || "");
    toast.info(
      p.hint ||
        `Loaded "${p.name}"${savedKey?.hasKey ? " (saved API key restored)" : ""} — click Save AI Settings to activate.`,
    );
  }

  async function saveAiConfig(
    e?: React.FormEvent,
    overrideAiEnabled?: boolean,
    clearCurrentProviderKey = false,
  ) {
    if (e) e.preventDefault();
    setSavingAi(true);
    const nextAiEnabled =
      overrideAiEnabled !== undefined ? overrideAiEnabled : aiEnabled;
    try {
      const payload: Record<string, unknown> = {
        aiEnabled: nextAiEnabled,
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        fastModel: fastModel.trim() || null,
        activePresetId,
        clearApiKey: clearCurrentProviderKey,
        contextWindow: Math.max(
          4096,
          Math.min(2097152, Number(contextWindow) || 32768),
        ),
        timeoutSeconds: Math.max(
          30,
          Math.min(900, Number(timeoutSeconds) || 300),
        ),
        customInstructions: customInstructions.trim() || null,
        temperature: Number(temperature) || 0.4,
        debugMode,
      };
      if (apiKey.trim() !== "") payload.apiKey = apiKey.trim();

      const res = await fetch("/api/ai/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save");
      if (json.config) syncConfigFromResponse(json.config);
      setApiKey("");
      window.dispatchEvent(new CustomEvent("ai-config-updated"));
      toast.success(
        clearCurrentProviderKey
          ? "Cleared saved API key for this provider"
          : overrideAiEnabled !== undefined
            ? nextAiEnabled
              ? "AI features enabled"
              : "AI features disabled — running in Notes & Deadlines mode"
            : "AI configuration saved",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save AI config");
    } finally {
      setSavingAi(false);
    }
  }

  async function handleSavePreset() {
    const cleanName = newPresetName.trim();
    if (!cleanName) {
      toast.error("Enter a preset name first (e.g., Qwen 4 Local)");
      return;
    }
    setSavingPreset(true);
    try {
      const res = await fetch("/api/ai/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_preset",
          preset: {
            name: cleanName,
            baseUrl: baseUrl.trim(),
            model: model.trim(),
            fastModel: fastModel.trim() || "",
            contextWindow: Math.max(
              4096,
              Math.min(2097152, Number(contextWindow) || 32768),
            ),
            timeoutSeconds: Math.max(
              30,
              Math.min(900, Number(timeoutSeconds) || 300),
            ),
            temperature: Number(temperature) || 0.4,
            ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
            activate: true,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save preset");
      if (json.config) syncConfigFromResponse(json.config);
      setApiKey("");
      setNewPresetName("");
      window.dispatchEvent(new CustomEvent("ai-config-updated"));
      toast.success(`Saved preset "${cleanName}" — now selectable in AI Tutor`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save preset");
    } finally {
      setSavingPreset(false);
    }
  }

  async function handleDeletePreset(presetId: string) {
    try {
      const res = await fetch("/api/ai/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_preset", presetId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to delete preset");
      if (json.config) syncConfigFromResponse(json.config);
      window.dispatchEvent(new CustomEvent("ai-config-updated"));
      toast.success("Preset deleted");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete preset");
    }
  }

  async function handleBuiltinPresetVisibility(
    action: "hide_builtin_preset" | "hide_all_builtin_presets" | "restore_builtin_presets",
    presetId?: string,
  ) {
    try {
      const res = await fetch("/api/ai/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, presetId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update presets");
      if (json.config) syncConfigFromResponse(json.config);
      window.dispatchEvent(new CustomEvent("ai-config-updated"));
      toast.success(
        action === "restore_builtin_presets"
          ? "Built-in presets restored"
          : action === "hide_all_builtin_presets"
            ? "Hidden all built-in presets — showing saved presets only"
            : "Built-in preset removed",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update presets");
    }
  }

  async function copySnippet(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSnippetId(id);
      toast.success("Copied to clipboard");
      setTimeout(() => {
        setCopiedSnippetId((prev) => (prev === id ? null : prev));
      }, 1800);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  }

  async function fetchModels() {
    setFetchingModels(true);
    try {
      const trimmedBase = baseUrl.trim();
      if (isLocalLlmBaseUrl(trimmedBase)) {
        try {
          const localRes = await fetchBrowserLocalModels({
            baseUrl: trimmedBase,
            apiKey: apiKey.trim() || null,
          });
          setAvailableModels(localRes.models);
          setModelMeta(localRes.modelMeta);
          const currentCtx = localRes.modelMeta[model.trim()]?.contextWindow;
          if (currentCtx && currentCtx >= 4096) {
            setContextWindow(currentCtx);
          }
          toast.success(
            localRes.models.length > 0
              ? `Found ${localRes.models.length} local model(s) from browser`
              : "Local endpoint reachable, no models listed",
          );
          return;
        } catch (localErr) {
          if (isHttpsOrigin) {
            throw localErr;
          }
        }
      }

      const res = await fetch("/api/ai/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "list_models",
          baseUrl: trimmedBase,
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not fetch models");
      const list: string[] = json.models || [];
      setAvailableModels(list);
      setModelMeta(json.modelMeta || {});
      const currentCtx = json.modelMeta?.[model.trim()]?.contextWindow;
      if (currentCtx && currentCtx >= 4096) {
        setContextWindow(currentCtx);
      }
      toast.success(
        list.length > 0
          ? `Found ${list.length} model(s)`
          : "Endpoint reachable, no models listed",
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not list models",
      );
    } finally {
      setFetchingModels(false);
    }
  }

  async function testBrowserConnection() {
    setTestingBrowserAi(true);
    setBrowserTestResult(null);
    try {
      const result = await testBrowserLocalLlmConnection({
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        apiKey: apiKey.trim() || null,
        timeoutSeconds,
      });

      if (result.models.length > 0) {
        setAvailableModels(result.models);
        setModelMeta(result.modelMeta);
        const currentCtx = result.modelMeta[model.trim()]?.contextWindow;
        if (currentCtx && currentCtx >= 4096) {
          setContextWindow(currentCtx);
        }
      }

      if (result.ok) {
        setBrowserTestResult({
          ok: true,
          latencyMs: result.latencyMs,
          message: `${result.resolvedModel || model}: ${result.reply}`,
        });
        toast.success(`Browser connected to local LLM (${result.latencyMs}ms)!`);
      } else {
        setBrowserTestResult({
          ok: false,
          latencyMs: result.latencyMs,
          message: result.error || "Browser connection test failed",
          isCorsOrNetwork: result.errorInfo?.isCorsOrNetwork,
          hints: result.errorInfo?.hints,
        });
        toast.error(result.error || "Browser connection test failed");
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Browser connection test failed";
      setBrowserTestResult({
        ok: false,
        latencyMs: 0,
        message: msg,
        isCorsOrNetwork: true,
      });
      toast.error(msg);
    } finally {
      setTestingBrowserAi(false);
    }
  }

  async function testConnection() {
    setTestingAi(true);
    setTestReply(null);
    try {
      await saveAiConfig();
      const res = await fetch("/api/ai/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test", tier: "primary" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Connection test failed");
      setTestReply(`${json.model}: ${json.reply}`);
      toast.success("AI model responded!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "AI test failed");
    } finally {
      setTestingAi(false);
    }
  }

  async function handleEnablePushOnDevice() {
    if (typeof window === "undefined") return;

    if (!window.isSecureContext) {
      const msg =
        "Notifications require HTTPS or localhost. Open StudySync over HTTPS to enable push.";
      setPushDiagnostic(msg);
      toast.error(msg);
      return;
    }

    if (!("Notification" in window)) {
      const msg = "This browser does not expose the Web Notification API.";
      setPushDiagnostic(msg);
      toast.error(msg);
      return;
    }

    setSavingNotifs(true);
    setPushDiagnostic(null);
    try {
      const perm = await Notification.requestPermission();
      setNotifPerm(perm);
      if (perm !== "granted") {
        const msg =
          perm === "denied"
            ? "Notification permission is blocked for this site. Allow notifications in your browser's site settings (lock icon in address bar) and retry."
            : "Notification permission prompt was dismissed.";
        setPushDiagnostic(msg);
        toast.error(msg);
        return;
      }

      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        localStorage.setItem("studysync_local_notifs", "1");
        setLocalFallbackActive(true);
        setPushDiagnostic(
          "Background Web Push is unavailable in this browser, so Open-App Desktop Alerts were enabled instead (fires while StudySync is open).",
        );
        await showDesktopNotification({
          title: "StudySync Desktop Alerts Enabled",
          body: "Open-app reminders are active on this device.",
          url: "/settings?section=notifications",
        });
        toast.success("Desktop alerts enabled (open-app mode)!");
        return;
      }

      await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error("Service Worker did not become ready within 8s.")),
            8000,
          ),
        ),
      ]);

      let pubKey = vapidPublicKey;
      if (!pubKey) {
        const prefRes = await fetch("/api/notifications/preferences");
        const prefJson = await prefRes.json();
        pubKey = prefJson.vapidPublicKey;
        setVapidPublicKey(pubKey || "");
      }
      if (!pubKey) throw new Error("VAPID key unavailable");

      let subscription: PushSubscription;
      try {
        subscription = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(pubKey),
        });
      } catch (subErr) {
        const errName = subErr instanceof Error ? subErr.name : "";
        const errMsg = subErr instanceof Error ? subErr.message : String(subErr);

        // If an old VAPID subscription exists on this browser, unsubscribe and re-subscribe
        if (errName === "InvalidStateError" || /applicationServerKey/i.test(errMsg)) {
          const existing = await reg.pushManager.getSubscription();
          if (existing) {
            await existing.unsubscribe();
          }
          subscription = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(pubKey),
          });
        } else {
          // Common on Linux/Arch Chromium (no Google FCM keys) or Brave (Push Messaging toggle off):
          // Activate Open-App Desktop Alerts so laptop notifications still work cleanly.
          localStorage.setItem("studysync_local_notifs", "1");
          setLocalFallbackActive(true);
          const hint = /push service error|registration failed|abort/i.test(errMsg)
            ? `Browser Push Service failed (${errMsg}). On Brave, enable "Use Google services for push messaging" in brave://settings/privacy; on Arch Linux, Chromium lacks Google FCM keys (Google Chrome or Firefox support background Web Push). Open-App Desktop Alerts were enabled as fallback so reminders still fire while the PWA/tab is open.`
            : `Web Push failed (${errMsg}). Open-App Desktop Alerts were enabled as fallback while the PWA/tab is open.`;
          setPushDiagnostic(hint);
          const shown = await showDesktopNotification({
            title: "StudySync Desktop Alerts Active",
            body: "Local desktop reminders are enabled while StudySync is open.",
            url: "/settings?section=notifications",
          });
          toast.success(
            shown
              ? "Desktop alerts enabled (open-app fallback — see note below)"
              : "Permission granted; see Web Push note below",
          );
          return;
        }
      }

      const subRes = await fetch("/api/notifications/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subscription.toJSON()),
      });
      if (!subRes.ok) throw new Error("Subscription save failed");
      const subJson = await subRes.json();
      setSubCount(subJson.subscriptionCount ?? 1);
      setNotifEnabled(true);
      localStorage.setItem("studysync_local_notifs", "1");
      setLocalFallbackActive(true);
      setPushDiagnostic(null);
      toast.success("This device is now registered for background push alerts!");
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Could not enable push notifications";
      setPushDiagnostic(msg);
      toast.error(msg);
    } finally {
      setSavingNotifs(false);
    }
  }

  async function saveNotifPreferences(e: React.FormEvent) {
    e.preventDefault();
    setSavingNotifs(true);
    try {
      const res = await fetch("/api/notifications/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: notifEnabled,
          classLeadMinutes: Math.max(1, Math.min(180, Number(classLeadMinutes) || 5)),
          deadlineLeadHours: Math.max(1, Math.min(168, Number(deadlineLeadHours) || 24)),
        }),
      });
      if (!res.ok) throw new Error();
      toast.success("Push reminder timing saved!");
    } catch {
      toast.error("Failed to save notification settings");
    } finally {
      setSavingNotifs(false);
    }
  }

  async function sendTestPush() {
    setTestingPush(true);
    try {
      let pushDispatched = false;
      if (subCount > 0) {
        const res = await fetch("/api/notifications/test", { method: "POST" });
        const json = await res.json();
        if (res.ok && json.sent > 0) {
          pushDispatched = true;
          toast.success(`Test notification dispatched to ${json.sent} device(s)!`);
        } else if (!localFallbackActive) {
          throw new Error(json.error || "Test failed");
        }
      }

      if (!pushDispatched && notifPerm === "granted") {
        const shown = await showDesktopNotification({
          title: "StudySync Laptop Alert Test",
          body: "Desktop notifications are working on this device!",
          url: "/settings?section=notifications",
          tag: "studysync-local-test",
        });
        if (shown) {
          toast.success("Local desktop test notification triggered!");
        } else {
          throw new Error(
            "OS/Browser suppressed the desktop notification. Check your desktop notification daemon (e.g. mako/swaync) or browser site permissions.",
          );
        }
      } else if (!pushDispatched) {
        throw new Error("Click 'Enable Push' first to grant notification permission.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Test notification failed");
    } finally {
      setTestingPush(false);
    }
  }

  async function handleInstallApp() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === "accepted") {
      toast.success("Installing StudySync app...");
      setInstallPrompt(null);
    }
  }

  function savePomodoroPrefs(e: React.FormEvent) {
    e.preventDefault();
    try {
      localStorage.setItem(
        "studysync_pomodoro_prefs",
        JSON.stringify({
          focusMinutes: Math.max(1, Number(focusMinutes) || 25),
          shortBreakMinutes: Math.max(1, Number(shortBreakMinutes) || 5),
          longBreakMinutes: Math.max(1, Number(longBreakMinutes) || 15),
        }),
      );
      toast.success("Pomodoro defaults updated");
    } catch {
      toast.error("Could not save preferences");
    }
  }

  async function handleSignOut() {
    await signOut({
      fetchOptions: {
        onSuccess: () => {
          router.push("/login");
          router.refresh();
        },
      },
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Settings}
        eyebrow="Workspace Preferences"
        accentColor="indigo"
        title={
          <>
            Settings <span className="gradient-text">&amp; Privacy</span>
          </>
        }
        description="Universal app preferences for privacy opt-in, AI providers, push alerts, and timer defaults"
      />

      {/* Preference Studio: Left Rail + Focused Right Canvas */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Navigation Rail */}
        <aside className="lg:col-span-3 studio-shell p-2 flex lg:flex-col gap-1 overflow-x-auto lg:sticky lg:top-6">
          {SETTINGS_NAV.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-left transition-all cursor-pointer shrink-0 lg:w-full",
                  active
                    ? "bg-primary/15 border border-primary/40 text-foreground"
                    : "border border-transparent text-muted-foreground hover:text-foreground hover:bg-white/[0.04]",
                )}
              >
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    active ? "text-primary" : "text-muted-foreground",
                  )}
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold leading-tight">
                    {item.label}
                  </p>
                  <p className="hidden lg:block text-[10px] text-muted-foreground mt-0.5 truncate">
                    {item.desc}
                  </p>
                </div>
              </button>
            );
          })}
        </aside>

        {/* Focused Right Panel */}
        <div className="lg:col-span-9 min-w-0">
          {section === "appearance" && (
            <div className="studio-shell">
              <div className="px-6 py-4 border-b border-glass-border/60 bg-muted/20 flex items-center justify-between flex-wrap gap-2">
                <div className="space-y-0.5">
                  <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                    <Palette className="h-4 w-4 text-primary" />
                    Appearance, Theme &amp; 3D Studio
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Customize color system, accent beam, surface depth, density, and 3D/motion effects across the entire app.
                  </p>
                </div>
                <Badge>Live Preview</Badge>
              </div>
              <div className="p-6">
                <StudioCustomizerPanel />
              </div>
            </div>
          )}

          {section === "privacy" && <OnlinePrivacySettingsCard />}

          {section === "ai" && (
            <div className="studio-shell">
              <div className="px-6 py-4 border-b border-glass-border/60 bg-muted/20 flex items-center justify-between flex-wrap gap-2">
                <div className="space-y-0.5">
                  <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                    <Cpu className="h-4 w-4 text-primary" />
                    Multi-Model AI Engine
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Connect any OpenAI-compatible runtime (Colibri, llama.cpp, Ollama, Groq, Gemini, OpenRouter, or OpenAI).
                  </p>
                </div>
                <Badge>Dual-Tier Routing</Badge>
              </div>

              <div className="p-6">
                <form onSubmit={saveAiConfig} className="space-y-5">
                  <div
                    onClick={() => {
                      const nextVal = !aiEnabled;
                      setAiEnabled(nextVal);
                      saveAiConfig(undefined, nextVal);
                    }}
                    className={cn(
                      "flex items-center justify-between gap-4 rounded-xl border p-4 cursor-pointer transition-colors",
                      aiEnabled
                        ? "border-primary/40 bg-primary/10"
                        : "border-glass-border bg-white/[0.02]",
                    )}
                  >
                    <div className="space-y-0.5 text-xs">
                      <p className="font-semibold text-foreground">
                        {aiEnabled
                          ? "AI Features Active"
                          : "Manual Mode (AI Disabled)"}
                      </p>
                      <p className="text-muted-foreground">
                        Toggle off to hide AI Tutor, Assignment Solver, and AI generators cleanly.
                      </p>
                    </div>
                    <div onClick={(e) => e.stopPropagation()}>
                      <StudioSwitch
                        id="ai-master-enabled"
                        checked={aiEnabled}
                        ariaLabel="Toggle AI Features"
                        onCheckedChange={(nextVal) => {
                          setAiEnabled(nextVal);
                          saveAiConfig(undefined, nextVal);
                        }}
                      />
                    </div>
                  </div>

                  <div
                    className={
                      !aiEnabled
                        ? "opacity-45 pointer-events-none space-y-5"
                        : "space-y-5"
                    }
                  >
                    <div className="space-y-3">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <Label className="text-xs text-muted-foreground">
                            Quick Provider Presets (keys are remembered per provider)
                          </Label>
                          <div className="flex items-center gap-2">
                            {hiddenBuiltinPresets.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleBuiltinPresetVisibility("restore_builtin_presets")
                                }
                                className="text-[11px] text-accent hover:text-primary inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RotateCcw className="h-3 w-3" />
                                Restore built-ins ({hiddenBuiltinPresets.length})
                              </button>
                            )}
                            {BUILTIN_AI_PRESETS.some(
                              (p) => !hiddenBuiltinPresets.includes(p.id),
                            ) && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleBuiltinPresetVisibility("hide_all_builtin_presets")
                                }
                                className="text-[11px] text-muted-foreground hover:text-rose-400 cursor-pointer"
                              >
                                Remove all built-ins
                              </button>
                            )}
                          </div>
                        </div>

                        {BUILTIN_AI_PRESETS.some(
                          (p) => !hiddenBuiltinPresets.includes(p.id),
                        ) ? (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {BUILTIN_AI_PRESETS.filter(
                              (p) => !hiddenBuiltinPresets.includes(p.id),
                            ).map((p) => {
                              const pk = getProviderKeyFromBaseUrl(p.baseUrl);
                              const keySaved = Boolean(providerKeyStatus[pk]?.hasKey);
                              const isActive =
                                activePresetId === p.id ||
                                (!activePresetId && baseUrl === p.baseUrl && model === p.model);
                              return (
                                <div
                                  key={p.id}
                                  className={cn(
                                    "inline-flex items-center rounded-lg border text-xs transition-colors overflow-hidden",
                                    isActive
                                      ? "border-primary bg-primary/20 text-foreground"
                                      : "border-glass-border bg-input/60 text-muted-foreground hover:text-foreground",
                                  )}
                                >
                                  <button
                                    type="button"
                                    onClick={() => applyPresetDraft(p)}
                                    className="px-2.5 py-1.5 inline-flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <span>{p.name}</span>
                                    {keySaved && (
                                      <KeyRound className="h-3 w-3 text-emerald-400" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleBuiltinPresetVisibility(
                                        "hide_builtin_preset",
                                        p.id,
                                      )
                                    }
                                    className="px-1.5 py-1.5 border-l border-white/[0.08] text-muted-foreground hover:text-rose-400 cursor-pointer"
                                    title="Remove built-in preset"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="text-[11px] text-muted-foreground italic">
                            Built-in presets hidden — showing only your saved presets below.
                          </p>
                        )}
                      </div>

                      <div className="rounded-xl border border-glass-border bg-white/[0.02] p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div>
                            <Label className="text-xs font-semibold">
                              Saved Custom Presets
                            </Label>
                            <p className="text-[11px] text-muted-foreground">
                              Save configurations here to switch between them directly from AI Tutor&apos;s bottom bar.
                            </p>
                          </div>
                        </div>

                        {savedPresets.length > 0 && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {savedPresets.map((p) => {
                              const pk = getProviderKeyFromBaseUrl(p.baseUrl);
                              const keySaved = Boolean(providerKeyStatus[pk]?.hasKey);
                              const isActive = activePresetId === p.id;
                              return (
                                <div
                                  key={p.id}
                                  className={cn(
                                    "inline-flex items-center rounded-lg border text-xs transition-colors overflow-hidden",
                                    isActive
                                      ? "border-primary bg-primary/20 text-foreground"
                                      : "border-glass-border bg-input/60 text-muted-foreground hover:text-foreground",
                                  )}
                                >
                                  <button
                                    type="button"
                                    onClick={() => applyPresetDraft(p)}
                                    className="px-2.5 py-1.5 inline-flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <span className="font-medium">{p.name}</span>
                                    <span className="text-[10px] font-mono opacity-75">
                                      {formatContextShort(p.contextWindow)}
                                    </span>
                                    {keySaved && (
                                      <KeyRound className="h-3 w-3 text-emerald-400" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeletePreset(p.id)}
                                    className="px-1.5 py-1.5 border-l border-white/[0.08] text-muted-foreground hover:text-rose-400 cursor-pointer"
                                    title="Delete saved preset"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        <div className="flex items-center gap-2">
                          <Input
                            placeholder="Name current setup (e.g. Qwen 4 64K Local, Gemini Flash)..."
                            value={newPresetName}
                            onChange={(e) => setNewPresetName(e.target.value)}
                            className="h-8 text-xs"
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 text-xs shrink-0 gap-1.5"
                            disabled={savingPreset || !newPresetName.trim()}
                            onClick={handleSavePreset}
                          >
                            {savingPreset ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <BookmarkPlus className="h-3.5 w-3.5 text-primary" />
                            )}
                            Save Preset
                          </Button>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="ai-base-url">API Base URL</Label>
                      <Input
                        id="ai-base-url"
                        placeholder="http://localhost:11434/v1"
                        value={baseUrl}
                        onChange={(e) => {
                          const nextUrl = e.target.value;
                          setBaseUrl(nextUrl);
                          setActivePresetId(null);
                          setBrowserTestResult(null);
                          const pk = getProviderKeyFromBaseUrl(nextUrl);
                          const savedKey = providerKeyStatus[pk];
                          setHasApiKey(Boolean(savedKey?.hasKey));
                          setMaskedApiKey(savedKey?.maskedKey || "");
                        }}
                        required
                      />
                    </div>

                    {isLocalLlmBaseUrl(baseUrl) && (
                      <div
                        className={cn(
                          "rounded-xl border p-4 space-y-3 text-xs",
                          isHttpsOrigin
                            ? "border-amber-500/40 bg-amber-500/10"
                            : "border-sky-500/35 bg-sky-500/10",
                        )}
                      >
                        <div className="flex items-start justify-between gap-3 flex-wrap">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <AlertTriangle
                              className={cn(
                                "h-4 w-4 shrink-0 mt-0.5",
                                isHttpsOrigin ? "text-amber-400" : "text-sky-400",
                              )}
                            />
                            <div className="space-y-1">
                              <p className="font-semibold text-foreground">
                                {isHttpsOrigin
                                  ? "Website Served Over HTTPS — Allow CORS in Your Local LLM Server"
                                  : "Local LLM Browser Relay Active (CORS Required Over HTTPS)"}
                              </p>
                              <p className="text-muted-foreground leading-relaxed">
                                {isHttpsOrigin ? (
                                  <>
                                    StudySync is running over <span className="font-mono text-foreground">https://</span>
                                    {pageOrigin ? ` (${pageOrigin})` : ""}. Requests to{" "}
                                    <span className="font-mono text-foreground">{baseUrl.trim()}</span>{" "}
                                    go directly from your browser to your device, so your local LLM server must allow CORS / external origins and Chrome must allow Local Network Access.
                                  </>
                                ) : (
                                  <>
                                    Local URLs (<span className="font-mono text-foreground">localhost</span> /{" "}
                                    <span className="font-mono text-foreground">127.0.0.1</span> /{" "}
                                    <span className="font-mono text-foreground">0.0.0.0</span>) run through the browser-side relay in AI Tutor. If you access StudySync over HTTPS, your local server must enable CORS / external origins.
                                  </>
                                )}
                              </p>
                            </div>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={testBrowserConnection}
                            disabled={testingBrowserAi}
                            className="h-8 text-xs gap-1.5 shrink-0 border-white/15 bg-background/60"
                          >
                            {testingBrowserAi ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Testing Browser...
                              </>
                            ) : (
                              <>
                                <Wifi className="h-3.5 w-3.5 text-primary" />
                                Test Browser Connection
                              </>
                            )}
                          </Button>
                        </div>

                        {browserTestResult && (
                          <div
                            className={cn(
                              "rounded-lg border p-2.5 text-xs space-y-1.5",
                              browserTestResult.ok
                                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                                : "border-rose-500/35 bg-rose-500/10 text-rose-200",
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium flex items-center gap-1.5">
                                {browserTestResult.ok ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                                ) : (
                                  <AlertTriangle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                                )}
                                {browserTestResult.ok
                                  ? `Browser connection OK (${browserTestResult.latencyMs}ms)`
                                  : "Browser connection blocked or unreachable"}
                              </span>
                            </div>
                            <p className="text-[11px] leading-relaxed opacity-95">
                              {browserTestResult.message}
                            </p>
                            {!browserTestResult.ok &&
                              browserTestResult.hints &&
                              browserTestResult.hints.length > 0 && (
                                <ul className="list-disc pl-4 space-y-0.5 text-[11px] opacity-90">
                                  {browserTestResult.hints.map((hint, idx) => (
                                    <li key={idx}>{hint}</li>
                                  ))}
                                </ul>
                              )}
                          </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          {getLocalCorsSetupInstructions(pageOrigin || undefined).map(
                            (item) => (
                              <div
                                key={item.id}
                                className="rounded-lg border border-glass-border/70 bg-background/50 p-2.5 space-y-1.5"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-foreground text-[11px]">
                                    {item.title}
                                  </span>
                                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.06] text-muted-foreground">
                                    {item.badge}
                                  </span>
                                </div>
                                <p className="text-[11px] text-muted-foreground leading-relaxed">
                                  {item.description}
                                </p>
                                {item.command && (
                                  <div className="flex items-start justify-between gap-1.5 rounded-md bg-black/40 border border-white/[0.07] px-2 py-1.5">
                                    <code className="text-[10px] font-mono text-accent whitespace-pre-wrap break-all leading-relaxed">
                                      {item.command}
                                    </code>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        copySnippet(item.id, item.command!)
                                      }
                                      className="p-1 rounded text-muted-foreground hover:text-foreground shrink-0 cursor-pointer"
                                      title={`Copy ${item.title} command`}
                                    >
                                      {copiedSnippetId === item.id ? (
                                        <Check className="h-3 w-3 text-emerald-400" />
                                      ) : (
                                        <Copy className="h-3 w-3" />
                                      )}
                                    </button>
                                  </div>
                                )}
                              </div>
                            ),
                          )}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <Label htmlFor="ai-model">Primary Model</Label>
                          <button
                            type="button"
                            onClick={() => {
                              setPickingFor("primary");
                              fetchModels();
                            }}
                            disabled={fetchingModels}
                            className="text-xs text-accent hover:text-primary inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${fetchingModels ? "animate-spin" : ""}`}
                            />
                            Fetch
                          </button>
                        </div>
                        <Input
                          id="ai-model"
                          value={model}
                          onFocus={() => setPickingFor("primary")}
                          onChange={(e) => {
                            setModel(e.target.value);
                            setActivePresetId(null);
                          }}
                          required
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="ai-fast-model" className="flex items-center gap-1">
                          <Zap className="h-3.5 w-3.5 text-amber-400" />
                          Fast Model (Extraction &amp; Sorting)
                        </Label>
                        <Input
                          id="ai-fast-model"
                          placeholder="Optional (defaults to Primary)"
                          value={fastModel}
                          onFocus={() => setPickingFor("fast")}
                          onChange={(e) => setFastModel(e.target.value)}
                        />
                      </div>
                    </div>

                    {availableModels.length > 0 && (
                      <div className="rounded-xl border border-glass-border bg-white/[0.02] p-3 space-y-2">
                        <p className="text-[11px] text-muted-foreground">
                          Detected models (assigning to{" "}
                          <span className="text-accent font-medium">
                            {pickingFor === "primary" ? "Primary Model" : "Fast Model"}
                          </span>
                          ):
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {availableModels.slice(0, 16).map((m) => {
                            const meta = modelMeta[m];
                            const prof = resolveModelProfile(m, meta?.contextWindow, meta);
                            return (
                              <button
                                key={m}
                                type="button"
                                onClick={() => {
                                  if (pickingFor === "primary") {
                                    setModel(m);
                                    const detectedCtx = meta?.contextWindow;
                                    if (detectedCtx && detectedCtx >= 4096) {
                                      setContextWindow(detectedCtx);
                                    }
                                  } else {
                                    setFastModel(m);
                                  }
                                }}
                                className={`text-[11px] px-2.5 py-1 rounded-lg border cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                                  (pickingFor === "primary" ? model : fastModel) === m
                                    ? "bg-primary/25 border-primary text-accent"
                                    : "border-glass-border text-muted-foreground hover:text-foreground"
                                }`}
                              >
                                <span>{m}</span>
                                {prof.parameterSizeLabel && (
                                  <span className="text-[10px] opacity-70">
                                    {prof.parameterSizeLabel}
                                  </span>
                                )}
                                {meta?.contextWindow && (
                                  <span className="text-[10px] opacity-70">
                                    · {formatContextShort(meta.contextWindow)}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="rounded-xl border border-glass-border bg-white/[0.02] p-4 space-y-3">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <Label htmlFor="ai-context-window" className="text-xs font-semibold">
                              Context Window &amp; Dynamic Model Scaling
                            </Label>
                            {(() => {
                              const activeBudgets = previewDynamicBudgets(
                                contextWindow,
                                model,
                                modelMeta[model],
                              );
                              const p = activeBudgets.profile;
                              return (
                                <span className="text-[10px] px-2 py-0.5 rounded-full border border-primary/30 bg-primary/10 text-accent font-medium">
                                  {p.parameterSizeLabel ? `${p.parameterSizeLabel} · ` : ""}
                                  {p.tierClass.toUpperCase()} tier · max {p.maxOutputTokensCap} tok ·{" "}
                                  {p.supportsTools ? `${activeBudgets.maxToolRounds} tool rounds` : "no-tools mode"}
                                </span>
                              );
                            })()}
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            Auto-scales for your model: chunk (~
                            {(
                              previewDynamicBudgets(
                                contextWindow,
                                model,
                                modelMeta[model],
                              ).extractChunkChars / 1000
                            ).toFixed(1)}
                            k), tutor (~
                            {(
                              previewDynamicBudgets(
                                contextWindow,
                                model,
                                modelMeta[model],
                              ).tutorMaterialChars / 1000
                            ).toFixed(1)}
                            k), output scale (
                            {
                              previewDynamicBudgets(
                                contextWindow,
                                model,
                                modelMeta[model],
                              ).outputScale
                            }
                            x).
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {CONTEXT_WINDOW_PRESETS.map((preset) => (
                            <Button
                              key={preset.value}
                              type="button"
                              size="sm"
                              variant={
                                contextWindow === preset.value ? "default" : "outline"
                              }
                              className="h-7 px-2.5 text-xs"
                              onClick={() => setContextWindow(preset.value)}
                            >
                              {preset.label}
                            </Button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">
                            Tokens
                          </Label>
                          <Input
                            id="ai-context-window"
                            type="number"
                            min={4096}
                            max={2097152}
                            step={4096}
                            value={contextWindow}
                            onChange={(e) => setContextWindow(Number(e.target.value))}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] text-muted-foreground">
                            Timeout (sec)
                          </Label>
                          <Input
                            type="number"
                            min={30}
                            max={900}
                            value={timeoutSeconds}
                            onChange={(e) => setTimeoutSeconds(Number(e.target.value))}
                          />
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-1">
                            <Label className="text-[11px] text-muted-foreground">
                              API Key (saved per provider)
                            </Label>
                            {hasApiKey && (
                              <button
                                type="button"
                                onClick={() => saveAiConfig(undefined, undefined, true)}
                                className="text-[10px] text-muted-foreground hover:text-rose-400 cursor-pointer"
                              >
                                Clear key
                              </button>
                            )}
                          </div>
                          <Input
                            type="password"
                            placeholder={
                              hasApiKey
                                ? `Saved (${maskedApiKey})`
                                : "Optional locally"
                            }
                            value={apiKey}
                            onChange={(e) => setApiKey(e.target.value)}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 items-start">
                      <div className="space-y-1.5 sm:col-span-3">
                        <Label htmlFor="ai-instructions">
                          Global System Instructions
                        </Label>
                        <Textarea
                          id="ai-instructions"
                          rows={2}
                          placeholder="Optional defaults (your academic profile is already injected automatically)..."
                          value={customInstructions}
                          onChange={(e) => setCustomInstructions(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="ai-temp">Temperature</Label>
                        <Input
                          id="ai-temp"
                          type="number"
                          step="0.1"
                          min={0}
                          max={1.5}
                          value={temperature}
                          onChange={(e) => setTemperature(Number(e.target.value))}
                        />
                      </div>
                    </div>

                    <div
                      onClick={() => setDebugMode(!debugMode)}
                      className="flex items-center justify-between gap-4 rounded-xl border border-glass-border bg-white/[0.02] p-4 cursor-pointer"
                    >
                      <div className="space-y-0.5 text-xs">
                        <p className="font-semibold text-foreground">
                          AI Debug Mode — Live Reasoning Stream
                        </p>
                        <p className="text-muted-foreground">
                          Display live thinking tokens and inspectable prompt traces across AI tools.
                        </p>
                      </div>
                      <div onClick={(e) => e.stopPropagation()}>
                        <StudioSwitch
                          id="ai-debug-mode"
                          checked={debugMode}
                          ariaLabel="Toggle AI Debug Mode"
                          onCheckedChange={setDebugMode}
                        />
                      </div>
                    </div>
                  </div>

                  {testReply && (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-300 flex items-start gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{testReply}</span>
                    </div>
                  )}

                  <div className="flex items-center gap-3 flex-wrap pt-2 border-t border-glass-border/50">
                    <Button type="submit" variant="glow" disabled={savingAi}>
                      {savingAi ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" /> Saving...
                        </>
                      ) : (
                        <>
                          <Save className="h-4 w-4" /> Save AI Settings
                        </>
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={testConnection}
                      disabled={testingAi}
                    >
                      {testingAi ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" /> Testing...
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-4 w-4 text-primary" /> Test Connection
                        </>
                      )}
                    </Button>
                    {isLocalLlmBaseUrl(baseUrl) && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={testBrowserConnection}
                        disabled={testingBrowserAi}
                      >
                        {testingBrowserAi ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" /> Testing Browser...
                          </>
                        ) : (
                          <>
                            <Wifi className="h-4 w-4 text-primary" /> Test Browser Connection
                          </>
                        )}
                      </Button>
                    )}
                    <AiLogsButton
                      size="default"
                      label="Inspect AI Logs"
                      forceVisible={debugMode}
                    />
                  </div>
                </form>
              </div>
            </div>
          )}

          {section === "notifications" && (
            <div className="studio-shell">
              <div className="px-6 py-4 border-b border-glass-border/60 bg-muted/20 flex items-center justify-between flex-wrap gap-2">
                <div className="space-y-0.5">
                  <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                    <Bell className="h-4 w-4 text-primary" />
                    PWA &amp; Push Notifications
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Install StudySync cleanly and configure lead reminders before classes and deadlines.
                  </p>
                </div>
                <Badge variant={subCount > 0 ? "success" : "outline"}>
                  {subCount} device{subCount === 1 ? "" : "s"} active
                </Badge>
              </div>

              <div className="p-6 space-y-5">
                <div className="rounded-xl border border-glass-border bg-white/[0.03] p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1 text-xs">
                      <p className="font-semibold text-foreground flex items-center gap-1.5 flex-wrap">
                        <Smartphone className="h-3.5 w-3.5 text-primary" />
                        This Device
                        <span className="text-[10px] px-2 py-0.5 rounded-full border border-glass-border text-muted-foreground font-normal">
                          Permission: {notifPerm}
                        </span>
                        {localFallbackActive && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 font-normal">
                            Desktop Alerts On
                          </span>
                        )}
                      </p>
                      <p className="text-muted-foreground">
                        Register this browser for background Web Push and open-app desktop reminders.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                      {installPrompt && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={handleInstallApp}
                        >
                          <Smartphone className="h-3.5 w-3.5 text-primary" /> Install App
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="glow"
                        onClick={handleEnablePushOnDevice}
                        disabled={savingNotifs}
                      >
                        <Bell className="h-3.5 w-3.5" />{" "}
                        {savingNotifs ? "Registering..." : "Enable Push"}
                      </Button>
                      {(subCount > 0 || (localFallbackActive && notifPerm === "granted")) && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={sendTestPush}
                          disabled={testingPush}
                        >
                          {testingPush ? "Sending..." : "Test Alert"}
                        </Button>
                      )}
                    </div>
                  </div>
                  {pushDiagnostic && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200 leading-relaxed">
                      {pushDiagnostic}
                    </div>
                  )}
                </div>

                <form onSubmit={saveNotifPreferences} className="space-y-5">
                  <div
                    onClick={() => setNotifEnabled(!notifEnabled)}
                    className="rounded-xl border border-glass-border bg-white/[0.02] p-4 flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <span className="text-xs font-semibold text-foreground">
                      Enable automated class &amp; deadline reminders
                    </span>
                    <div onClick={(e) => e.stopPropagation()}>
                      <StudioSwitch
                        checked={notifEnabled}
                        onCheckedChange={setNotifEnabled}
                        ariaLabel="Enable automated reminders"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="notif-class-mins">
                        Notify before class/lab (min)
                      </Label>
                      <Input
                        id="notif-class-mins"
                        type="number"
                        min={1}
                        max={180}
                        value={classLeadMinutes}
                        onChange={(e) => setClassLeadMinutes(Number(e.target.value))}
                      />
                      <div className="flex items-center gap-1.5">
                        {[5, 10, 15, 30].map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setClassLeadMinutes(m)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer transition-colors ${
                              classLeadMinutes === m
                                ? "bg-primary/20 border-primary/50 text-accent"
                                : "border-glass-border text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {m}m
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="notif-dl-hours">
                        Notify before deadline (hours)
                      </Label>
                      <Input
                        id="notif-dl-hours"
                        type="number"
                        min={1}
                        max={168}
                        value={deadlineLeadHours}
                        onChange={(e) =>
                          setDeadlineLeadHours(Number(e.target.value))
                        }
                      />
                      <div className="flex items-center gap-1.5">
                        {[
                          { h: 6, label: "6h" },
                          { h: 12, label: "12h" },
                          { h: 24, label: "24h" },
                          { h: 48, label: "48h" },
                        ].map((opt) => (
                          <button
                            key={opt.h}
                            type="button"
                            onClick={() => setDeadlineLeadHours(opt.h)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer transition-colors ${
                              deadlineLeadHours === opt.h
                                ? "bg-primary/20 border-primary/50 text-accent"
                                : "border-glass-border text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <Button type="submit" variant="glow" size="sm" disabled={savingNotifs}>
                    <Save className="h-3.5 w-3.5" /> Save Notification Timing
                  </Button>
                </form>
              </div>
            </div>
          )}

          {section === "timer" && (
            <div className="studio-shell">
              <div className="px-6 py-4 border-b border-glass-border/60 bg-muted/20 space-y-0.5">
                <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                  <Clock className="h-4 w-4 text-primary" />
                  Pomodoro Timer Defaults
                </h2>
                <p className="text-xs text-muted-foreground">
                  Default focus &amp; recovery block durations across your workspace.
                </p>
              </div>
              <div className="p-6">
                <form onSubmit={savePomodoroPrefs} className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="set-focus">Focus (min)</Label>
                      <Input
                        id="set-focus"
                        type="number"
                        min={1}
                        max={120}
                        value={focusMinutes}
                        onChange={(e) => setFocusMinutes(Number(e.target.value))}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="set-short">Short Break (min)</Label>
                      <Input
                        id="set-short"
                        type="number"
                        min={1}
                        max={30}
                        value={shortBreakMinutes}
                        onChange={(e) =>
                          setShortBreakMinutes(Number(e.target.value))
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="set-long">Long Break (min)</Label>
                      <Input
                        id="set-long"
                        type="number"
                        min={1}
                        max={60}
                        value={longBreakMinutes}
                        onChange={(e) =>
                          setLongBreakMinutes(Number(e.target.value))
                        }
                      />
                    </div>
                  </div>
                  <Button type="submit" variant="glow" size="sm">
                    <Save className="h-3.5 w-3.5" /> Save Timer Defaults
                  </Button>
                </form>
              </div>
            </div>
          )}

          {section === "account" && (
            <div className="studio-shell">
              <div className="px-6 py-4 border-b border-glass-border/60 bg-muted/20">
                <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
                  <Shield className="h-4 w-4 text-emerald-400" />
                  Account Session
                </h2>
              </div>
              <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Signed in as {session?.user?.name || "Student"}
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {session?.user?.email}
                  </p>
                </div>
                <Button variant="destructive" size="sm" onClick={handleSignOut}>
                  <LogOut className="h-4 w-4" /> Sign Out
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
