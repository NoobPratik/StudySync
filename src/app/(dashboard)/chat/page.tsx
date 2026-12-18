"use client";

import {
  Suspense,
  useEffect,
  useState,
  useRef,
  useCallback,
  useMemo,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  Bot,
  Send,
  Plus,
  Trash2,
  Loader2,
  Sparkles,
  FileText,
  User,
  Globe,
  Maximize2,
  Minimize2,
  CheckCircle2,
  Circle,
  Brain,
  ClipboardList,
  ArrowRight,
  RotateCcw,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  MessageSquare,
  X,
  BookOpen,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Square,
  FileDown,
  SlidersHorizontal,
  Paperclip,
  Upload,
  FolderOpen,
  Cpu,
  KeyRound,
  Check,
  Image as ImageIcon,
  AlertTriangle,
  Copy,
  Wifi,
} from "lucide-react";
import { AiDebugPanel } from "@/components/ui/ai-debug-panel";
import { AiLogsButton } from "@/components/ui/ai-logs-dialog";
import {
  exportConversationAsPdf,
  type PdfStudentMeta,
} from "@/lib/export-pdf";
import {
  BUILTIN_AI_PRESETS,
  formatContextShort,
  getProviderKeyFromBaseUrl,
  isCloudProviderUrl,
  type AiPreset,
} from "@/lib/ai-presets";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { StudioSwitch } from "@/components/ui/studio-controls";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { useElapsedSeconds } from "@/hooks/use-elapsed-timer";
import { readSseStream } from "@/lib/sse-client";
import {
  getLocalCorsSetupInstructions,
  isLocalLlmBaseUrl,
  LocalLlmRelayError,
  runLocalLlmChatRelay,
  testBrowserLocalLlmConnection,
  type LocalLlmErrorInfo,
} from "@/lib/local-llm-relay";
import { useAiStatus } from "@/hooks/use-ai-status";
import { cn } from "@/lib/utils";

interface TopicItem {
  id: string;
  name: string;
  isCompleted: boolean;
  order: number;
}

interface ModuleItem {
  id: string;
  name: string;
  order: number;
  topics: TopicItem[];
}

interface SubjectItem {
  id: string;
  name: string;
  code: string | null;
  color: string;
  modules: ModuleItem[];
}

interface NoteSummary {
  id: string;
  title: string;
  fileName: string;
  subjectId: string | null;
  subject?: { id: string; name: string; code: string | null } | null;
}

interface ChatAttachment {
  id: string;
  kind: "document" | "image" | "note";
  fileName: string;
  mimeType?: string;
  charCount?: number;
  pageCount?: number | null;
  extractedText?: string;
  imageDataUrl?: string;
  noteId?: string;
}

interface OpenedNote {
  id: string;
  title: string;
  fileName: string;
  subjectName: string | null;
}

interface WebSource {
  title: string;
  url: string;
}

interface MessageMetadata {
  action?: string;
  subjectId?: string | null;
  subjectName?: string | null;
  moduleId?: string | null;
  moduleName?: string | null;
  topicId?: string | null;
  topicName?: string | null;
  openedNotes?: OpenedNote[];
  webSources?: WebSource[];
  attachments?: Array<{
    id: string;
    kind: string;
    fileName: string;
    noteId?: string;
  }>;
  model?: string;
}

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  metadata?: string | null;
  createdAt: string;
}

interface Thread {
  id: string;
  title: string;
  subjectId: string | null;
  moduleId: string | null;
  topicId: string | null;
  mode: string;
  attachmentsJson?: string | null;
  subject?: { id: string; name: string; code: string | null; color: string } | null;
  module?: { id: string; name: string; topics: TopicItem[] } | null;
  topic?: { id: string; name: string; isCompleted: boolean; order: number } | null;
  messages: Message[];
}

type TutorAction = "chat" | "explain" | "quiz" | "mock" | "regenerate";

function parseMeta(raw?: string | null): MessageMetadata {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as MessageMetadata;
  } catch {
    return {};
  }
}

function parseThreadAttachments(raw?: string | null): ChatAttachment[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr) ? (arr as ChatAttachment[]) : [];
  } catch {
    return [];
  }
}

function ChatWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { aiEnabled, loaded: aiStatusLoaded } = useAiStatus();

  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [notesList, setNotesList] = useState<NoteSummary[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);

  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("AUTO");
  const [selectedModuleId, setSelectedModuleId] = useState<string>("NONE");
  const [selectedTopicId, setSelectedTopicId] = useState<string>("NONE");

  const [input, setInput] = useState("");
  const [useWebSearch, setUseWebSearch] = useState(false);
  const [useThinking, setUseThinking] = useState(false);
  const [prefsLoaded, setPrefsLoaded] = useState(false);

  const useThinkingRef = useRef(false);
  const useWebSearchRef = useRef(false);

  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [notePickerOpen, setNotePickerOpen] = useState(false);
  const [noteSearchQuery, setNoteSearchQuery] = useState("");
  const uploadTargetRef = useRef<{ saveToNotes: boolean }>({ saveToNotes: false });
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement>(null);

  // AI Presets state
  const [aiModelName, setAiModelName] = useState<string>("AI Model");
  const [aiBaseUrl, setAiBaseUrl] = useState<string>("");
  const [aiContextWindow, setAiContextWindow] = useState<number>(32768);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [savedPresets, setSavedPresets] = useState<AiPreset[]>([]);
  const [hiddenBuiltinPresets, setHiddenBuiltinPresets] = useState<string[]>([]);
  const [providerKeyStatus, setProviderKeyStatus] = useState<
    Record<string, { hasKey: boolean; maskedKey: string }>
  >({});
  const [switchingPreset, setSwitchingPreset] = useState(false);

  // Chat grouping in sidebar
  const [chatGroupBy, setChatGroupBy] = useState<"subject" | "module">("subject");
  const [collapsedChatGroups, setCollapsedChatGroups] = useState<Record<string, boolean>>({});

  const [sending, setSending] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const [streamingReply, setStreamingReply] = useState("");
  const [streamingThinking, setStreamingThinking] = useState("");
  const [streamingPrompt, setStreamingPrompt] = useState("");
  const [debugModeActive, setDebugModeActive] = useState(false);
  const [debugModel, setDebugModel] = useState("");
  const [loading, setLoading] = useState(true);

  const [lastOpenedNotes, setLastOpenedNotes] = useState<OpenedNote[]>([]);
  const [lastWebSources, setLastWebSources] = useState<WebSource[]>([]);
  const [localCorsAlert, setLocalCorsAlert] = useState<LocalLlmErrorInfo | null>(null);
  const [testingCorsAlert, setTestingCorsAlert] = useState(false);
  const [copiedCorsCmdId, setCopiedCorsCmdId] = useState<string | null>(null);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [mobileScopeOpen, setMobileScopeOpen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<"ROADMAP" | "CHATS">("ROADMAP");

  const elapsed = useElapsedSeconds(sending);
  const bottomRef = useRef<HTMLDivElement>(null);
  const autoTriggeredRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const [studentMeta, setStudentMeta] = useState<PdfStudentMeta | null>(null);

  // Hydrate persistent preferences (Think, Web, Sidebar collapse)
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const savedCol = localStorage.getItem("studysync_chat_sidebar_collapsed");
        if (savedCol === "true") setSidebarCollapsed(true);

        const savedThink = localStorage.getItem("studysync_chat_think");
        if (savedThink === "true") {
          useThinkingRef.current = true;
          setUseThinking(true);
        }

        const savedWeb = localStorage.getItem("studysync_chat_web");
        if (savedWeb === "true") {
          useWebSearchRef.current = true;
          setUseWebSearch(true);
        }
      } catch {
        // Ignore storage errors
      } finally {
        if (active) setPrefsLoaded(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const setPersistentThinking = useCallback((next: boolean) => {
    useThinkingRef.current = next;
    setUseThinking(next);
    try {
      localStorage.setItem("studysync_chat_think", String(next));
    } catch {
      // Ignore
    }
  }, []);

  const setPersistentWebSearch = useCallback((next: boolean) => {
    useWebSearchRef.current = next;
    setUseWebSearch(next);
    try {
      localStorage.setItem("studysync_chat_web", String(next));
    } catch {
      // Ignore
    }
  }, []);

  const toggleSidebar = useCallback(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileDrawerOpen((v) => !v);
      return;
    }
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("studysync_chat_sidebar_collapsed", String(next));
      } catch {
        // Ignore
      }
      return next;
    });
  }, []);

  const loadAiConfig = useCallback(async () => {
    try {
      const res = await fetch("/api/ai/config");
      if (!res.ok) return;
      const data = await res.json();
      if (!data?.config) return;
      setAiModelName(data.config.model || "AI Model");
      setAiBaseUrl(data.config.baseUrl || "");
      setAiContextWindow(data.config.contextWindow || 32768);
      setActivePresetId(data.config.activePresetId || null);
      setSavedPresets(data.config.savedPresets || []);
      setHiddenBuiltinPresets(data.config.hiddenBuiltinPresets || []);
      setProviderKeyStatus(data.config.providerKeyStatus || {});
    } catch {
      // Ignore
    }
  }, []);

  const stopGeneration = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  }, []);

  useEffect(() => {
    let active = true;
    const isStudyLaunch =
      searchParams.get("study") === "1" || searchParams.get("auto") === "1";

    Promise.all([
      fetch("/api/ai/chat"),
      fetch("/api/subjects"),
      fetch("/api/profile"),
      fetch("/api/notes"),
    ])
      .then(async ([cRes, sRes, pRes, nRes]) => {
        if (!active) return;
        let loadedSubjects: SubjectItem[] = [];
        if (sRes.ok) {
          const sJson = await sRes.json();
          loadedSubjects = sJson.subjects || [];
          setSubjects(loadedSubjects);
        }
        if (nRes.ok) {
          const nJson = await nRes.json();
          setNotesList(nJson.notes || []);
        }
        if (pRes.ok) {
          const pJson = await pRes.json();
          if (pJson?.user) {
            setStudentMeta({
              name: pJson.user.name,
              institution: pJson.profile?.institution || null,
              program: pJson.profile?.program || null,
              branch: pJson.profile?.branch || null,
              year: pJson.profile?.year || null,
              semester: pJson.profile?.semester || null,
              section: pJson.profile?.section || null,
              rollNo: pJson.profile?.rollNo || null,
              usn: pJson.profile?.usn || null,
            });
          }
        }
        if (cRes.ok) {
          const cJson = await cRes.json();
          const list: Thread[] = cJson.threads || [];
          setThreads(list);
          if (list.length > 0 && !isStudyLaunch) {
            const first = list[0];
            setActiveThreadId(first.id);
            if (first.subjectId) setSelectedSubjectId(first.subjectId);
            if (first.moduleId) setSelectedModuleId(first.moduleId);
            if (first.topicId) setSelectedTopicId(first.topicId);
            if (first.moduleId) setSidebarTab("ROADMAP");
            else setSidebarTab("CHATS");
          } else if (!isStudyLaunch) {
            setSelectedSubjectId("AUTO");
          }
        }
      })
      .catch(() => {
        if (active) toast.error("Failed to load study chat");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    queueMicrotask(() => {
      if (active) loadAiConfig();
    });
    const onAiUpdated = () => loadAiConfig();
    window.addEventListener("ai-config-updated", onAiUpdated);

    return () => {
      active = false;
      window.removeEventListener("ai-config-updated", onAiUpdated);
    };
  }, [searchParams, loadAiConfig]);

  // Lock body scroll & hide app shell sidebar when fullscreen is active
  useEffect(() => {
    if (!isFullscreen) {
      document.documentElement.removeAttribute("data-chat-fullscreen");
      return;
    }
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.setAttribute("data-chat-fullscreen", "true");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.documentElement.removeAttribute("data-chat-fullscreen");
      window.removeEventListener("keydown", onKey);
    };
  }, [isFullscreen]);

  // Auto-resize composer textarea cleanly
  useEffect(() => {
    const el = composerTextareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [input]);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) || null,
    [threads, activeThreadId],
  );

  const threadAttachments = useMemo(
    () => parseThreadAttachments(activeThread?.attachmentsJson),
    [activeThread?.attachmentsJson],
  );

  const selectedSubject = useMemo(
    () =>
      selectedSubjectId !== "AUTO"
        ? subjects.find((s) => s.id === selectedSubjectId) || null
        : null,
    [subjects, selectedSubjectId],
  );

  const selectedModule = useMemo(
    () =>
      selectedSubject && selectedModuleId !== "NONE"
        ? selectedSubject.modules.find((m) => m.id === selectedModuleId) || null
        : null,
    [selectedSubject, selectedModuleId],
  );

  const selectedTopic = useMemo(
    () =>
      selectedModule && selectedTopicId !== "NONE"
        ? selectedModule.topics.find((t) => t.id === selectedTopicId) || null
        : null,
    [selectedModule, selectedTopicId],
  );

  const activeTopicIndex = useMemo(() => {
    if (!selectedModule || !selectedTopic) return -1;
    return selectedModule.topics.findIndex((t) => t.id === selectedTopic.id);
  }, [selectedModule, selectedTopic]);

  const nextTopicInModule = useMemo(() => {
    if (!selectedModule || activeTopicIndex === -1) return null;
    if (activeTopicIndex + 1 < selectedModule.topics.length) {
      return selectedModule.topics[activeTopicIndex + 1];
    }
    return null;
  }, [selectedModule, activeTopicIndex]);

  const nextUncompletedTopic = useMemo(() => {
    if (!selectedModule) return null;
    if (activeTopicIndex !== -1) {
      const after = selectedModule.topics
        .slice(activeTopicIndex + 1)
        .find((t) => !t.isCompleted);
      if (after) return after;
    }
    return (
      selectedModule.topics.find(
        (t) => !t.isCompleted && t.id !== selectedTopic?.id,
      ) || nextTopicInModule
    );
  }, [selectedModule, activeTopicIndex, selectedTopic, nextTopicInModule]);

  const activePresetLabel = useMemo(() => {
    const all = [...savedPresets, ...BUILTIN_AI_PRESETS];
    const matched =
      (activePresetId ? all.find((p) => p.id === activePresetId) : null) ||
      all.find((p) => p.baseUrl === aiBaseUrl && p.model === aiModelName);
    if (matched) return matched.name;
    return aiModelName;
  }, [savedPresets, activePresetId, aiBaseUrl, aiModelName]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeThread?.messages.length, sending, streamingReply]);

  const handleApplyPreset = useCallback(
    async (preset: AiPreset) => {
      if (switchingPreset) return;
      setSwitchingPreset(true);
      try {
        const res = await fetch("/api/ai/config", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "apply_preset", presetId: preset.id }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to switch preset");
        if (json.config) {
          setAiModelName(json.config.model || preset.model);
          setAiBaseUrl(json.config.baseUrl || preset.baseUrl);
          setLocalCorsAlert(null);
          setAiContextWindow(json.config.contextWindow || preset.contextWindow);
          setActivePresetId(json.config.activePresetId || preset.id);
          setSavedPresets(json.config.savedPresets || []);
          if (json.config.hiddenBuiltinPresets) {
            setHiddenBuiltinPresets(json.config.hiddenBuiltinPresets);
          }
          setProviderKeyStatus(json.config.providerKeyStatus || {});
        }
        window.dispatchEvent(new CustomEvent("ai-config-updated"));
        if (json.needsApiKey) {
          toast.warning(
            `${preset.name} selected — add your API key in AI Settings to send requests.`,
            {
              action: {
                label: "Open Settings",
                onClick: () => router.push("/settings?section=ai"),
              },
            },
          );
        } else {
          toast.success(`Switched to ${preset.name}`);
        }
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Could not switch AI preset",
        );
      } finally {
        setSwitchingPreset(false);
      }
    },
    [switchingPreset, router],
  );

  const handleFileUpload = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      const saveToNotes = uploadTargetRef.current.saveToNotes;
      setUploadingAttachment(true);
      try {
        for (const file of Array.from(files).slice(0, 4)) {
          const fd = new FormData();
          fd.append("file", file);
          fd.append("saveToNotes", String(saveToNotes));
          if (selectedSubjectId !== "AUTO") {
            fd.append("subjectId", selectedSubjectId);
          }

          const res = await fetch("/api/ai/chat/attachments", {
            method: "POST",
            body: fd,
          });
          const json = await res.json();
          if (!res.ok) {
            toast.error(json.error || `Failed to attach ${file.name}`);
            continue;
          }
          if (json.attachment) {
            setPendingAttachments((prev) => [...prev.slice(-7), json.attachment]);
            if (saveToNotes && json.attachment.noteId) {
              fetch("/api/notes")
                .then((r) => (r.ok ? r.json() : null))
                .then((d) => d?.notes && setNotesList(d.notes))
                .catch(() => {});
              toast.success(`Saved & attached "${file.name}"`);
            } else {
              toast.success(`Attached "${file.name}"`);
            }
          }
        }
      } catch {
        toast.error("Failed to process attachment");
      } finally {
        setUploadingAttachment(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    },
    [selectedSubjectId],
  );

  const removeThreadAttachment = useCallback(
    async (attId: string) => {
      if (!activeThread) return;
      const next = threadAttachments.filter((a) => a.id !== attId);
      setThreads((prev) =>
        prev.map((t) =>
          t.id === activeThread.id
            ? {
                ...t,
                attachmentsJson: next.length > 0 ? JSON.stringify(next) : null,
              }
            : t,
        ),
      );
      try {
        await fetch("/api/ai/chat", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            threadId: activeThread.id,
            attachments: next,
          }),
        });
      } catch {
        toast.error("Failed to remove attachment");
      }
    },
    [activeThread, threadAttachments],
  );

  const sendTutorRequest = useCallback(
    async (opts: {
      action: TutorAction;
      message?: string;
      subjectId?: string | null;
      moduleId?: string | null;
      topicId?: string | null;
      forceNewThread?: boolean;
      displayLabel?: string;
    }) => {
      if (sending) return;

      const resolvedSub =
        opts.subjectId !== undefined
          ? opts.subjectId
          : selectedSubjectId !== "AUTO"
            ? selectedSubjectId
            : null;
      const resolvedMod =
        opts.moduleId !== undefined
          ? opts.moduleId
          : selectedModuleId !== "NONE"
            ? selectedModuleId
            : null;
      const resolvedTop =
        opts.topicId !== undefined
          ? opts.topicId
          : selectedTopicId !== "NONE"
            ? selectedTopicId
            : null;

      const content = (opts.message ?? input).trim();
      const attachmentsToSend = [...pendingAttachments];
      if (opts.action === "chat" && !content && attachmentsToSend.length === 0) {
        return;
      }

      const activeThreadObj = threads.find((t) => t.id === activeThreadId) || null;
      const switchedAwayFromThreadTopic = Boolean(
        activeThreadObj &&
          activeThreadObj.messages.length > 0 &&
          (activeThreadObj.topicId || null) !== (resolvedTop || null),
      );
      const shouldStartNewThread =
        Boolean(opts.forceNewThread) || switchedAwayFromThreadTopic;

      const targetThreadId = shouldStartNewThread ? null : activeThreadId;
      if (shouldStartNewThread) {
        setActiveThreadId(null);
      }

      const pendingLabel =
        opts.displayLabel ||
        (opts.action === "explain"
          ? "Explaining topic from your course notes..."
          : opts.action === "regenerate"
            ? "Regenerating explanation..."
            : opts.action === "quiz"
              ? "Preparing check-for-understanding quiz..."
              : opts.action === "mock"
                ? "Generating exam mock questions..."
                : content ||
                  `Attached: ${attachmentsToSend.map((a) => a.fileName).join(", ")}`);

      setPendingPrompt(pendingLabel);
      setStreamingReply("");
      setStreamingThinking("");
      setStreamingPrompt("");
      setLastOpenedNotes([]);
      setLastWebSources([]);
      setLocalCorsAlert(null);
      setSending(true);
      if (opts.action === "chat" && !opts.message) setInput("");
      if (attachmentsToSend.length > 0) setPendingAttachments([]);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      let activeBaseUrl = aiBaseUrl;
      if (!activeBaseUrl) {
        try {
          const cfgRes = await fetch("/api/ai/config", { signal: controller.signal });
          if (cfgRes.ok) {
            const cfgJson = await cfgRes.json();
            if (cfgJson?.config?.baseUrl) {
              activeBaseUrl = cfgJson.config.baseUrl;
              setAiBaseUrl(activeBaseUrl);
            }
          }
        } catch {
          // Ignore and let main request proceed
        }
      }

      const useBrowserLocalRelay = isLocalLlmBaseUrl(activeBaseUrl);

      if (useBrowserLocalRelay) {
        const relayStartedAt = Date.now();
        let partialReply = "";
        let partialThinking = "";
        let preparedSavePayload: Record<string, unknown> | null = null;
        let preparedModel = aiModelName || "local-llm";

        try {
          const prepRes = await fetch("/api/ai/chat/prepare", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              threadId: targetThreadId,
              subjectId: resolvedSub,
              moduleId: resolvedMod,
              topicId: resolvedTop,
              action: opts.action,
              message: content,
              attachments: attachmentsToSend,
              useWebSearch: useWebSearchRef.current,
              think: useThinkingRef.current,
            }),
          });

          if (!prepRes.ok) {
            const err = await prepRes.json().catch(() => ({}));
            throw new Error(err.error || "Failed to prepare tutor request");
          }

          const prep = await prepRes.json();
          preparedSavePayload = prep.savePayload || null;
          if (prep.relay?.model) preparedModel = prep.relay.model;

          if (prep.meta) {
            if (prep.meta.openedNotes) setLastOpenedNotes(prep.meta.openedNotes);
            if (prep.meta.webSources) setLastWebSources(prep.meta.webSources);
            if (prep.meta.debugMode !== undefined) {
              setDebugModeActive(prep.meta.debugMode);
            }
            if (prep.meta.model) setDebugModel(prep.meta.model);
            if (prep.meta.promptPreview) setStreamingPrompt(prep.meta.promptPreview);
            if (prep.meta.subject?.id) setSelectedSubjectId(prep.meta.subject.id);
            if (prep.meta.module?.id) setSelectedModuleId(prep.meta.module.id);
            if (prep.meta.topic?.id) setSelectedTopicId(prep.meta.topic.id);
          }

          const relayResult = await runLocalLlmChatRelay({
            baseUrl: prep.relay.baseUrl,
            apiKey: prep.relay.apiKey,
            model: prep.relay.model,
            messages: prep.relay.messages,
            tools: prep.relay.tools,
            think: prep.relay.think,
            temperature: prep.relay.temperature,
            topP: prep.relay.topP,
            presencePenalty: prep.relay.presencePenalty,
            repeatPenalty: prep.relay.repeatPenalty,
            maxTokens: prep.relay.maxTokens,
            maxThinkingChars: prep.relay.maxThinkingChars,
            timeoutSeconds: prep.relay.timeoutSeconds,
            maxToolRounds: 5,
            termId: prep.relay.termId,
            subjectId: prep.relay.subjectId,
            initialOpenedNotes: prep.relay.openedNotes,
            signal: controller.signal,
            onThinking: (txt) => {
              partialThinking += txt;
              setStreamingThinking((prev) => prev + txt);
            },
            onToken: (tok) => {
              partialReply += tok;
              setStreamingReply((prev) => prev + tok);
            },
            onToolProgress: (_summary, nextOpened) => {
              setLastOpenedNotes(nextOpened);
            },
          });

          const saveRes = await fetch("/api/ai/chat/save", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...(prep.savePayload || {}),
              status: "SUCCESS",
              reply: relayResult.content,
              thinking: relayResult.thinking,
              model: relayResult.model,
              durationMs: relayResult.durationMs,
              openedNotes: relayResult.openedNotes,
            }),
          });

          const saveJson = await saveRes.json().catch(() => ({}));
          if (!saveRes.ok) {
            throw new Error(saveJson.error || "Failed to save tutor reply");
          }

          const updated = saveJson.thread as Thread | undefined;
          if (updated) {
            setThreads((prev) => {
              const exists = prev.some((t) => t.id === updated.id);
              return exists
                ? prev.map((t) => (t.id === updated.id ? updated : t))
                : [updated, ...prev];
            });
            setActiveThreadId(updated.id);
            if (updated.subjectId) setSelectedSubjectId(updated.subjectId);
            if (updated.moduleId) setSelectedModuleId(updated.moduleId);
            if (updated.topicId) setSelectedTopicId(updated.topicId);
          }
          if (saveJson.openedNotes) setLastOpenedNotes(saveJson.openedNotes);
          if (saveJson.webSources) setLastWebSources(saveJson.webSources);
        } catch (err) {
          const isAbort =
            (err instanceof DOMException && err.name === "AbortError") ||
            (err instanceof LocalLlmRelayError && err.info.kind === "abort");

          if (preparedSavePayload) {
            fetch("/api/ai/chat/save", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                ...preparedSavePayload,
                status: isAbort ? "STOPPED" : "ERROR",
                reply: partialReply.trim(),
                thinking: partialThinking.trim(),
                model: preparedModel,
                durationMs: Date.now() - relayStartedAt,
                errorMessage: isAbort
                  ? "Stopped by user"
                  : err instanceof Error
                    ? err.message
                    : "Local LLM relay failed",
              }),
            }).catch(() => {});
          }

          if (isAbort) {
            toast.info("Generation stopped");
          } else if (
            err instanceof LocalLlmRelayError &&
            err.info.isCorsOrNetwork
          ) {
            setLocalCorsAlert(err.info);
            toast.error("Local LLM connection blocked by browser CORS / network policy");
          } else {
            toast.error(err instanceof Error ? err.message : "Tutor request failed");
          }
        } finally {
          abortControllerRef.current = null;
          setPendingPrompt(null);
          setStreamingReply("");
          setSending(false);
        }
        return;
      }

      try {
        const res = await fetch("/api/ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            threadId: targetThreadId,
            subjectId: resolvedSub,
            moduleId: resolvedMod,
            topicId: resolvedTop,
            action: opts.action,
            message: content,
            attachments: attachmentsToSend,
            useWebSearch: useWebSearchRef.current,
            think: useThinkingRef.current,
            stream: true,
          }),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || "Failed to reach tutor");
        }

        await readSseStream<
          {
            subject?: { id: string } | null;
            module?: { id: string } | null;
            topic?: { id: string } | null;
            openedNotes?: OpenedNote[];
            webSources?: WebSource[];
            debugMode?: boolean;
            model?: string;
            promptPreview?: string;
          },
          {
            thread: Thread;
            openedNotes?: OpenedNote[];
            webSources?: WebSource[];
          }
        >(res, {
          onMeta: (meta) => {
            if (meta.openedNotes) setLastOpenedNotes(meta.openedNotes);
            if (meta.webSources) setLastWebSources(meta.webSources);
            if (meta.debugMode !== undefined) setDebugModeActive(meta.debugMode);
            if (meta.model) setDebugModel(meta.model);
            if (meta.promptPreview) setStreamingPrompt(meta.promptPreview);
            if (meta.subject?.id) setSelectedSubjectId(meta.subject.id);
            if (meta.module?.id) setSelectedModuleId(meta.module.id);
            if (meta.topic?.id) setSelectedTopicId(meta.topic.id);
          },
          onThinking: (txt) => {
            setStreamingThinking((prev) => prev + txt);
          },
          onToken: (tok) => {
            setStreamingReply((prev) => prev + tok);
          },
          onDone: (done) => {
            const updated = done.thread;
            if (updated) {
              setThreads((prev) => {
                const exists = prev.some((t) => t.id === updated.id);
                return exists
                  ? prev.map((t) => (t.id === updated.id ? updated : t))
                  : [updated, ...prev];
              });
              setActiveThreadId(updated.id);
              if (updated.subjectId) setSelectedSubjectId(updated.subjectId);
              if (updated.moduleId) setSelectedModuleId(updated.moduleId);
              if (updated.topicId) setSelectedTopicId(updated.topicId);
            }
            if (done.openedNotes) setLastOpenedNotes(done.openedNotes);
            if (done.webSources) setLastWebSources(done.webSources);
          },
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          toast.info("Generation stopped");
        } else {
          toast.error(err instanceof Error ? err.message : "Tutor request failed");
        }
      } finally {
        abortControllerRef.current = null;
        setPendingPrompt(null);
        setStreamingReply("");
        setSending(false);
      }
    },
    [
      sending,
      selectedSubjectId,
      selectedModuleId,
      selectedTopicId,
      input,
      pendingAttachments,
      threads,
      activeThreadId,
      aiBaseUrl,
      aiModelName,
    ],
  );

  // Handle incoming ?study=1&subjectId=...&moduleId=...&topicId=... from /progress
  useEffect(() => {
    if (loading || !prefsLoaded) return;
    const isStudy = searchParams.get("study") === "1";
    const sId = searchParams.get("subjectId");
    const mId = searchParams.get("moduleId");
    const tId = searchParams.get("topicId");
    const auto = searchParams.get("auto");
    const topicName = searchParams.get("topic");

    if (isStudy && tId) {
      const sig = `${sId}|${mId}|${tId}`;
      if (autoTriggeredRef.current === sig) return;
      autoTriggeredRef.current = sig;

      const timer = setTimeout(() => {
        if (sId) setSelectedSubjectId(sId);
        if (mId) setSelectedModuleId(mId);
        setSelectedTopicId(tId);
        setSidebarTab("ROADMAP");
        if (typeof window !== "undefined" && window.innerWidth < 768) {
          setIsFullscreen(true);
        }

        const existingForTopic = threads.find((th) => th.topicId === tId);
        if (existingForTopic) {
          setActiveThreadId(existingForTopic.id);
        } else {
          setActiveThreadId(null);
        }
        setPendingAttachments([]);
        setLastOpenedNotes([]);
        setLastWebSources([]);
        router.replace("/chat");
      }, 0);
      return () => clearTimeout(timer);
    }

    if (auto === "1" && topicName) {
      const sig = `legacy|${topicName}`;
      if (autoTriggeredRef.current === sig) return;
      autoTriggeredRef.current = sig;

      const timer = setTimeout(() => {
        sendTutorRequest({
          action: "chat",
          message: `Explain "${topicName}" strictly using my uploaded notes.`,
          forceNewThread: true,
        });
        router.replace("/chat");
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [loading, prefsLoaded, searchParams, threads, sendTutorRequest, router]);

  function startNewChat(forceGlobal = false) {
    setActiveThreadId(null);
    if (forceGlobal) {
      setSelectedSubjectId("AUTO");
      setSelectedModuleId("NONE");
      setSelectedTopicId("NONE");
    }
    setPendingAttachments([]);
    setLastOpenedNotes([]);
    setLastWebSources([]);
    setMobileDrawerOpen(false);
  }

  function selectThread(t: Thread) {
    setActiveThreadId(t.id);
    setSelectedSubjectId(t.subjectId || "AUTO");
    setSelectedModuleId(t.moduleId || "NONE");
    setSelectedTopicId(t.topicId || "NONE");
    setPendingAttachments([]);
    setLastOpenedNotes([]);
    setLastWebSources([]);
    setMobileDrawerOpen(false);
  }

  async function deleteThread(id: string) {
    try {
      await fetch(`/api/ai/chat?threadId=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      setThreads((prev) => prev.filter((t) => t.id !== id));
      if (activeThreadId === id) setActiveThreadId(null);
      toast.success("Conversation deleted");
    } catch {
      toast.error("Failed to delete chat");
    }
  }

  async function toggleTopicDone(topic: TopicItem, nextState?: boolean) {
    const targetState = nextState ?? !topic.isCompleted;
    setSubjects((prev) =>
      prev.map((s) => ({
        ...s,
        modules: s.modules.map((m) => ({
          ...m,
          topics: m.topics.map((t) =>
            t.id === topic.id ? { ...t, isCompleted: targetState } : t,
          ),
        })),
      })),
    );
    try {
      const res = await fetch(`/api/topics/${topic.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isCompleted: targetState }),
      });
      if (!res.ok) throw new Error();
      return true;
    } catch {
      toast.error("Failed to update topic status");
      return false;
    }
  }

  async function handleMarkDoneAndNext() {
    if (!selectedTopic || !selectedModule || !selectedSubject) return;
    const ok = await toggleTopicDone(selectedTopic, true);
    if (!ok) return;

    const nextTarget = nextUncompletedTopic;
    if (nextTarget && nextTarget.id !== selectedTopic.id) {
      toast.success(
        `Completed "${selectedTopic.name}" — starting new chat for "${nextTarget.name}"`,
      );
      setSelectedTopicId(nextTarget.id);
      await sendTutorRequest({
        action: "explain",
        subjectId: selectedSubject.id,
        moduleId: selectedModule.id,
        topicId: nextTarget.id,
        forceNewThread: true,
        displayLabel: `Explain: ${nextTarget.name}`,
      });
    } else {
      toast.success(`Completed "${selectedTopic.name}"! Module finished.`);
    }
  }

  async function handleNextTopicOnly() {
    if (!nextTopicInModule || !selectedModule || !selectedSubject) return;
    setSelectedTopicId(nextTopicInModule.id);
    await sendTutorRequest({
      action: "explain",
      subjectId: selectedSubject.id,
      moduleId: selectedModule.id,
      topicId: nextTopicInModule.id,
      forceNewThread: true,
      displayLabel: `Explain: ${nextTopicInModule.name}`,
    });
  }

  function openTopicChatFromRoadmap(topic: TopicItem) {
    if (!selectedSubject || !selectedModule) return;
    setSelectedSubjectId(selectedSubject.id);
    setSelectedModuleId(selectedModule.id);
    setSelectedTopicId(topic.id);
    setMobileDrawerOpen(false);
    setPendingAttachments([]);
    setLastOpenedNotes([]);
    setLastWebSources([]);

    const existing = threads.find((th) => th.topicId === topic.id);
    if (existing) {
      setActiveThreadId(existing.id);
    } else {
      setActiveThreadId(null);
    }
  }

  async function handleRegenerateLast() {
    if (!activeThread || activeThread.messages.length === 0) return;
    const lastUser = [...activeThread.messages]
      .reverse()
      .find((m) => m.role === "user");
    const lastAssistant = [...activeThread.messages]
      .reverse()
      .find((m) => m.role === "assistant");
    const lastMeta = parseMeta(lastAssistant?.metadata);

    if (
      selectedTopic &&
      (lastMeta.action === "explain" || lastMeta.action === "regenerate")
    ) {
      await sendTutorRequest({
        action: "regenerate",
        topicId: selectedTopic.id,
        displayLabel: `Re-explain: ${selectedTopic.name}`,
      });
    } else if (lastMeta.action === "quiz" && selectedTopic) {
      await sendTutorRequest({
        action: "quiz",
        topicId: selectedTopic.id,
        displayLabel: `Quiz me on: ${selectedTopic.name}`,
      });
    } else if (lastMeta.action === "mock" && selectedTopic) {
      await sendTutorRequest({
        action: "mock",
        topicId: selectedTopic.id,
        displayLabel: `Mock exam questions: ${selectedTopic.name}`,
      });
    } else if (lastUser) {
      await sendTutorRequest({
        action: "chat",
        message: lastUser.content,
      });
    }
  }

  function handleExportFullConversationPdf() {
    const msgs = activeThread?.messages || [];
    if (msgs.length === 0) return;

    const turns = msgs.map((m) => {
      const meta = parseMeta(m.metadata);
      const renderedEl =
        m.role === "assistant"
          ? document.querySelector<HTMLElement>(
              `[data-chat-md="${CSS.escape(m.id)}"]`,
            )
          : null;
      const metaParts = [meta.topicName, meta.model].filter(Boolean);
      return {
        role: m.role,
        content: m.content,
        metaLabel: metaParts.length > 0 ? metaParts.join(" • ") : null,
        renderedHtml: renderedEl?.innerHTML || null,
      };
    });

    const ok = exportConversationAsPdf({
      title:
        selectedTopic?.name ||
        activeThread?.title ||
        "AI Tutor Study Session",
      subtitle: selectedModule?.name || null,
      subjectName: selectedSubject?.name || null,
      categoryLabel: `AI Tutor Conversation (${turns.length} messages)`,
      turns,
      student: studentMeta,
      includeStudentHeader: true,
    });
    if (!ok) toast.error("Could not prepare PDF print view");
  }

  const quickContinueTargets = useMemo(() => {
    const items: Array<{
      subject: SubjectItem;
      module: ModuleItem;
      topic: TopicItem;
    }> = [];
    for (const s of subjects) {
      for (const m of s.modules) {
        const next = m.topics.find((t) => !t.isCompleted);
        if (next) {
          items.push({ subject: s, module: m, topic: next });
          break;
        }
      }
      if (items.length >= 4) break;
    }
    return items;
  }, [subjects]);

  const threadsByTopicId = useMemo(() => {
    const map = new Map<string, Thread>();
    for (const t of threads) {
      if (t.topicId && !map.has(t.topicId)) {
        map.set(t.topicId, t);
      }
    }
    return map;
  }, [threads]);

  const existingThreadsForSelectedTopic = useMemo(() => {
    if (!selectedTopic) return [];
    return threads.filter((t) => t.topicId === selectedTopic.id);
  }, [threads, selectedTopic]);

  const filteredNotesForPicker = useMemo(() => {
    const q = noteSearchQuery.trim().toLowerCase();
    const scoped =
      selectedSubjectId !== "AUTO"
        ? notesList.filter((n) => n.subjectId === selectedSubjectId)
        : notesList;
    const pool = scoped.length > 0 ? scoped : notesList;
    if (!q) return pool;
    return pool.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.fileName.toLowerCase().includes(q),
    );
  }, [notesList, selectedSubjectId, noteSearchQuery]);

  const visibleBuiltinPresets = useMemo(
    () => BUILTIN_AI_PRESETS.filter((p) => !hiddenBuiltinPresets.includes(p.id)),
    [hiddenBuiltinPresets],
  );

  const groupedThreadSections = useMemo(() => {
    const groups = new Map<
      string,
      { key: string; label: string; subLabel?: string; color?: string; items: Thread[] }
    >();

    for (const t of threads) {
      if (chatGroupBy === "module") {
        const key = t.moduleId
          ? `mod:${t.moduleId}`
          : t.subjectId
            ? `sub:${t.subjectId}`
            : "general";
        const label = t.module?.name
          ? t.module.name
          : t.subject
            ? `${t.subject.name} (General)`
            : "Global Chats";
        const subLabel =
          t.module && t.subject ? t.subject.code || t.subject.name : undefined;
        const existing = groups.get(key);
        if (existing) {
          existing.items.push(t);
        } else {
          groups.set(key, {
            key,
            label,
            subLabel,
            color: t.subject?.color,
            items: [t],
          });
        }
      } else {
        const key = t.subjectId ? `sub:${t.subjectId}` : "general";
        const label = t.subject
          ? t.subject.name
          : "Global Chats";
        const subLabel = t.subject?.code || undefined;
        const existing = groups.get(key);
        if (existing) {
          existing.items.push(t);
        } else {
          groups.set(key, {
            key,
            label,
            subLabel,
            color: t.subject?.color,
            items: [t],
          });
        }
      }
    }

    return Array.from(groups.values());
  }, [threads, chatGroupBy]);

  const allDisplayPresets = useMemo(
    () => [
      ...savedPresets.map((p) => ({ ...p, group: "saved" as const })),
      ...visibleBuiltinPresets.map((p) => ({ ...p, group: "builtin" as const })),
    ],
    [savedPresets, visibleBuiltinPresets],
  );

  const sidebarContent = (
    <div className="flex flex-col h-full min-h-0">
      <div className="p-2.5 border-b border-glass-border/50 flex items-center justify-between gap-1.5">
        <div className="flex items-center rounded-lg bg-muted/60 p-0.5 flex-1">
          <button
            type="button"
            onClick={() => setSidebarTab("ROADMAP")}
            className={cn(
              "flex-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer",
              sidebarTab === "ROADMAP"
                ? "bg-primary/25 text-primary"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Roadmap
          </button>
          <button
            type="button"
            onClick={() => setSidebarTab("CHATS")}
            className={cn(
              "flex-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer",
              sidebarTab === "CHATS"
                ? "bg-primary/25 text-primary"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Chats ({threads.length})
          </button>
        </div>
        <Button
          size="icon"
          variant="ghost"
          className="h-8 w-8 shrink-0"
          onClick={() => startNewChat(false)}
          title="New Study Session"
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-1 min-h-0">
        {sidebarTab === "ROADMAP" ? (
          selectedModule ? (
            <>
              <div className="px-1 pb-2 border-b border-glass-border/40 mb-1.5">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground truncate">
                  {selectedSubject?.name}
                </p>
                <p className="text-xs font-semibold text-foreground mt-0.5 truncate">
                  {selectedModule.name}
                </p>
              </div>
              {selectedModule.topics.length === 0 ? (
                <p className="text-xs text-muted-foreground px-1 py-4">
                  No topics in this module yet.
                </p>
              ) : (
                selectedModule.topics.map((t, idx) => {
                  const isActive = selectedTopicId === t.id;
                  const existingTopicThread = threadsByTopicId.get(t.id);
                  return (
                    <div
                      key={t.id}
                      className={cn(
                        "flex items-start gap-2 rounded-lg px-2 py-1.5 text-xs border transition-colors",
                        isActive
                          ? "bg-primary/15 border-primary/40 text-foreground"
                          : t.isCompleted
                            ? "bg-emerald-500/5 border-emerald-500/20 text-muted-foreground"
                            : "border-transparent hover:bg-glass-hover text-foreground/90",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => toggleTopicDone(t)}
                        className="mt-0.5 shrink-0 cursor-pointer"
                        title={t.isCompleted ? "Mark incomplete" : "Mark done"}
                      >
                        {t.isCompleted ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Circle className="h-3.5 w-3.5 text-muted-foreground" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openTopicChatFromRoadmap(t)}
                        className="flex-1 text-left min-w-0 cursor-pointer"
                        title={
                          existingTopicThread
                            ? "Open existing chat for this topic"
                            : "Open topic chat"
                        }
                      >
                        <span className="text-[10px] font-mono text-muted-foreground mr-1.5">
                          {idx + 1}.
                        </span>
                        <span
                          className={cn(
                            "break-words leading-snug",
                            t.isCompleted && "line-through opacity-75",
                          )}
                        >
                          {t.name}
                        </span>
                      </button>
                      {existingTopicThread && (
                        <button
                          type="button"
                          onClick={() => selectThread(existingTopicThread)}
                          className={cn(
                            "mt-0.5 shrink-0 p-0.5 rounded hover:bg-primary/20 transition-colors cursor-pointer",
                            activeThreadId === existingTopicThread.id
                              ? "text-primary"
                              : "text-muted-foreground hover:text-primary",
                          )}
                          title="Open existing chat for this topic"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </>
          ) : (
            <div className="space-y-3 px-1 py-2">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Pick a Subject &amp; Module (or launch from{" "}
                <Link href="/progress" className="text-primary underline">
                  Syllabus
                </Link>
                ) to browse sequential topics.
              </p>
              {subjects.map((s) => (
                <div key={s.id} className="space-y-1">
                  <p className="text-[11px] font-semibold text-foreground/90 flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ backgroundColor: s.color }}
                    />
                    <span className="truncate">{s.name}</span>
                  </p>
                  {s.modules.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setSelectedSubjectId(s.id);
                        setSelectedModuleId(m.id);
                        const firstTodo =
                          m.topics.find((t) => !t.isCompleted) || m.topics[0];
                        setSelectedTopicId(firstTodo ? firstTodo.id : "NONE");
                      }}
                      className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs text-left text-muted-foreground hover:text-foreground hover:bg-glass-hover cursor-pointer"
                    >
                      <span className="truncate">{m.name}</span>
                      <ChevronRight className="h-3 w-3 shrink-0" />
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )
        ) : loading ? (
          <div className="h-24 rounded-lg shimmer" />
        ) : threads.length === 0 ? (
          <p className="text-xs text-muted-foreground px-1 py-4">
            No study conversations yet.
          </p>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-1 px-1 pb-1">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                Group By
              </span>
              <div className="flex items-center rounded-md bg-muted/60 p-0.5 text-[10px]">
                <button
                  type="button"
                  onClick={() => setChatGroupBy("subject")}
                  className={cn(
                    "px-2 py-0.5 rounded cursor-pointer transition-colors",
                    chatGroupBy === "subject"
                      ? "bg-primary/25 text-primary font-medium"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Subject
                </button>
                <button
                  type="button"
                  onClick={() => setChatGroupBy("module")}
                  className={cn(
                    "px-2 py-0.5 rounded cursor-pointer transition-colors",
                    chatGroupBy === "module"
                      ? "bg-primary/25 text-primary font-medium"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Module
                </button>
              </div>
            </div>

            {groupedThreadSections.map((group) => {
              const isCollapsed = Boolean(collapsedChatGroups[group.key]);
              return (
                <div key={group.key} className="space-y-1">
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedChatGroups((prev) => ({
                        ...prev,
                        [group.key]: !prev[group.key],
                      }))
                    }
                    className="w-full flex items-center justify-between gap-1.5 px-2 py-1 rounded-md text-[11px] font-semibold text-foreground/90 hover:bg-white/[0.04] cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {isCollapsed ? (
                        <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" />
                      ) : (
                        <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
                      )}
                      {group.color && (
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: group.color }}
                        />
                      )}
                      <span className="truncate">{group.label}</span>
                      {group.subLabel && (
                        <span className="text-[10px] font-normal text-muted-foreground truncate">
                          · {group.subLabel}
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                      {group.items.length}
                    </span>
                  </button>

                  {!isCollapsed && (
                    <div className="space-y-0.5 pl-2">
                      {group.items.map((t) => (
                        <div
                          key={t.id}
                          className={cn(
                            "flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 text-xs transition-colors",
                            activeThreadId === t.id
                              ? "bg-primary/20 text-primary"
                              : "hover:bg-glass-hover text-muted-foreground",
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => selectThread(t)}
                            className="truncate text-left flex-1 cursor-pointer min-w-0"
                          >
                            <span className="block truncate font-medium">{t.title}</span>
                            {chatGroupBy === "subject" && t.module && (
                              <span className="block truncate text-[10px] opacity-75">
                                {t.module.name}
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteThread(t.id)}
                            className="text-muted-foreground hover:text-destructive cursor-pointer shrink-0 p-1"
                            title="Delete conversation"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  const messages = activeThread?.messages || [];

  const renderScopeSelects = (compact = false) => (
    <div
      className={cn(
        "flex items-center gap-1.5 min-w-0",
        compact ? "flex-wrap" : "flex-nowrap",
      )}
    >
      <Select
        value={selectedSubjectId}
        onValueChange={(val) => {
          setSelectedSubjectId(val);
          setSelectedModuleId("NONE");
          setSelectedTopicId("NONE");
          if (
            activeThread &&
            activeThread.subjectId !== (val === "AUTO" ? null : val)
          ) {
            setActiveThreadId(null);
          }
        }}
      >
        <SelectTrigger
          className={cn(
            "h-7 text-xs bg-white/[0.04] border-white/[0.08] px-2.5",
            compact ? "min-w-[120px] flex-1" : "w-[140px] xl:w-[175px]",
          )}
        >
          <SelectValue placeholder="Subject" />
        </SelectTrigger>
        <SelectContent className="z-[80]">
          <SelectItem value="AUTO">Global Chat (All Subjects)</SelectItem>
          {subjects.map((s) => (
            <SelectItem key={s.id} value={s.id}>
              {s.code ? `${s.code} — ` : ""}
              {s.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {selectedSubject && selectedSubject.modules.length > 0 && (
        <Select
          value={selectedModuleId}
          onValueChange={(val) => {
            setSelectedModuleId(val);
            setSelectedTopicId("NONE");
            if (val !== "NONE") setSidebarTab("ROADMAP");
            if (
              activeThread &&
              activeThread.moduleId !== (val === "NONE" ? null : val)
            ) {
              setActiveThreadId(null);
            }
          }}
        >
          <SelectTrigger
            className={cn(
              "h-7 text-xs bg-white/[0.04] border-white/[0.08] px-2.5",
              compact ? "min-w-[120px] flex-1" : "w-[145px] xl:w-[180px]",
            )}
          >
            <SelectValue placeholder="Module" />
          </SelectTrigger>
          <SelectContent className="z-[80]">
            <SelectItem value="NONE">All Modules</SelectItem>
            {selectedSubject.modules.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {selectedModule && selectedModule.topics.length > 0 && (
        <Select
          value={selectedTopicId}
          onValueChange={(val) => {
            setSelectedTopicId(val);
            const nextTopId = val === "NONE" ? null : val;
            if (activeThread && (activeThread.topicId || null) !== nextTopId) {
              setActiveThreadId(null);
            }
          }}
        >
          <SelectTrigger
            className={cn(
              "h-7 text-xs bg-white/[0.04] border-white/[0.08] px-2.5",
              compact ? "w-full" : "w-[165px] xl:w-[215px]",
            )}
          >
            <SelectValue placeholder="Topic..." />
          </SelectTrigger>
          <SelectContent className="z-[80]">
            <SelectItem value="NONE">Module Overview</SelectItem>
            {selectedModule.topics.map((t, idx) => (
              <SelectItem key={t.id} value={t.id}>
                {idx + 1}. {t.name} {t.isCompleted ? "✓" : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {selectedTopic && (
        <div className="flex items-center gap-1 shrink-0">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-xs border-white/[0.1] bg-white/[0.03]"
            disabled={sending}
            onClick={() =>
              sendTutorRequest({
                action: "explain",
                topicId: selectedTopic.id,
                displayLabel: `Explain: ${selectedTopic.name}`,
              })
            }
            title="Explain selected topic"
          >
            <Sparkles className="h-3 w-3 text-primary" />
            <span>Explain</span>
          </Button>
          <button
            type="button"
            onClick={() => toggleTopicDone(selectedTopic)}
            className={cn(
              "h-7 px-2 rounded-md text-xs font-medium border inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors",
              selectedTopic.isCompleted
                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-400"
                : "border-white/[0.1] text-muted-foreground hover:text-foreground",
            )}
            title="Toggle topic completion"
          >
            {selectedTopic.isCompleted ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <Circle className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      )}
    </div>
  );

  if (aiStatusLoaded && !aiEnabled) {
    return (
      <div className="studio-shell max-w-xl mx-auto mt-10 p-8 text-center space-y-3">
        <Bot className="h-9 w-9 text-muted-foreground mx-auto" />
        <h2 className="text-lg font-semibold">AI Tutor Is Disabled</h2>
        <p className="text-sm text-muted-foreground">
          AI features are turned off so StudySync runs purely for Notes,
          Calendar, and Deadlines management.
        </p>
        <Button size="sm" variant="glow" onClick={() => router.push("/settings")}>
          Enable AI in Settings
        </Button>
      </div>
    );
  }

  return (
    <div
      className={cn(
        isFullscreen
          ? "fixed inset-0 z-[70] bg-background flex flex-col"
          : "flex flex-col h-[calc(100dvh-5rem)] md:h-[calc(100dvh-4.5rem)] -mx-2 sm:mx-0",
      )}
    >
      {/* Hidden File Input for Attachments */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,.docx,.pptx,.txt,.md,.csv,.json,.c,.cpp,.py,.ts,.js,.odt,.rtf,.png,.jpg,.jpeg,.webp,.gif"
        className="hidden"
        onChange={(e) => handleFileUpload(e.target.files)}
      />

      {/* Single Ultra-Slim Top Header Bar */}
      <header
        className={cn(
          "flex items-center justify-between gap-2 border-b border-glass-border/60 bg-background/95 backdrop-blur-md px-2.5 sm:px-3 h-12 shrink-0",
          !isFullscreen && "rounded-t-2xl border-x border-t",
        )}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {/* ONE unified sidebar toggle button */}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
            onClick={toggleSidebar}
            title={
              sidebarCollapsed
                ? "Expand Topics & Chats sidebar"
                : "Collapse Topics & Chats sidebar"
            }
          >
            <span className="lg:hidden">
              <PanelLeft className="h-4 w-4" />
            </span>
            <span className="hidden lg:inline-flex">
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </span>
          </Button>

          {/* Desktop inline scope selectors inside the same single top bar */}
          <div className="hidden md:flex items-center gap-2 min-w-0 flex-1">
            {renderScopeSelects(false)}
          </div>

          {/* Mobile compact scope trigger */}
          <div className="flex md:hidden items-center gap-1.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileScopeOpen((v) => !v)}
              className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 h-7 text-xs text-foreground truncate max-w-full cursor-pointer"
            >
              <BookOpen className="h-3.5 w-3.5 text-primary shrink-0" />
              <span className="truncate">
                {selectedTopic?.name ||
                  selectedModule?.name ||
                  selectedSubject?.name ||
                  "Global Chat"}
              </span>
              <ChevronDown
                className={cn(
                  "h-3 w-3 shrink-0 text-muted-foreground transition-transform",
                  mobileScopeOpen && "rotate-180",
                )}
              />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {messages.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
              onClick={handleExportFullConversationPdf}
              title="Export entire conversation to PDF"
            >
              <FileDown className="h-3.5 w-3.5 text-primary" />
              <span className="hidden sm:inline">Export PDF</span>
            </Button>
          )}
          <Button
            type="button"
            variant={selectedSubjectId === "AUTO" && !activeThreadId ? "glow" : "ghost"}
            size="sm"
            className="h-7 px-2 text-xs gap-1"
            onClick={() => startNewChat(true)}
            title="Open a freeform Global Chat across all subjects"
          >
            <Globe className="h-3.5 w-3.5 text-accent" />
            <span className="hidden sm:inline">Global</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
            onClick={() => startNewChat(false)}
            title="Start new chat"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">New</span>
          </Button>
          <Button
            type="button"
            variant={isFullscreen ? "glow" : "ghost"}
            size="sm"
            className="h-7 px-2 text-xs gap-1"
            onClick={() => setIsFullscreen((v) => !v)}
            title={isFullscreen ? "Exit fullscreen" : "Fullscreen view"}
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Exit Full</span>
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Fullscreen</span>
              </>
            )}
          </Button>
        </div>
      </header>

      {/* Mobile collapsible scope panel (hidden on desktop) */}
      {mobileScopeOpen && (
        <div
          className={cn(
            "md:hidden border-b border-glass-border/50 bg-muted/30 px-3 py-2 shrink-0",
            !isFullscreen && "border-x",
          )}
        >
          {renderScopeSelects(true)}
        </div>
      )}

      {/* Main Split Workspace */}
      <div
        className={cn(
          "flex flex-1 min-h-0 overflow-hidden",
          !isFullscreen &&
            "border-x border-b border-glass-border/70 rounded-b-2xl bg-card/30",
        )}
      >
        {/* Desktop Smooth Animated Collapsible Sidebar */}
        <motion.aside
          initial={false}
          animate={{
            width: sidebarCollapsed ? 0 : 280,
            opacity: sidebarCollapsed ? 0 : 1,
          }}
          transition={{ duration: 0.22, ease: [0.4, 0, 0.2, 1] }}
          className={cn(
            "hidden lg:flex shrink-0 flex-col overflow-hidden min-h-0 bg-muted/20 border-glass-border/60",
            sidebarCollapsed ? "border-r-0 pointer-events-none" : "border-r",
          )}
        >
          <div className="w-[280px] flex flex-col h-full min-h-0">
            {sidebarContent}
          </div>
        </motion.aside>

        {/* Mobile Drawer */}
        {mobileDrawerOpen && (
          <div className="lg:hidden fixed inset-0 z-[60] flex">
            <div
              className="fixed inset-0 bg-black/60 backdrop-blur-sm"
              onClick={() => setMobileDrawerOpen(false)}
            />
            <motion.div
              initial={{ x: -300 }}
              animate={{ x: 0 }}
              transition={{ duration: 0.2, ease: [0.4, 0, 0.2, 1] }}
              className="relative z-10 w-[84vw] max-w-[300px] h-full bg-sidebar border-r border-sidebar-border flex flex-col"
            >
              <div className="flex items-center justify-between px-3 py-2.5 border-b border-sidebar-border">
                <span className="text-xs font-semibold">Topics &amp; Chats</span>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 min-h-0">{sidebarContent}</div>
            </motion.div>
          </div>
        )}

        {/* Chat Stream + Sleek Composer */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-background/40">
          {/* Scrollable Messages */}
          <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-5">
            {messages.length === 0 && !pendingPrompt ? (
              <div className="h-full flex flex-col items-center justify-center text-center space-y-5 max-w-xl mx-auto px-2">
                <div className="h-12 w-12 rounded-2xl bg-primary/15 border border-primary/30 flex items-center justify-center">
                  <Bot className="h-6 w-6 text-primary" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-lg font-semibold">
                    {selectedTopic
                      ? selectedTopic.name
                      : selectedSubject
                        ? `${selectedSubject.name}${selectedModule ? ` · ${selectedModule.name}` : ""}`
                        : "Global Study & AI Assistant"}
                  </h2>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {selectedTopic || selectedSubject ? (
                      <>
                        Answers grounded in your uploaded PDFs, syllabus &amp; math verification. Pick a topic from{" "}
                        <Link href="/progress" className="text-primary underline">
                          Syllabus
                        </Link>{" "}
                        or ask anything below.
                      </>
                    ) : (
                      <>
                        Freeform AI chat with live awareness of all your subjects, modules, progress, and deadlines — no topic lock.
                      </>
                    )}
                  </p>
                </div>

                {selectedTopic && (
                  <div className="flex items-center justify-center gap-2 flex-wrap">
                    <Button
                      type="button"
                      size="sm"
                      variant="glow"
                      disabled={sending}
                      onClick={() =>
                        sendTutorRequest({
                          action: "explain",
                          topicId: selectedTopic.id,
                          displayLabel: `Explain: ${selectedTopic.name}`,
                        })
                      }
                      className="h-8 text-xs gap-1.5"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Explain Topic
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={sending}
                      onClick={() =>
                        sendTutorRequest({
                          action: "quiz",
                          topicId: selectedTopic.id,
                          displayLabel: `Quiz me on: ${selectedTopic.name}`,
                        })
                      }
                      className="h-8 text-xs gap-1.5"
                    >
                      <Brain className="h-3.5 w-3.5 text-primary" />
                      Quiz Me
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={sending}
                      onClick={() =>
                        sendTutorRequest({
                          action: "mock",
                          topicId: selectedTopic.id,
                          displayLabel: `Mock exam questions: ${selectedTopic.name}`,
                        })
                      }
                      className="h-8 text-xs gap-1.5"
                    >
                      <ClipboardList className="h-3.5 w-3.5 text-accent" />
                      Mock Questions
                    </Button>
                  </div>
                )}

                {selectedTopic && existingThreadsForSelectedTopic.length > 0 && (
                  <div className="w-full space-y-1.5 text-left">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Previous Chat
                      {existingThreadsForSelectedTopic.length > 1 ? "s" : ""} For
                      This Topic
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {existingThreadsForSelectedTopic.slice(0, 3).map((t) => (
                        <Button
                          key={t.id}
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs gap-1.5 border-primary/40 text-primary"
                          onClick={() => selectThread(t)}
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          Resume: {t.title}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}

                {quickContinueTargets.length > 0 && (
                  <div className="w-full space-y-2 text-left">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Next Topics To Master
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {quickContinueTargets.map(({ subject, module, topic }) => (
                        <button
                          key={topic.id}
                          type="button"
                          onClick={() => {
                            setSelectedSubjectId(subject.id);
                            setSelectedModuleId(module.id);
                            setSelectedTopicId(topic.id);
                            setSidebarTab("ROADMAP");
                            const existing = threads.find((th) => th.topicId === topic.id);
                            setActiveThreadId(existing ? existing.id : null);
                          }}
                          className="text-left rounded-xl border border-glass-border bg-muted/40 p-3 hover:border-primary/50 hover:bg-glass-hover transition-colors cursor-pointer space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-medium text-accent truncate">
                              {subject.code || subject.name} • {module.name}
                            </span>
                            <MessageSquare className="h-3 w-3 text-primary shrink-0" />
                          </div>
                          <p className="text-xs font-medium text-foreground line-clamp-2">
                            {topic.name}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(selectedSubject
                    ? [
                        "Summarize the key formulas and definitions from my uploaded notes for this module.",
                        "Which topics in this module are easiest to cover first, and what should I study next?",
                      ]
                    : [
                        "What is my current progress across all subjects, and what topic should I study next?",
                        "Compare the modules in my subjects — which ones are easiest to finish first?",
                      ]
                  ).map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() =>
                        sendTutorRequest({
                          action: "chat",
                          message: prompt,
                          forceNewThread: true,
                        })
                      }
                      className="text-left text-xs rounded-xl border border-glass-border/70 bg-muted/25 p-3 hover:border-primary/40 hover:bg-glass-hover transition-colors cursor-pointer text-muted-foreground hover:text-foreground"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {messages.map((m, idx) => {
                  const meta = parseMeta(m.metadata);
                  const isLastAssistant =
                    m.role === "assistant" && idx === messages.length - 1;
                  const notesUsed =
                    meta.openedNotes && meta.openedNotes.length > 0
                      ? meta.openedNotes
                      : isLastAssistant
                        ? lastOpenedNotes
                        : [];
                  const webList =
                    meta.webSources && meta.webSources.length > 0
                      ? meta.webSources
                      : isLastAssistant
                        ? lastWebSources
                        : [];

                  return (
                    <div key={m.id} className="space-y-2 max-w-3xl mx-auto">
                      {m.role === "user" ? (
                        <div className="flex items-start gap-2.5 justify-end">
                          <div className="max-w-[88%] sm:max-w-[78%] rounded-2xl px-3.5 py-2.5 text-sm bg-primary text-primary-foreground space-y-1.5 shadow-[0_8px_24px_-10px_var(--ss-glow)]">
                            {meta.attachments && meta.attachments.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {meta.attachments.map((att) => (
                                  <span
                                    key={att.id}
                                    className="inline-flex items-center gap-1 rounded-md bg-white/15 px-2 py-0.5 text-[11px]"
                                  >
                                    {att.kind === "image" ? (
                                      <ImageIcon className="h-3 w-3" />
                                    ) : (
                                      <FileText className="h-3 w-3" />
                                    )}
                                    <span className="truncate max-w-[160px]">
                                      {att.fileName}
                                    </span>
                                  </span>
                                ))}
                              </div>
                            )}
                            <p className="whitespace-pre-wrap break-words">
                              {m.content}
                            </p>
                          </div>
                          <div className="h-7 w-7 rounded-lg bg-secondary/20 flex items-center justify-center shrink-0 mt-0.5">
                            <User className="h-3.5 w-3.5 text-secondary" />
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start gap-2.5 sm:gap-3 justify-start">
                          <div className="h-7 w-7 rounded-lg bg-primary/15 border border-primary/25 flex items-center justify-center shrink-0 mt-0.5">
                            <Bot className="h-3.5 w-3.5 text-primary" />
                          </div>
                          <div className="flex-1 min-w-0 text-sm text-foreground space-y-2">
                            {(meta.topicName || meta.model) && (
                              <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-muted-foreground">
                                {meta.topicName && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] border-primary/35 text-primary py-0 h-5"
                                  >
                                    {meta.topicName}
                                  </Badge>
                                )}
                                {meta.moduleName && (
                                  <span className="truncate">{meta.moduleName}</span>
                                )}
                                {meta.model && (
                                  <span className="ml-auto font-mono text-[10px] opacity-65">
                                    {meta.model}
                                  </span>
                                )}
                              </div>
                            )}
                            <div data-chat-md={m.id}>
                              <MarkdownRenderer content={m.content} />
                            </div>
                          </div>
                        </div>
                      )}

                      {m.role === "assistant" &&
                        (notesUsed.length > 0 || webList.length > 0) && (
                          <div className="pl-9 sm:pl-10 flex items-center gap-1.5 flex-wrap">
                            {notesUsed.map((n) => (
                              <Badge
                                key={n.id}
                                variant="outline"
                                className="text-[10px] gap-1 border-white/[0.1]"
                              >
                                <FileText className="h-2.5 w-2.5 text-primary" />
                                {n.title}
                              </Badge>
                            ))}
                            {webList.map((s, wIdx) => (
                              <a
                                key={wIdx}
                                href={s.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-md border border-glass-border px-2 py-0.5 text-[10px] text-accent hover:border-primary"
                              >
                                <Globe className="h-2.5 w-2.5" />
                                {s.title.slice(0, 36)}
                              </a>
                            ))}
                          </div>
                        )}

                      {isLastAssistant && !sending && !pendingPrompt && (
                        <div className="pl-9 sm:pl-10 flex items-center gap-1.5 flex-wrap pt-0.5">
                          {selectedTopic && (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 px-2.5 text-xs gap-1.5"
                                onClick={() =>
                                  sendTutorRequest({
                                    action: "quiz",
                                    topicId: selectedTopic.id,
                                    displayLabel: `Quiz me on: ${selectedTopic.name}`,
                                  })
                                }
                              >
                                <Brain className="h-3.5 w-3.5 text-primary" />
                                Quiz Me
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 px-2.5 text-xs gap-1.5"
                                onClick={() =>
                                  sendTutorRequest({
                                    action: "mock",
                                    topicId: selectedTopic.id,
                                    displayLabel: `Mock exam questions: ${selectedTopic.name}`,
                                  })
                                }
                              >
                                <ClipboardList className="h-3.5 w-3.5 text-accent" />
                                Mock Questions
                              </Button>
                              {!selectedTopic.isCompleted && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="glow"
                                  className="h-7 px-2.5 text-xs gap-1.5"
                                  onClick={handleMarkDoneAndNext}
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  {nextUncompletedTopic
                                    ? "Mark Understood & Next"
                                    : "Mark Understood"}
                                </Button>
                              )}
                              {nextTopicInModule && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2.5 text-xs gap-1"
                                  onClick={handleNextTopicOnly}
                                >
                                  <span>Next Topic</span>
                                  <ArrowRight className="h-3.5 w-3.5" />
                                </Button>
                              )}
                            </>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs gap-1 text-muted-foreground hover:text-foreground"
                            onClick={handleExportFullConversationPdf}
                            title="Export entire conversation to PDF"
                          >
                            <FileDown className="h-3 w-3 text-primary" />
                            Export PDF
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs gap-1 text-muted-foreground hover:text-foreground"
                            onClick={handleRegenerateLast}
                          >
                            <RotateCcw className="h-3 w-3" />
                            Regenerate
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}

                {pendingPrompt && (
                  <div className="space-y-3 max-w-3xl mx-auto">
                    <div className="flex items-start gap-2.5 justify-end">
                      <div className="max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm bg-primary text-primary-foreground shadow-[0_8px_24px_-10px_var(--ss-glow)]">
                        <p className="whitespace-pre-wrap">{pendingPrompt}</p>
                      </div>
                      <div className="h-7 w-7 rounded-lg bg-secondary/20 flex items-center justify-center shrink-0 mt-0.5">
                        <User className="h-3.5 w-3.5 text-secondary" />
                      </div>
                    </div>

                    <div className="flex items-start gap-2.5 sm:gap-3 justify-start">
                      <div className="h-7 w-7 rounded-lg bg-primary/15 border border-primary/40 flex items-center justify-center shrink-0 mt-0.5 shadow-[0_0_14px_var(--ss-glow)] animate-pulse">
                        <Bot className="h-3.5 w-3.5 text-primary" />
                      </div>
                      <div className="flex-1 min-w-0 space-y-3">
                        <AiDebugPanel
                          active={debugModeActive}
                          loading={sending && !streamingReply}
                          elapsedSeconds={elapsed}
                          thinkingText={streamingThinking}
                          promptText={streamingPrompt}
                          model={debugModel}
                        />
                        {lastOpenedNotes.length > 0 && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {lastOpenedNotes.map((n) => (
                              <Badge
                                key={n.id}
                                variant="outline"
                                className="text-[10px] gap-1"
                              >
                                <FileText className="h-2.5 w-2.5 text-primary" />
                                Reading: {n.title}
                              </Badge>
                            ))}
                          </div>
                        )}
                        {streamingReply ? (
                          <MarkdownRenderer content={streamingReply} />
                        ) : (
                          <>
                            <div className="flex items-center gap-2 text-xs text-accent font-medium">
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                              <span>
                                Reading course material &amp; writing response (
                                {elapsed}s)
                              </span>
                            </div>
                            <div className="space-y-2">
                              <div className="h-3.5 w-11/12 rounded shimmer" />
                              <div className="h-3.5 w-4/5 rounded shimmer" />
                              <div className="h-3.5 w-3/5 rounded shimmer" />
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div ref={bottomRef} />
              </>
            )}
          </div>

          {/* Inline Actionable CORS Alert if Localhost Fetch Was Blocked */}
          {localCorsAlert && (
            <div className="shrink-0 px-3 sm:px-6 pt-2">
              <div className="max-w-3xl mx-auto rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-semibold text-foreground">
                        Local LLM Blocked by Browser CORS / Network Policy
                      </p>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        {localCorsAlert.message}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLocalCorsAlert(null)}
                    className="p-1 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                    title="Dismiss alert"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {getLocalCorsSetupInstructions().map((item) => (
                    <div
                      key={item.id}
                      className="rounded-lg border border-glass-border/70 bg-background/60 p-2 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-semibold text-[11px] text-foreground">
                          {item.title}
                        </span>
                        <span className="text-[10px] font-mono text-muted-foreground">
                          {item.badge}
                        </span>
                      </div>
                      <p className="text-[10px] text-muted-foreground leading-relaxed">
                        {item.description}
                      </p>
                      {item.command && (
                        <div className="flex items-center justify-between gap-1 rounded bg-black/40 border border-white/[0.06] px-2 py-1">
                          <code className="text-[10px] font-mono text-accent truncate">
                            {item.command.split("\n")[0]}
                          </code>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(item.command!);
                                setCopiedCorsCmdId(item.id);
                                toast.success("Copied command");
                                setTimeout(
                                  () =>
                                    setCopiedCorsCmdId((prev) =>
                                      prev === item.id ? null : prev,
                                    ),
                                  1800,
                                );
                              } catch {
                                toast.error("Failed to copy");
                              }
                            }}
                            className="p-0.5 text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                            title="Copy command"
                          >
                            {copiedCorsCmdId === item.id ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-[11px] gap-1.5 bg-background/60"
                    disabled={testingCorsAlert}
                    onClick={async () => {
                      setTestingCorsAlert(true);
                      try {
                        const res = await testBrowserLocalLlmConnection({
                          baseUrl: localCorsAlert.baseUrl,
                          model: aiModelName,
                        });
                        if (res.ok) {
                          setLocalCorsAlert(null);
                          toast.success(
                            `Connected to ${res.resolvedModel || aiModelName} (${res.latencyMs}ms)! You can resend now.`,
                          );
                        } else {
                          toast.error(res.error || "Still unable to reach local LLM");
                        }
                      } finally {
                        setTestingCorsAlert(false);
                      }
                    }}
                  >
                    {testingCorsAlert ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Wifi className="h-3 w-3 text-primary" />
                    )}
                    Test Browser Connection
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 text-[11px]"
                    onClick={() => router.push("/settings?section=ai")}
                  >
                    Open AI Settings
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Sleek Unified Composer Dock */}
          <div className="shrink-0 px-3 sm:px-6 pt-1.5 pb-[max(0.65rem,env(safe-area-inset-bottom))]">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendTutorRequest({ action: "chat" });
              }}
              className="max-w-3xl mx-auto rounded-2xl border border-glass-border bg-card/85 backdrop-blur-xl px-3 pt-2.5 pb-2 shadow-[0_16px_42px_-16px_rgba(0,0,0,0.55),inset_0_1px_0_var(--ss-specular)] focus-within:border-primary/55 transition-colors"
            >
              {/* Active Thread + Pending Attachments Chips */}
              {(threadAttachments.length > 0 || pendingAttachments.length > 0) && (
                <div className="flex items-center gap-1.5 flex-wrap pb-2 mb-1.5 border-b border-white/[0.06]">
                  {threadAttachments.map((att) => (
                    <span
                      key={att.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] text-foreground"
                      title="Active context in this chat"
                    >
                      <FileText className="h-3 w-3 text-primary shrink-0" />
                      <span className="truncate max-w-[160px]">{att.fileName}</span>
                      {att.pageCount ? (
                        <span className="text-[10px] text-muted-foreground">
                          {att.pageCount}p
                        </span>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => removeThreadAttachment(att.id)}
                        className="text-muted-foreground hover:text-rose-400 cursor-pointer"
                        title="Remove from thread context"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                  {pendingAttachments.map((att) => (
                    <span
                      key={att.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-2 py-0.5 text-[11px] text-foreground"
                    >
                      {att.kind === "image" ? (
                        <ImageIcon className="h-3 w-3 text-accent shrink-0" />
                      ) : (
                        <Paperclip className="h-3 w-3 text-accent shrink-0" />
                      )}
                      <span className="truncate max-w-[160px]">{att.fileName}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingAttachments((prev) =>
                            prev.filter((p) => p.id !== att.id),
                          )
                        }
                        className="text-muted-foreground hover:text-rose-400 cursor-pointer"
                        title="Remove attachment"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {/* Auto-growing Prompt Textarea */}
              <textarea
                ref={composerTextareaRef}
                rows={1}
                placeholder={
                  selectedTopic
                    ? `Ask a doubt, attach a PDF, or reply to quiz on "${selectedTopic.name}"...`
                    : selectedSubject
                      ? `Ask about ${selectedSubject.name} or attach extra files...`
                      : "Ask anything across your subjects, progress, deadlines, or general concepts..."
                }
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (!sending && (input.trim() || pendingAttachments.length > 0)) {
                      sendTutorRequest({ action: "chat" });
                    }
                  }
                }}
                disabled={sending}
                className="w-full resize-none bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none min-h-[24px] max-h-36 leading-relaxed"
              />

              {/* Compact Bottom Toolbar Row */}
              <div className="flex items-center justify-between gap-2 pt-1.5">
                <div className="flex items-center gap-1 min-w-0">
                  {/* + Attach Menu */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        disabled={uploadingAttachment || sending}
                        className="h-8 w-8 rounded-xl inline-flex items-center justify-center border border-white/[0.08] bg-white/[0.03] text-muted-foreground hover:text-foreground hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
                        title="Attach PDF, Document, Image, or Course Note"
                      >
                        {uploadingAttachment ? (
                          <Loader2 className="h-4 w-4 animate-spin text-primary" />
                        ) : (
                          <Plus className="h-4 w-4" />
                        )}
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      side="top"
                      align="start"
                      className="w-60 z-[80]"
                    >
                      <DropdownMenuLabel className="text-xs">
                        Add Context Source
                      </DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => {
                          uploadTargetRef.current.saveToNotes = false;
                          fileInputRef.current?.click();
                        }}
                      >
                        <Upload className="h-3.5 w-3.5 text-primary" />
                        <span>Attach File / Image (This Chat)</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => {
                          uploadTargetRef.current.saveToNotes = true;
                          fileInputRef.current?.click();
                        }}
                      >
                        <FileText className="h-3.5 w-3.5 text-emerald-400" />
                        <span>Upload &amp; Save to Course Notes</span>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setNotePickerOpen(true)}>
                        <FolderOpen className="h-3.5 w-3.5 text-accent" />
                        <span>Attach Existing Course Note</span>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>

                  {/* Compact Settings / Tools Popover (Think, Web, Logs, AI Settings) */}
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className={cn(
                          "relative h-8 w-8 rounded-xl inline-flex items-center justify-center border transition-colors cursor-pointer shrink-0",
                          useThinking || useWebSearch
                            ? "border-primary/40 bg-primary/15 text-primary"
                            : "border-white/[0.08] bg-white/[0.03] text-muted-foreground hover:text-foreground hover:bg-white/[0.08]",
                        )}
                        title="Tutor options: Thinking, Web Search & Settings"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        {(useThinking || useWebSearch) && (
                          <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-primary" />
                        )}
                      </button>
                    </PopoverTrigger>
                    <PopoverContent side="top" align="start" className="w-72 space-y-3">
                      <div className="space-y-0.5">
                        <p className="text-xs font-semibold text-foreground">
                          Tutor Response Settings
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Persisted across new chats &amp; Explain launches.
                        </p>
                      </div>

                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2 min-w-0">
                            <Brain className="h-3.5 w-3.5 text-primary shrink-0" />
                            <div>
                              <p className="text-xs font-medium">Extended Thinking</p>
                              <p className="text-[10px] text-muted-foreground">
                                Deeper step-by-step reasoning
                              </p>
                            </div>
                          </div>
                          <StudioSwitch
                            checked={useThinking}
                            onCheckedChange={setPersistentThinking}
                            ariaLabel="Toggle Extended Thinking"
                          />
                        </div>

                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2 min-w-0">
                            <Globe className="h-3.5 w-3.5 text-accent shrink-0" />
                            <div>
                              <p className="text-xs font-medium">Web Search</p>
                              <p className="text-[10px] text-muted-foreground">
                                Ground missing topics from web
                              </p>
                            </div>
                          </div>
                          <StudioSwitch
                            checked={useWebSearch}
                            onCheckedChange={setPersistentWebSearch}
                            ariaLabel="Toggle Web Search"
                          />
                        </div>
                      </div>

                      <div className="pt-2 border-t border-white/[0.08] flex items-center justify-between gap-2">
                        <AiLogsButton
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                        />
                        <Link
                          href="/settings?section=ai"
                          className="text-xs text-primary hover:underline font-medium"
                        >
                          AI Settings →
                        </Link>
                      </div>
                    </PopoverContent>
                  </Popover>

                  {/* Tiny active status chips ONLY when enabled (1-click toggle off) */}
                  {useThinking && (
                    <button
                      type="button"
                      onClick={() => setPersistentThinking(false)}
                      className="h-6 px-2 rounded-lg text-[11px] font-medium bg-primary/15 border border-primary/35 text-primary inline-flex items-center gap-1 cursor-pointer shrink-0"
                      title="Extended Thinking is On (click to turn off)"
                    >
                      <Brain className="h-3 w-3" />
                      <span className="hidden sm:inline">Think</span>
                    </button>
                  )}
                  {useWebSearch && (
                    <button
                      type="button"
                      onClick={() => setPersistentWebSearch(false)}
                      className="h-6 px-2 rounded-lg text-[11px] font-medium bg-accent/15 border border-accent/35 text-accent inline-flex items-center gap-1 cursor-pointer shrink-0"
                      title="Web Search is On (click to turn off)"
                    >
                      <Globe className="h-3 w-3" />
                      <span className="hidden sm:inline">Web</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {/* AI Preset / Model Quick Switcher */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        disabled={switchingPreset || sending}
                        className="h-8 px-2.5 rounded-xl border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.08] text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 transition-colors cursor-pointer max-w-[165px] sm:max-w-[220px]"
                        title={`Active AI: ${aiModelName} (${formatContextShort(aiContextWindow)})`}
                      >
                        {switchingPreset ? (
                          <Loader2 className="h-3 w-3 animate-spin text-primary shrink-0" />
                        ) : (
                          <Cpu className="h-3 w-3 text-primary shrink-0" />
                        )}
                        <span className="truncate">{activePresetLabel}</span>
                        <ChevronUp className="h-3 w-3 opacity-70 shrink-0" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      side="top"
                      align="end"
                      className="w-72 max-h-80 overflow-y-auto z-[80]"
                    >
                      {savedPresets.length > 0 && (
                        <>
                          <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
                            Saved Presets
                          </DropdownMenuLabel>
                          {savedPresets.map((p) => {
                            const pk = getProviderKeyFromBaseUrl(p.baseUrl);
                            const hasKey = Boolean(providerKeyStatus[pk]?.hasKey);
                            const isCurrent = activePresetId === p.id;
                            return (
                              <DropdownMenuItem
                                key={p.id}
                                onClick={() => handleApplyPreset(p)}
                                className="flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-medium truncate">
                                    {p.name}
                                  </p>
                                  <p className="text-[10px] text-muted-foreground truncate">
                                    {p.model} · {formatContextShort(p.contextWindow)}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {hasKey && (
                                    <KeyRound className="h-3 w-3 text-emerald-400" />
                                  )}
                                  {isCurrent && (
                                    <Check className="h-3.5 w-3.5 text-primary" />
                                  )}
                                </div>
                              </DropdownMenuItem>
                            );
                          })}
                          <DropdownMenuSeparator />
                        </>
                      )}

                      {savedPresets.length === 0 && visibleBuiltinPresets.length === 0 && (
                        <p className="px-2 py-2 text-[11px] text-muted-foreground">
                          No presets saved yet. Add one in AI Settings.
                        </p>
                      )}

                      {visibleBuiltinPresets.length > 0 && (
                        <>
                          <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
                            Built-In Presets
                          </DropdownMenuLabel>
                          {allDisplayPresets
                            .filter((p) => p.group === "builtin")
                            .map((p) => {
                              const pk = getProviderKeyFromBaseUrl(p.baseUrl);
                              const hasKey = Boolean(providerKeyStatus[pk]?.hasKey);
                              const isCloud = isCloudProviderUrl(p.baseUrl);
                              const isCurrent =
                                activePresetId === p.id ||
                                (!activePresetId &&
                                  aiBaseUrl === p.baseUrl &&
                                  aiModelName === p.model);
                              return (
                                <DropdownMenuItem
                                  key={p.id}
                                  onClick={() => handleApplyPreset(p)}
                                  className="flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-medium truncate">
                                      {p.name}
                                    </p>
                                    <p className="text-[10px] text-muted-foreground truncate">
                                      {p.model} · {formatContextShort(p.contextWindow)}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    {isCloud && hasKey && (
                                      <KeyRound
                                        className="h-3 w-3 text-emerald-400"
                                        aria-label="API key saved"
                                      />
                                    )}
                                    {isCurrent && (
                                      <Check className="h-3.5 w-3.5 text-primary" />
                                    )}
                                  </div>
                                </DropdownMenuItem>
                              );
                            })}
                        </>
                      )}

                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => router.push("/settings?section=ai")}
                        className="text-xs text-primary"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        <span>Manage Presets &amp; API Keys</span>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>

                  {sending ? (
                    <Button
                      type="button"
                      variant="destructive"
                      size="icon"
                      className="h-8 w-8 rounded-xl shrink-0"
                      onClick={stopGeneration}
                      title="Stop AI generation"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" />
                    </Button>
                  ) : (
                    <Button
                      type="submit"
                      variant="glow"
                      size="icon"
                      className="h-8 w-8 rounded-xl shrink-0"
                      disabled={!input.trim() && pendingAttachments.length === 0}
                      title="Send message"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      </div>

      {/* Existing Course Note Picker Dialog */}
      <Dialog open={notePickerOpen} onOpenChange={setNotePickerOpen}>
        <DialogContent className="max-w-lg max-h-[80vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <FolderOpen className="h-4 w-4 text-primary" />
              Attach Existing Course Note
            </DialogTitle>
            <DialogDescription className="text-xs">
              Pin an uploaded PDF or note as extra context for this chat thread.
            </DialogDescription>
          </DialogHeader>
          <Input
            placeholder="Filter notes by title or filename..."
            value={noteSearchQuery}
            onChange={(e) => setNoteSearchQuery(e.target.value)}
            className="h-8 text-xs"
          />
          <div className="flex-1 overflow-y-auto space-y-1.5 min-h-[160px] max-h-[340px] pr-1">
            {filteredNotesForPicker.length === 0 ? (
              <p className="text-xs text-muted-foreground py-8 text-center">
                No matching uploaded notes found.
              </p>
            ) : (
              filteredNotesForPicker.map((n) => {
                const alreadyAdded =
                  threadAttachments.some((a) => a.noteId === n.id) ||
                  pendingAttachments.some((a) => a.noteId === n.id);
                return (
                  <button
                    key={n.id}
                    type="button"
                    disabled={alreadyAdded}
                    onClick={() => {
                      setPendingAttachments((prev) => [
                        ...prev.slice(-7),
                        {
                          id: `note-${n.id}`,
                          kind: "note",
                          fileName: n.title || n.fileName,
                          noteId: n.id,
                        },
                      ]);
                      setNotePickerOpen(false);
                      toast.success(`Attached "${n.title}"`);
                    }}
                    className={cn(
                      "w-full flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors",
                      alreadyAdded
                        ? "border-emerald-500/30 bg-emerald-500/10 text-muted-foreground cursor-default"
                        : "border-glass-border bg-white/[0.02] hover:border-primary/50 hover:bg-glass-hover cursor-pointer",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-foreground truncate">
                        {n.title}
                      </p>
                      <p className="text-[10px] text-muted-foreground truncate">
                        {n.fileName}
                        {n.subject ? ` • ${n.subject.name}` : ""}
                      </p>
                    </div>
                    {alreadyAdded ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <Plus className="h-3.5 w-3.5 text-primary shrink-0" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense fallback={<div className="h-96 rounded-2xl shimmer" />}>
      <ChatWorkspace />
    </Suspense>
  );
}
