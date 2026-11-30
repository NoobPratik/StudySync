"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { format } from "date-fns";
import {
  Plus,
  Target,
  CheckCircle2,
  Circle,
  Clock,
  Trash2,
  Edit2,
  AlertTriangle,
  MessageSquareText,
  Sparkles,
  Upload,
  Loader2,
  FileText,
  CalendarPlus,
  Globe,
  Copy,
  Check,
  Square,
  Brain,
  X,
  FileDown,
  UserCheck,
  Search,
  ClipboardPaste,
  FileCheck,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DateInputDDMMYYYY } from "@/components/ui/date-input";
import {
  SegmentedControl,
  StudioCheckbox,
  TimePickerInput,
} from "@/components/ui/studio-controls";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { PageHeader } from "@/components/ui/page-header";
import { AiDebugPanel } from "@/components/ui/ai-debug-panel";
import { useBackgroundAi } from "@/components/background-extraction-provider";
import { useElapsedSeconds } from "@/hooks/use-elapsed-timer";
import { useAiStatus } from "@/hooks/use-ai-status";
import { readSseStream } from "@/lib/sse-client";
import { exportElementAsPdf, type PdfStudentMeta } from "@/lib/export-pdf";
import {
  cn,
  formatDateTime,
  formatRelativeTime,
  getDeadlineColor,
} from "@/lib/utils";

interface SubjectOption {
  id: string;
  name: string;
  code: string | null;
  color: string;
}

interface DeadlineItem {
  id: string;
  title: string;
  description: string | null;
  questions: string | null;
  aiAnswer: string | null;
  aiAnswerMode: string | null;
  aiSources: string | null;
  deadlineType:
    | "ASSIGNMENT"
    | "LAB_EXAM"
    | "TEST"
    | "MID_SEM"
    | "END_SEM"
    | "PROJECT"
    | "OTHER";
  dueAt: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  status: "PENDING" | "IN_PROGRESS" | "COMPLETED";
  subjectId: string | null;
  subject: SubjectOption | null;
}

interface ExtractedDeadline {
  title: string;
  description?: string;
  deadlineType?: string;
  dueAt: string;
  priority?: string;
  subjectId?: string | null;
  writeupHint?: string;
  selected?: boolean;
}

interface ExtractedEvent {
  title: string;
  eventType?: string;
  startAt: string;
  endAt: string;
  location?: string | null;
  description?: string | null;
  selected?: boolean;
}

interface ExtractedMaterial {
  name: string;
  subject?: string;
  context?: string;
}

interface WebSource {
  title: string;
  url: string;
}

interface ParsedDocMeta {
  fileName: string;
  charCount: number;
  wordCount: number;
  pageCount: number | null;
  truncated: boolean;
}

const DEADLINE_TYPES = [
  { value: "ASSIGNMENT", label: "Assignment" },
  { value: "LAB_EXAM", label: "Lab Exam" },
  { value: "TEST", label: "Quiz / Test" },
  { value: "MID_SEM", label: "Mid-Sem" },
  { value: "END_SEM", label: "End-Sem" },
  { value: "PROJECT", label: "Project" },
  { value: "OTHER", label: "Other" },
] as const;

const PRIORITY_OPTIONS: Array<{
  value: DeadlineItem["priority"];
  label: string;
  dot: string;
}> = [
  { value: "LOW", label: "Low", dot: "bg-slate-400" },
  { value: "MEDIUM", label: "Medium", dot: "bg-indigo-400" },
  { value: "HIGH", label: "High", dot: "bg-amber-400" },
  { value: "URGENT", label: "Urgent", dot: "bg-rose-400" },
];

const STATUS_OPTIONS: Array<{
  value: DeadlineItem["status"];
  label: string;
}> = [
  { value: "PENDING", label: "Pending" },
  { value: "IN_PROGRESS", label: "In Progress" },
  { value: "COMPLETED", label: "Completed" },
];

function titleFromFilename(fileName: string): string {
  return fileName
    .replace(/\.[^/.]+$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function countWords(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

function priorityIndicator(priority: DeadlineItem["priority"]) {
  switch (priority) {
    case "URGENT":
      return { dot: "bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.75)]", label: "Urgent" };
    case "HIGH":
      return { dot: "bg-amber-400", label: "High" };
    case "MEDIUM":
      return { dot: "bg-indigo-400", label: "Medium" };
    default:
      return { dot: "bg-slate-500", label: "Low" };
  }
}

export default function DeadlinesPage() {
  const [deadlines, setDeadlines] = useState<DeadlineItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState<number>(0);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState("ALL");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<DeadlineItem | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Deadline form
  const formFileRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [questions, setQuestions] = useState("");
  const [assignmentInputMode, setAssignmentInputMode] = useState<"upload" | "paste">("upload");
  const [assignmentParsing, setAssignmentParsing] = useState(false);
  const [assignmentDragActive, setAssignmentDragActive] = useState(false);
  const [parsedDocMeta, setParsedDocMeta] = useState<ParsedDocMeta | null>(null);
  const [showParsedPreview, setShowParsedPreview] = useState(true);
  const [deadlineType, setDeadlineType] =
    useState<DeadlineItem["deadlineType"]>("ASSIGNMENT");
  const [dueDate, setDueDate] = useState(() =>
    format(new Date(Date.now() + 86400000), "yyyy-MM-dd"),
  );
  const [dueTime, setDueTime] = useState("23:59");
  const [priority, setPriority] = useState<DeadlineItem["priority"]>("MEDIUM");
  const [status, setStatus] = useState<DeadlineItem["status"]>("PENDING");
  const [subjectId, setSubjectId] = useState("NONE");

  // WhatsApp Import Modal
  const waFileRef = useRef<HTMLInputElement>(null);
  const waAbortRef = useRef<AbortController | null>(null);
  const [waOpen, setWaOpen] = useState(false);
  const [waText, setWaText] = useState("");
  const [waFile, setWaFile] = useState<File | null>(null);
  const [waParsing, setWaParsing] = useState(false);
  const [waDeadlines, setWaDeadlines] = useState<ExtractedDeadline[]>([]);
  const [waEvents, setWaEvents] = useState<ExtractedEvent[]>([]);
  const [waMaterials, setWaMaterials] = useState<ExtractedMaterial[]>([]);
  const [waImporting, setWaImporting] = useState(false);

  // AI Assignment & Project Answer Solver Modal
  const assignFileRef = useRef<HTMLInputElement>(null);
  const solverAbortRef = useRef<AbortController | null>(null);
  const solverAnswerRef = useRef<HTMLDivElement>(null);
  const [helperTarget, setHelperTarget] = useState<DeadlineItem | null>(null);
  const [helperMode, setHelperMode] = useState<
    "answer" | "project_report" | "viva_prep"
  >("answer");
  const [solverQuestions, setSolverQuestions] = useState("");
  const [solverInputMode, setSolverInputMode] = useState<"upload" | "paste">("paste");
  const [solverParsing, setSolverParsing] = useState(false);
  const [solverDragActive, setSolverDragActive] = useState(false);
  const [solverParsedMeta, setSolverParsedMeta] = useState<ParsedDocMeta | null>(null);
  const [useWebSearch, setUseWebSearch] = useState(true);
  const [helperThink, setHelperThink] = useState(true);
  const [includeProfileHeader, setIncludeProfileHeader] = useState(true);
  const [studentMeta, setStudentMeta] = useState<PdfStudentMeta | null>(null);
  const [helperLoading, setHelperLoading] = useState(false);
  const [helperAnswer, setHelperAnswer] = useState("");
  const [helperThinking, setHelperThinking] = useState("");
  const [helperPromptText, setHelperPromptText] = useState("");
  const [helperDebugMode, setHelperDebugMode] = useState(false);
  const [helperModel, setHelperModel] = useState("");
  const [helperSources, setHelperSources] = useState<WebSource[]>([]);
  const [helperNotes, setHelperNotes] = useState<Array<{ title: string }>>([]);
  const [copied, setCopied] = useState(false);

  const aiElapsed = useElapsedSeconds(helperLoading || waParsing);
  const { upsertExternalTask } = useBackgroundAi();
  const { aiEnabled } = useAiStatus();

  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const t = setTimeout(tick, 0);
    const interval = setInterval(tick, 30000);
    return () => {
      clearTimeout(t);
      clearInterval(interval);
    };
  }, []);

  const loadData = useCallback(async () => {
    try {
      const [dRes, sRes] = await Promise.all([
        fetch("/api/deadlines"),
        fetch("/api/subjects"),
      ]);
      if (dRes.ok) {
        const dJson = await dRes.json();
        setDeadlines(dJson.deadlines || []);
      }
      if (sRes.ok) {
        const sJson = await sRes.json();
        setSubjects(sJson.subjects || []);
      }
    } catch {
      toast.error("Failed to load deadlines");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/deadlines"),
      fetch("/api/subjects"),
      fetch("/api/profile"),
    ])
      .then(async ([dRes, sRes, pRes]) => {
        if (!active) return;
        if (dRes.ok) {
          const dJson = await dRes.json();
          if (active) setDeadlines(dJson.deadlines || []);
        }
        if (sRes.ok) {
          const sJson = await sRes.json();
          if (active) setSubjects(sJson.subjects || []);
        }
        if (pRes.ok) {
          const pJson = await pRes.json();
          if (active && pJson?.user) {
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
      })
      .catch(() => {
        if (active) toast.error("Failed to load deadlines");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filteredDeadlines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return deadlines.filter((d) => {
      if (statusFilter === "OVERDUE") {
        if (d.status === "COMPLETED") return false;
        if (nowMs > 0 && new Date(d.dueAt).getTime() >= nowMs) return false;
      } else if (statusFilter !== "ALL" && d.status !== statusFilter) {
        return false;
      }
      if (typeFilter !== "ALL" && d.deadlineType !== typeFilter) return false;
      if (q) {
        const matchTitle = d.title.toLowerCase().includes(q);
        const matchSub =
          d.subject?.name.toLowerCase().includes(q) ||
          (d.subject?.code || "").toLowerCase().includes(q);
        if (!matchTitle && !matchSub) return false;
      }
      return true;
    });
  }, [deadlines, statusFilter, typeFilter, searchQuery, nowMs]);

  const groupedDeadlines = useMemo(() => {
    const urgentWindowMs = nowMs > 0 ? nowMs + 48 * 3600 * 1000 : 0;
    const urgent: DeadlineItem[] = [];
    const upcoming: DeadlineItem[] = [];
    const completed: DeadlineItem[] = [];

    for (const d of filteredDeadlines) {
      if (d.status === "COMPLETED") {
        completed.push(d);
      } else if (urgentWindowMs > 0 && new Date(d.dueAt).getTime() <= urgentWindowMs) {
        urgent.push(d);
      } else {
        upcoming.push(d);
      }
    }

    return [
      { key: "urgent", label: "Overdue & Due Within 48h", items: urgent, tone: "text-rose-300" },
      { key: "upcoming", label: "Upcoming Queue", items: upcoming, tone: "text-muted-foreground" },
      { key: "completed", label: "Completed", items: completed, tone: "text-emerald-400" },
    ].filter((g) => g.items.length > 0);
  }, [filteredDeadlines, nowMs]);

  const counts = useMemo(() => {
    return {
      all: deadlines.length,
      pending: deadlines.filter((d) => d.status === "PENDING").length,
      inProgress: deadlines.filter((d) => d.status === "IN_PROGRESS").length,
      completed: deadlines.filter((d) => d.status === "COMPLETED").length,
      overdue: deadlines.filter(
        (d) =>
          d.status !== "COMPLETED" &&
          nowMs > 0 &&
          new Date(d.dueAt).getTime() < nowMs,
      ).length,
    };
  }, [deadlines, nowMs]);

  async function parseAssignmentDocument(file: File): Promise<ParsedDocMeta & { text: string } | null> {
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/deadlines/parse", {
      method: "POST",
      body: fd,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json.error || `Could not parse ${file.name}`);
    }
    return {
      text: String(json.text || ""),
      fileName: String(json.fileName || file.name),
      charCount: Number(json.charCount || 0),
      wordCount: Number(json.wordCount || 0),
      pageCount: typeof json.pageCount === "number" ? json.pageCount : null,
      truncated: Boolean(json.truncated),
    };
  }

  async function handleFormFileUpload(file: File | null) {
    if (!file) return;
    setAssignmentParsing(true);
    try {
      const parsed = await parseAssignmentDocument(file);
      if (!parsed) return;
      setQuestions(parsed.text);
      setParsedDocMeta({
        fileName: parsed.fileName,
        charCount: parsed.charCount,
        wordCount: parsed.wordCount,
        pageCount: parsed.pageCount,
        truncated: parsed.truncated,
      });
      setShowParsedPreview(true);
      if (!editing && !title.trim()) {
        const inferred = titleFromFilename(parsed.fileName);
        if (inferred) setTitle(inferred);
      }
      toast.success(
        `Parsed ${parsed.wordCount.toLocaleString()} words from ${parsed.fileName}`,
      );
      if (parsed.truncated) {
        toast.info("Document was capped to 60,000 characters for storage.");
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to parse assignment file",
      );
    } finally {
      setAssignmentParsing(false);
      if (formFileRef.current) formFileRef.current.value = "";
    }
  }

  async function handleSolverFileUpload(file: File | null) {
    if (!file) return;
    setSolverParsing(true);
    try {
      const parsed = await parseAssignmentDocument(file);
      if (!parsed) return;
      setSolverQuestions(parsed.text);
      setSolverParsedMeta({
        fileName: parsed.fileName,
        charCount: parsed.charCount,
        wordCount: parsed.wordCount,
        pageCount: parsed.pageCount,
        truncated: parsed.truncated,
      });
      toast.success(
        `Loaded ${parsed.wordCount.toLocaleString()} words from ${parsed.fileName}`,
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to parse assignment file",
      );
    } finally {
      setSolverParsing(false);
      if (assignFileRef.current) assignFileRef.current.value = "";
    }
  }

  function openNew() {
    setEditing(null);
    setTitle("");
    setQuestions("");
    setAssignmentInputMode("upload");
    setParsedDocMeta(null);
    setShowParsedPreview(true);
    setDeadlineType("ASSIGNMENT");
    setDueDate(format(new Date(Date.now() + 86400000), "yyyy-MM-dd"));
    setDueTime("23:59");
    setPriority("MEDIUM");
    setStatus("PENDING");
    setSubjectId("NONE");
    setDialogOpen(true);
  }

  function openEdit(item: DeadlineItem) {
    const dt = new Date(item.dueAt);
    setEditing(item);
    setTitle(item.title);
    setQuestions(item.questions || "");
    setAssignmentInputMode(item.questions ? "paste" : "upload");
    setParsedDocMeta(null);
    setShowParsedPreview(true);
    setDeadlineType(item.deadlineType);
    setDueDate(format(dt, "yyyy-MM-dd"));
    setDueTime(format(dt, "HH:mm"));
    setPriority(item.priority);
    setStatus(item.status);
    setSubjectId(item.subjectId || "NONE");
    setDialogOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Please enter a deadline title");
      return;
    }
    if (assignmentParsing) {
      toast.info("Please wait for the document to finish parsing");
      return;
    }

    const dueAt = new Date(`${dueDate}T${dueTime}:00`);
    setSubmitting(true);
    try {
      const payload = {
        title: title.trim(),
        description: editing ? editing.description : null,
        questions: questions.trim() || null,
        deadlineType,
        dueAt: dueAt.toISOString(),
        priority,
        status,
        subjectId: subjectId === "NONE" ? null : subjectId,
      };

      const res = await fetch(
        editing ? `/api/deadlines/${editing.id}` : "/api/deadlines",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      if (!res.ok) throw new Error();
      toast.success(editing ? "Deadline updated" : "Deadline created");
      setDialogOpen(false);
      loadData();
    } catch {
      toast.error("Failed to save deadline");
    } finally {
      setSubmitting(false);
    }
  }

  async function cycleStatus(item: DeadlineItem) {
    const order: DeadlineItem["status"][] = [
      "PENDING",
      "IN_PROGRESS",
      "COMPLETED",
    ];
    const next = order[(order.indexOf(item.status) + 1) % order.length];
    try {
      const res = await fetch(`/api/deadlines/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      if (!res.ok) throw new Error();
      toast.success(`Marked as ${next.replace("_", " ").toLowerCase()}`);
      if (helperTarget?.id === item.id) {
        setHelperTarget((prev) => (prev ? { ...prev, status: next } : null));
      }
      loadData();
    } catch {
      toast.error("Failed to update status");
    }
  }

  async function handleDelete(id: string) {
    try {
      const res = await fetch(`/api/deadlines/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      toast.success("Deadline deleted");
      if (helperTarget?.id === id) setHelperTarget(null);
      loadData();
    } catch {
      toast.error("Failed to delete deadline");
    }
  }

  async function parseWhatsApp() {
    if (!waFile && !waText.trim()) {
      toast.error("Upload a WhatsApp .txt export or paste messages first");
      return;
    }
    waAbortRef.current?.abort();
    const ac = new AbortController();
    waAbortRef.current = ac;
    setWaParsing(true);

    const taskId = "whatsapp-extract";
    upsertExternalTask(
      {
        id: taskId,
        feature: "whatsapp_extract",
        title: "WhatsApp Chat Extractor",
        subtitle: `Parsing ${waFile ? waFile.name : "chat text"}...`,
        status: "running",
        actionLabel: "Review Items",
        onOpenResult: () => setWaOpen(true),
      },
      () => ac.abort(),
    );

    try {
      const fd = new FormData();
      if (waFile) fd.append("file", waFile);
      else fd.append("text", waText);

      const res = await fetch("/api/ai/whatsapp", {
        method: "POST",
        body: fd,
        signal: ac.signal,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "WhatsApp parsing failed");

      const dl = (json.deadlines || []).map((d: ExtractedDeadline) => ({
        ...d,
        selected: true,
      }));
      const ev = (json.events || []).map((e: ExtractedEvent) => ({
        ...e,
        selected: true,
      }));
      setWaDeadlines(dl);
      setWaEvents(ev);
      setWaMaterials(json.materials || []);
      upsertExternalTask({
        id: taskId,
        feature: "whatsapp_extract",
        title: "WhatsApp Chat Extractor",
        subtitle: `Found ${dl.length} deadlines, ${ev.length} events`,
        status: "done",
        actionLabel: "Review Items",
        onOpenResult: () => setWaOpen(true),
      });
      toast.success("WhatsApp chat analyzed!");
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        upsertExternalTask({
          id: taskId,
          feature: "whatsapp_extract",
          title: "WhatsApp Chat Extractor",
          subtitle: "Stopped by user",
          status: "stopped",
        });
        toast.info("WhatsApp analysis stopped");
      } else {
        const msg =
          err instanceof Error ? err.message : "Could not parse WhatsApp chat";
        upsertExternalTask({
          id: taskId,
          feature: "whatsapp_extract",
          title: "WhatsApp Chat Extractor",
          subtitle: "Failed",
          status: "error",
          errorText: msg,
        });
        toast.error(msg);
      }
    } finally {
      setWaParsing(false);
    }
  }

  function stopWhatsAppParse() {
    waAbortRef.current?.abort();
  }

  async function importSelectedFromWhatsApp() {
    const selDeadlines = waDeadlines.filter((d) => d.selected);
    const selEvents = waEvents.filter((e) => e.selected);
    if (selDeadlines.length === 0 && selEvents.length === 0) {
      toast.info("Select at least one deadline or event to import");
      return;
    }

    setWaImporting(true);
    try {
      for (const d of selDeadlines) {
        const desc = [
          d.description,
          d.writeupHint ? `Prep hint: ${d.writeupHint}` : null,
        ]
          .filter(Boolean)
          .join("\n");
        await fetch("/api/deadlines", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: d.title,
            description: desc || null,
            deadlineType: d.deadlineType || "ASSIGNMENT",
            dueAt: d.dueAt,
            priority: d.priority || "MEDIUM",
            subjectId: d.subjectId || null,
          }),
        });
      }

      for (const ev of selEvents) {
        await fetch("/api/calendar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: ev.title,
            eventType: ev.eventType || "CUSTOM",
            startAt: ev.startAt,
            endAt: ev.endAt || ev.startAt,
            location: ev.location || null,
            description: ev.description || null,
          }),
        });
      }

      toast.success(
        `Imported ${selDeadlines.length} deadline(s) & ${selEvents.length} calendar event(s)!`,
      );
      setWaOpen(false);
      setWaDeadlines([]);
      setWaEvents([]);
      setWaMaterials([]);
      setWaText("");
      setWaFile(null);
      loadData();
    } catch {
      toast.error("Failed to import some items");
    } finally {
      setWaImporting(false);
    }
  }

  function openInspector(item: DeadlineItem) {
    setHelperTarget(item);
    const savedMode =
      item.aiAnswerMode === "project_report" ||
      item.aiAnswerMode === "viva_prep" ||
      item.aiAnswerMode === "answer"
        ? item.aiAnswerMode
        : item.deadlineType === "PROJECT"
          ? "project_report"
          : "answer";
    setHelperMode(savedMode);
    setSolverQuestions(item.questions || "");
    setSolverInputMode(item.questions ? "paste" : "upload");
    setSolverParsedMeta(null);
    setHelperAnswer(item.aiAnswer || "");
    setHelperThinking("");
    setHelperPromptText("");

    if (item.aiSources) {
      try {
        const parsed = JSON.parse(item.aiSources);
        setHelperSources(parsed.webSources || []);
        setHelperNotes(parsed.openedNotes || []);
      } catch {
        setHelperSources([]);
        setHelperNotes([]);
      }
    } else {
      setHelperSources([]);
      setHelperNotes([]);
    }
  }

  function stopSolver() {
    solverAbortRef.current?.abort();
  }

  async function generateAnswer(modeOverride?: "answer" | "project_report" | "viva_prep") {
    if (!helperTarget) return;
    const targetItem = helperTarget;
    solverAbortRef.current?.abort();
    const ac = new AbortController();
    solverAbortRef.current = ac;

    const mode = modeOverride || helperMode;
    setHelperMode(mode);
    setHelperLoading(true);
    setHelperAnswer("");
    setHelperThinking("");
    setHelperPromptText("");
    setHelperSources([]);
    setHelperNotes([]);

    const taskId = `solver-${targetItem.id}`;
    upsertExternalTask(
      {
        id: taskId,
        feature: `deadline_solver_${mode}`,
        title: "Assignment AI Solver",
        subtitle: `Solving ${targetItem.title}...`,
        status: "running",
        actionLabel: "View Solution",
        onOpenResult: () => {
          setHelperTarget(targetItem);
        },
      },
      () => ac.abort(),
    );

    try {
      const fd = new FormData();
      fd.append("deadlineId", targetItem.id);
      fd.append("mode", mode);
      fd.append("questions", solverQuestions);
      fd.append("useWebSearch", String(useWebSearch));
      fd.append("think", String(helperThink));
      fd.append("includeProfileHeader", String(includeProfileHeader));
      fd.append("stream", "true");

      const res = await fetch("/api/ai/deadline-helper", {
        method: "POST",
        body: fd,
        signal: ac.signal,
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "AI solver failed");
      }

      await readSseStream<
        {
          openedNotes?: Array<{ title: string }>;
          webSources?: WebSource[];
          savedQuestions?: string;
          debugMode?: boolean;
          model?: string;
          promptPreview?: string;
        },
        {
          answer: string;
          openedNotes?: Array<{ title: string }>;
          webSources?: WebSource[];
          savedQuestions?: string;
        }
      >(res, {
        onMeta: (meta) => {
          if (meta.webSources) setHelperSources(meta.webSources);
          if (meta.openedNotes) setHelperNotes(meta.openedNotes);
          if (meta.savedQuestions) setSolverQuestions(meta.savedQuestions);
          if (meta.debugMode !== undefined) setHelperDebugMode(meta.debugMode);
          if (meta.model) setHelperModel(meta.model);
          if (meta.promptPreview) setHelperPromptText(meta.promptPreview);
        },
        onThinking: (txt) => {
          setHelperThinking((prev) => prev + txt);
        },
        onToken: (tok) => {
          setHelperAnswer((prev) => prev + tok);
        },
        onDone: (json) => {
          const solvedText = json.answer || "";
          setHelperAnswer(solvedText);
          setHelperSources(json.webSources || []);
          setHelperNotes(json.openedNotes || []);
          if (json.savedQuestions) {
            setSolverQuestions(json.savedQuestions);
          }
          const updatedItem: DeadlineItem = {
            ...targetItem,
            questions: json.savedQuestions || targetItem.questions,
            aiAnswer: solvedText || targetItem.aiAnswer,
            aiAnswerMode: mode,
            aiSources: JSON.stringify({
              openedNotes: json.openedNotes || [],
              webSources: json.webSources || [],
            }),
          };
          setDeadlines((prev) =>
            prev.map((d) => (d.id === targetItem.id ? updatedItem : d)),
          );
          setHelperTarget((prev) =>
            prev && prev.id === targetItem.id ? updatedItem : prev,
          );
          upsertExternalTask({
            id: taskId,
            feature: `deadline_solver_${mode}`,
            title: "Assignment AI Solver",
            subtitle: `Solution ready for ${targetItem.title}`,
            status: "done",
            actionLabel: "View Solution",
            onOpenResult: () => openInspector(updatedItem),
          });
        },
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        upsertExternalTask({
          id: taskId,
          feature: `deadline_solver_${mode}`,
          title: "Assignment AI Solver",
          subtitle: "Stopped by user",
          status: "stopped",
        });
        toast.info("Generation stopped");
      } else {
        const msg =
          err instanceof Error ? err.message : "Could not solve assignment";
        upsertExternalTask({
          id: taskId,
          feature: `deadline_solver_${mode}`,
          title: "Assignment AI Solver",
          subtitle: "Failed",
          status: "error",
          errorText: msg,
        });
        toast.error(msg);
        setHelperAnswer(`Error: ${msg}`);
      }
    } finally {
      setHelperLoading(false);
    }
  }

  async function copyAnswer() {
    if (!helperAnswer) return;
    await navigator.clipboard.writeText(helperAnswer);
    setCopied(true);
    toast.success("Answer copied!");
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Target}
        eyebrow="Submissions & Exams"
        accentColor="amber"
        title={
          aiEnabled ? (
            <>
              Deadlines &amp; <span className="gradient-text">Solver Studio</span>
            </>
          ) : (
            <>
              Deadlines &amp; <span className="gradient-text">Queue</span>
            </>
          )
        }
        description={
          aiEnabled
            ? "Grouped queue with one-click assignment solving, PDF export, and WhatsApp extraction."
            : "Grouped submission tracker across assignments, lab exams, mid-sems, and projects."
        }
        secondaryAction={
          aiEnabled ? (
            <Button
              variant="outline"
              size="sm"
              className="h-9 border-white/10"
              onClick={() => setWaOpen(true)}
            >
              <MessageSquareText className="h-4 w-4 text-emerald-400" />
              WhatsApp Import
            </Button>
          ) : undefined
        }
        primaryAction={
          <Button variant="glow" size="sm" className="h-9" onClick={openNew}>
            <Plus className="h-4 w-4" />
            New Deadline
          </Button>
        }
      />

      {/* Unified Command Filter Bar */}
      <div className="studio-shell px-3 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex items-center gap-1 overflow-x-auto pb-1 lg:pb-0">
          {(
            [
              { key: "ALL", label: "All", count: counts.all },
              { key: "PENDING", label: "Pending", count: counts.pending },
              { key: "IN_PROGRESS", label: "In Progress", count: counts.inProgress },
              { key: "OVERDUE", label: "Overdue", count: counts.overdue, danger: true },
              { key: "COMPLETED", label: "Done", count: counts.completed },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={cn(
                  "px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors",
                  active
                    ? "bg-primary/20 text-foreground border border-primary/40"
                    : "text-muted-foreground hover:text-foreground hover:bg-white/[0.04] border border-transparent",
                )}
              >
                <span className={"danger" in tab && tab.danger && tab.count > 0 ? "text-rose-400" : ""}>
                  {tab.label}
                </span>
                <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.2 rounded bg-white/[0.06] text-muted-foreground">
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-52">
            <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by title or subject..."
              className="h-8 pl-8 text-xs bg-black/25 border-white/10"
            />
          </div>
          <Select value={typeFilter} onValueChange={setTypeFilter}>
            <SelectTrigger className="h-8 w-[148px] text-xs bg-black/25 border-white/10">
              <SelectValue placeholder="All Categories" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Categories</SelectItem>
              {DEADLINE_TYPES.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Full-Width Grouped Deadline Queue */}
      <div className="space-y-4">
        {loading ? (
          <div className="studio-shell p-4 space-y-2.5">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-12 rounded-lg shimmer" />
            ))}
          </div>
        ) : groupedDeadlines.length === 0 ? (
          <div className="studio-shell p-10 text-center space-y-3">
            <div className="h-12 w-12 rounded-2xl bg-primary/15 border border-primary/30 flex items-center justify-center mx-auto">
              <Target className="h-5 w-5 text-primary" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-semibold">No matching deadlines</h3>
              <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                {deadlines.length === 0
                  ? "Create your first assignment or extract dates from WhatsApp."
                  : "Try adjusting your status, category, or search filter."}
              </p>
            </div>
            <Button size="sm" variant="glow" onClick={openNew}>
              <Plus className="h-3.5 w-3.5" /> Add Deadline
            </Button>
          </div>
        ) : (
          groupedDeadlines.map((group) => (
            <section key={group.key} className="studio-shell overflow-hidden">
              <div className="px-4 py-2.5 border-b border-white/[0.06] bg-white/[0.02] flex items-center justify-between">
                <span className={cn("text-[11px] font-semibold uppercase tracking-[0.12em]", group.tone)}>
                  {group.label}
                </span>
                <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                  {group.items.length}
                </span>
              </div>

              <div className="divide-y divide-white/[0.06]">
                {group.items.map((item) => {
                  const isOverdue =
                    item.status !== "COMPLETED" &&
                    nowMs > 0 &&
                    new Date(item.dueAt).getTime() < nowMs;
                  const selected = helperTarget?.id === item.id;
                  const pInfo = priorityIndicator(item.priority);

                  return (
                    <div
                      key={item.id}
                      onClick={() => (aiEnabled ? openInspector(item) : openEdit(item))}
                      className={cn(
                        "group px-4 py-3 flex items-center justify-between gap-3 cursor-pointer transition-colors",
                        selected
                          ? "bg-primary/15 border-l-2 border-l-primary"
                          : "hover:bg-white/[0.03]",
                        item.status === "COMPLETED" && "opacity-65",
                      )}
                    >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              cycleStatus(item);
                            }}
                            className="text-muted-foreground hover:text-primary transition-colors cursor-pointer shrink-0"
                            title="Cycle status: Pending -> In Progress -> Completed"
                          >
                            {item.status === "COMPLETED" ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                            ) : item.status === "IN_PROGRESS" ? (
                              <Clock className="h-4 w-4 text-amber-400" />
                            ) : (
                              <Circle className="h-4 w-4" />
                            )}
                          </button>

                          <span
                            className={cn("h-2 w-2 rounded-full shrink-0", pInfo.dot)}
                            title={`Priority: ${pInfo.label}`}
                          />

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={cn(
                                  "text-[13px] font-medium truncate",
                                  item.status === "COMPLETED" && "line-through",
                                )}
                              >
                                {item.title}
                              </span>
                              {item.aiAnswer ? (
                                <span className="px-1.5 py-0.2 rounded text-[9px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
                                  SOLVED
                                </span>
                              ) : item.questions ? (
                                <span className="px-1.5 py-0.2 rounded text-[9px] font-medium bg-primary/15 text-accent border border-primary/30 shrink-0">
                                  SHEET READY
                                </span>
                              ) : null}
                            </div>

                            <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-0.5 flex-wrap">
                              <span className="uppercase tracking-wide text-[10px]">
                                {item.deadlineType.replace("_", " ")}
                              </span>
                              {item.subject && (
                                <>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-1 text-foreground/85">
                                    <span
                                      className="h-1.5 w-1.5 rounded-full"
                                      style={{ backgroundColor: item.subject.color }}
                                    />
                                    {item.subject.code || item.subject.name}
                                  </span>
                                </>
                              )}
                              {isOverdue && (
                                <>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-1 text-rose-400 font-medium">
                                    <AlertTriangle className="h-3 w-3" />
                                    Overdue
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div
                          className="flex items-center gap-2 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="text-right hidden sm:block mr-1">
                            <p
                              className={cn(
                                "text-xs font-mono tabular-nums font-medium",
                                getDeadlineColor(item.dueAt),
                              )}
                            >
                              {formatRelativeTime(item.dueAt)}
                            </p>
                            <p className="text-[10px] font-mono tabular-nums text-muted-foreground">
                              {formatDateTime(item.dueAt)}
                            </p>
                          </div>

                          {aiEnabled && (
                            <Button
                              size="sm"
                              variant={item.aiAnswer ? "outline" : "default"}
                              className="h-7 px-2.5 text-[11px]"
                              onClick={() => openInspector(item)}
                            >
                              <Sparkles className="h-3 w-3" />
                              {item.aiAnswer ? "Solution" : "Solve"}
                            </Button>
                          )}

                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 opacity-60 group-hover:opacity-100"
                            onClick={() => openEdit(item)}
                            title="Edit deadline"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 opacity-60 group-hover:opacity-100 text-muted-foreground hover:text-rose-400"
                            onClick={() => handleDelete(item.id)}
                            title="Delete deadline"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>

      {/* AI Assignment & Project Answer Solver Popup Modal */}
      <Dialog
        open={Boolean(helperTarget)}
        onOpenChange={(open) => {
          if (!open) setHelperTarget(null);
        }}
      >
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          {helperTarget && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-primary" />
                  AI Assignment &amp; Project Solver
                </DialogTitle>
                <DialogDescription className="tabular-nums">
                  {helperTarget.title}
                  {helperTarget.subject ? ` · ${helperTarget.subject.name}` : ""}
                  {` · Due ${formatDateTime(helperTarget.dueAt)} (${formatRelativeTime(helperTarget.dueAt)})`}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                {helperTarget.description && (
                  <div className="rounded-xl border border-white/[0.07] bg-black/20 p-3 text-xs text-muted-foreground whitespace-pre-wrap">
                    {helperTarget.description}
                  </div>
                )}

                {!aiEnabled ? (
                  <div className="rounded-xl border border-white/[0.07] bg-black/20 p-4 text-center space-y-2">
                    <p className="text-xs text-muted-foreground">
                      Enable AI Engine in Settings to auto-solve questions grounded in your notes and export submission PDFs.
                    </p>
                    <Button size="sm" variant="outline" onClick={() => openEdit(helperTarget)}>
                      <Edit2 className="h-3.5 w-3.5" /> Edit Details
                    </Button>
                  </div>
                ) : (
                  <>
                    {/* Mode Switcher + AI Toggles */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {(
                          [
                            { id: "answer", label: "Assignment Answer" },
                            { id: "project_report", label: "Project / Lab Report" },
                            { id: "viva_prep", label: "Exam / Viva Q&A" },
                          ] as const
                        ).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setHelperMode(m.id)}
                            disabled={helperLoading}
                            className={cn(
                              "px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors",
                              helperMode === m.id
                                ? "bg-primary text-white border-primary"
                                : "border-white/10 bg-white/[0.02] text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setIncludeProfileHeader(!includeProfileHeader)}
                          disabled={helperLoading}
                          className={cn(
                            "px-2.5 py-1 rounded-lg text-[11px] font-medium border inline-flex items-center gap-1.5 cursor-pointer transition-colors",
                            includeProfileHeader
                              ? "bg-primary/20 border-primary/50 text-primary"
                              : "border-white/10 text-muted-foreground hover:text-foreground",
                          )}
                        >
                          <UserCheck className="h-3 w-3" />
                          Profile Header {includeProfileHeader ? "On" : "Off"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setUseWebSearch(!useWebSearch)}
                          disabled={helperLoading}
                          className={cn(
                            "px-2.5 py-1 rounded-lg text-[11px] font-medium border inline-flex items-center gap-1.5 cursor-pointer transition-colors",
                            useWebSearch
                              ? "bg-primary/20 border-primary/50 text-primary"
                              : "border-white/10 text-muted-foreground hover:text-foreground",
                          )}
                        >
                          <Globe className="h-3 w-3" />
                          Web Search {useWebSearch ? "On" : "Off"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setHelperThink(!helperThink)}
                          disabled={helperLoading}
                          className={cn(
                            "px-2.5 py-1 rounded-lg text-[11px] font-medium border inline-flex items-center gap-1.5 cursor-pointer transition-colors",
                            helperThink
                              ? "bg-primary/20 border-primary/50 text-primary"
                              : "border-white/10 text-muted-foreground hover:text-foreground",
                          )}
                        >
                          <Brain className="h-3 w-3" />
                          Think {helperThink ? "On" : "Off"}
                        </button>
                      </div>
                    </div>

                    {/* Prompt Box (Upload PDF/Docs or Paste Text) */}
                    <div className="space-y-3 rounded-xl border border-white/[0.08] bg-black/25 p-3.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <Label className="text-xs font-medium">
                            Assignment Sheet / Questions
                          </Label>
                          {solverQuestions.trim() && (
                            <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-white/[0.06] text-muted-foreground">
                              {countWords(solverQuestions).toLocaleString()} words
                            </span>
                          )}
                        </div>
                        <SegmentedControl
                          value={solverInputMode}
                          onChange={setSolverInputMode}
                          options={[
                            { value: "upload", label: "Upload PDF / Docs" },
                            { value: "paste", label: "Paste Text" },
                          ]}
                        />
                      </div>

                      <input
                        ref={assignFileRef}
                        type="file"
                        accept=".pdf,.docx,.doc,.odt,.pptx,.rtf,.txt,.md"
                        className="hidden"
                        onChange={(e) => handleSolverFileUpload(e.target.files?.[0] || null)}
                      />

                      {solverInputMode === "upload" ? (
                        <div className="space-y-2.5">
                          {solverParsing ? (
                            <div className="rounded-xl border border-primary/30 bg-primary/[0.06] p-5 flex items-center justify-center gap-2.5 text-xs text-accent">
                              <Loader2 className="h-4 w-4 animate-spin text-primary" />
                              <span>Parsing assignment document for AI...</span>
                            </div>
                          ) : solverQuestions.trim() ? (
                            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] p-3 space-y-2">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-2 min-w-0">
                                  <FileCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                                  <span className="text-xs font-medium text-foreground truncate">
                                    {solverParsedMeta?.fileName || "Loaded Assignment Content"}
                                  </span>
                                  <span className="text-[10px] font-mono text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 rounded">
                                    {countWords(solverQuestions).toLocaleString()} words
                                    {solverParsedMeta?.pageCount
                                      ? ` · ${solverParsedMeta.pageCount}p`
                                      : ""}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-7 text-[11px]"
                                    onClick={() => assignFileRef.current?.click()}
                                    disabled={helperLoading}
                                  >
                                    <Upload className="h-3 w-3" /> Replace
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 text-[11px]"
                                    onClick={() => setSolverInputMode("paste")}
                                  >
                                    View / Edit
                                  </Button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSolverQuestions("");
                                      setSolverParsedMeta(null);
                                    }}
                                    disabled={helperLoading}
                                    className="p-1 text-muted-foreground hover:text-rose-400 cursor-pointer"
                                    title="Clear assignment text"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                              <p className="text-[11px] text-muted-foreground line-clamp-3 whitespace-pre-wrap">
                                {solverQuestions.slice(0, 360)}
                                {solverQuestions.length > 360 ? "..." : ""}
                              </p>
                            </div>
                          ) : (
                            <div
                              role="button"
                              tabIndex={0}
                              onClick={() => !helperLoading && assignFileRef.current?.click()}
                              onKeyDown={(e) => {
                                if ((e.key === "Enter" || e.key === " ") && !helperLoading) {
                                  e.preventDefault();
                                  assignFileRef.current?.click();
                                }
                              }}
                              onDragOver={(e) => {
                                e.preventDefault();
                                if (!helperLoading) setSolverDragActive(true);
                              }}
                              onDragLeave={() => setSolverDragActive(false)}
                              onDrop={(e) => {
                                e.preventDefault();
                                setSolverDragActive(false);
                                if (!helperLoading) {
                                  handleSolverFileUpload(e.dataTransfer.files?.[0] || null);
                                }
                              }}
                              className={cn(
                                "rounded-xl border border-dashed p-5 text-center transition-all cursor-pointer",
                                solverDragActive
                                  ? "border-primary bg-primary/15"
                                  : "border-primary/35 bg-primary/[0.04] hover:border-primary/65 hover:bg-primary/[0.08]",
                                helperLoading && "opacity-50 pointer-events-none",
                              )}
                            >
                              <div className="mx-auto mb-2 h-9 w-9 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center">
                                <Upload className="h-4 w-4 text-primary" />
                              </div>
                              <p className="text-xs font-medium text-foreground">
                                Drop your assignment PDF or Word doc here, or{" "}
                                <span className="text-accent underline underline-offset-2">
                                  browse
                                </span>
                              </p>
                              <p className="text-[11px] text-muted-foreground mt-1">
                                Supports PDF, DOCX, DOC, ODT, PPTX, RTF, TXT
                              </p>
                            </div>
                          )}
                        </div>
                      ) : (
                        <Textarea
                          rows={5}
                          placeholder="Paste assignment questions, numericals, or rubric... (drag bottom-right corner to resize)"
                          value={solverQuestions}
                          onChange={(e) => setSolverQuestions(e.target.value)}
                          disabled={helperLoading}
                          className="text-xs min-h-[115px] resize-y"
                        />
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-muted-foreground">
                          Grounded in subject notes{useWebSearch ? " & web search" : ""}.
                        </span>
                        <div className="flex items-center gap-2">
                          {helperLoading && (
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              className="h-8 text-xs"
                              onClick={stopSolver}
                            >
                              <Square className="h-3 w-3" /> Stop
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="glow"
                            className="h-8 text-xs"
                            onClick={() => generateAnswer()}
                            disabled={helperLoading || solverParsing}
                          >
                            {helperLoading ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Solving ({aiElapsed}s)
                              </>
                            ) : helperAnswer ? (
                              <>
                                <Sparkles className="h-3.5 w-3.5" /> Regenerate
                              </>
                            ) : (
                              <>
                                <Sparkles className="h-3.5 w-3.5" /> Generate Solution
                              </>
                            )}
                          </Button>
                        </div>
                      </div>
                    </div>

                    {/* Generated Solution Output */}
                    {(helperLoading || helperAnswer) && (
                      <div className="rounded-xl border border-white/[0.08] bg-black/25 p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                            Solution Output
                          </span>
                          {helperAnswer && !helperLoading && (
                            <div className="flex items-center gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 px-2.5 text-[11px]"
                                onClick={() => {
                                  const ok = exportElementAsPdf({
                                    title: helperTarget.title || "Assignment Solution",
                                    subtitle:
                                      helperMode === "project_report"
                                        ? "Academic Project / Lab Report"
                                        : helperMode === "viva_prep"
                                          ? "Exam & Viva Preparation Q&A"
                                          : "Assignment Submission",
                                    subjectName: helperTarget.subject?.name || null,
                                    categoryLabel: helperTarget.deadlineType.replace("_", " "),
                                    dueDateLabel: formatDateTime(helperTarget.dueAt),
                                    contentElement: solverAnswerRef.current,
                                    student: studentMeta,
                                    includeStudentHeader: includeProfileHeader,
                                  });
                                  if (!ok) toast.error("Could not prepare PDF print view");
                                }}
                              >
                                <FileDown className="h-3 w-3 text-primary" />
                                PDF
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 px-2.5 text-[11px]"
                                onClick={copyAnswer}
                              >
                                {copied ? (
                                  <Check className="h-3 w-3 text-emerald-400" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                                {copied ? "Copied" : "Copy"}
                              </Button>
                            </div>
                          )}
                        </div>

                        <AiDebugPanel
                          active={helperDebugMode}
                          loading={helperLoading && !helperAnswer}
                          elapsedSeconds={aiElapsed}
                          thinkingText={helperThinking}
                          promptText={helperPromptText}
                          model={helperModel}
                        />

                        {helperLoading && !helperAnswer ? (
                          <div className="flex flex-col items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                            <Loader2 className="h-5 w-5 animate-spin text-primary" />
                            <span>
                              {helperThinking.length > 0
                                ? `Reasoning (${helperThinking.length} chars) · ${aiElapsed}s`
                                : `Waiting for model tokens · ${aiElapsed}s`}
                            </span>
                          </div>
                        ) : (
                          <div ref={solverAnswerRef} className="max-h-[420px] overflow-y-auto pr-1">
                            <MarkdownRenderer content={helperAnswer} />
                          </div>
                        )}

                        {(helperNotes.length > 0 || helperSources.length > 0) &&
                          !helperLoading && (
                            <div className="pt-2.5 border-t border-white/[0.06] flex flex-wrap gap-1.5">
                              {helperNotes.map((n, i) => (
                                <Badge key={i} variant="outline" className="text-[10px]">
                                  Note: {n.title}
                                </Badge>
                              ))}
                              {helperSources.map((s, i) => (
                                <a
                                  key={i}
                                  href={s.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 rounded-md border border-white/10 px-2 py-0.5 text-[10px] text-accent hover:border-primary"
                                >
                                  <Globe className="h-2.5 w-2.5" />
                                  {s.title.slice(0, 38)}
                                </a>
                              ))}
                            </div>
                          )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Create / Edit Deadline Modal */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto p-0 gap-0 border-glass-border bg-[#0d0d1f]/98">
          <div className="px-6 pt-5 pb-4 border-b border-white/[0.07] bg-gradient-to-r from-primary/[0.09] via-indigo-500/[0.04] to-transparent">
            <DialogHeader className="space-y-1">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-xl bg-primary/15 border border-primary/35 flex items-center justify-center shrink-0 shadow-[0_0_20px_rgba(124,58,237,0.2)]">
                  <Target className="h-4.5 w-4.5 text-primary" />
                </div>
                <div>
                  <DialogTitle className="text-base font-semibold">
                    {editing ? "Edit Deadline" : "Add Deadline & Assignment"}
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                    Set the schedule and upload your assignment PDF/Doc or paste questions for AI Solve.
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>
          </div>

          <form onSubmit={handleSave} className="p-6 space-y-5">
            {/* Title */}
            <div className="space-y-1.5">
              <Label htmlFor="dl-title" className="text-xs font-medium text-foreground/90">
                Title
              </Label>
              <Input
                id="dl-title"
                placeholder="e.g., DBMS Assignment 2 — Normalization & ER Model"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="h-10 bg-black/30 border-white/10 focus:border-primary/60"
                required
              />
            </div>

            {/* Category Quick Pills */}
            <div className="space-y-2">
              <Label className="text-xs font-medium text-foreground/90">
                Category
              </Label>
              <div className="flex flex-wrap gap-1.5">
                {DEADLINE_TYPES.map((t) => {
                  const active = deadlineType === t.value;
                  return (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() =>
                        setDeadlineType(t.value as DeadlineItem["deadlineType"])
                      }
                      className={cn(
                        "px-3 py-1.5 rounded-lg text-xs font-medium border transition-all cursor-pointer",
                        active
                          ? "bg-primary/20 border-primary/50 text-accent shadow-[0_0_12px_rgba(124,58,237,0.2)]"
                          : "border-white/10 bg-white/[0.02] text-muted-foreground hover:text-foreground hover:border-white/20",
                      )}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Subject & Schedule Grid */}
            <div className="rounded-xl border border-white/[0.08] bg-black/25 p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground/90">
                    Subject
                  </Label>
                  <Select value={subjectId} onValueChange={setSubjectId}>
                    <SelectTrigger className="h-10 bg-input/70 border-glass-border">
                      <SelectValue placeholder="General / None" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="NONE">General / None</SelectItem>
                      {subjects.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.code ? `${s.code} — ${s.name}` : s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="dl-date" className="text-xs font-medium text-foreground/90">
                    Due Date
                  </Label>
                  <DateInputDDMMYYYY
                    id="dl-date"
                    value={dueDate}
                    onChange={setDueDate}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="dl-time" className="text-xs font-medium text-foreground/90">
                    Due Time
                  </Label>
                  <TimePickerInput
                    id="dl-time"
                    value={dueTime}
                    onChange={setDueTime}
                  />
                </div>
              </div>

              {/* Priority & Status */}
              <div className={cn("grid gap-4 pt-1 border-t border-white/[0.06]", editing ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1")}>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-foreground/90">
                    Priority
                  </Label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {PRIORITY_OPTIONS.map((opt) => {
                      const active = priority === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setPriority(opt.value)}
                          className={cn(
                            "h-8 px-2 rounded-lg text-xs font-medium border inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer",
                            active
                              ? "bg-primary/20 border-primary/50 text-foreground"
                              : "border-white/10 bg-white/[0.02] text-muted-foreground hover:text-foreground",
                          )}
                        >
                          <span className={cn("h-1.5 w-1.5 rounded-full shrink-0", opt.dot)} />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {editing && (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-foreground/90">
                      Status
                    </Label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {STATUS_OPTIONS.map((opt) => {
                        const active = status === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setStatus(opt.value)}
                            className={cn(
                              "h-8 px-2 rounded-lg text-xs font-medium border transition-all cursor-pointer truncate",
                              active
                                ? "bg-primary/20 border-primary/50 text-accent"
                                : "border-white/10 bg-white/[0.02] text-muted-foreground hover:text-foreground",
                            )}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Assignment Document Upload / Paste Questions */}
            <div className="rounded-xl border border-white/[0.08] bg-black/25 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <FileText className="h-3.5 w-3.5 text-primary" />
                    <Label className="text-xs font-semibold text-foreground">
                      Assignment Questions / Sheet
                    </Label>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-primary/15 text-accent border border-primary/30">
                      AI Ready
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Upload a PDF / Word document or paste text directly for AI Solve.
                  </p>
                </div>

                <SegmentedControl
                  value={assignmentInputMode}
                  onChange={setAssignmentInputMode}
                  options={[
                    { value: "upload", label: "Upload PDF / Docs" },
                    { value: "paste", label: "Paste Text" },
                  ]}
                />
              </div>

              <input
                ref={formFileRef}
                type="file"
                accept=".pdf,.docx,.doc,.odt,.pptx,.rtf,.txt,.md"
                className="hidden"
                onChange={(e) => handleFormFileUpload(e.target.files?.[0] || null)}
              />

              {assignmentInputMode === "upload" ? (
                <div className="space-y-2.5">
                  {assignmentParsing ? (
                    <div className="rounded-xl border border-primary/35 bg-primary/[0.07] p-6 flex flex-col items-center justify-center gap-2 text-center">
                      <Loader2 className="h-5 w-5 animate-spin text-primary" />
                      <div className="space-y-0.5">
                        <p className="text-xs font-medium text-foreground">
                          Extracting assignment text...
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Parsing pages and formatting questions for AI Solve
                        </p>
                      </div>
                    </div>
                  ) : questions.trim() ? (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.05] p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="h-8 w-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                            <FileCheck className="h-4 w-4 text-emerald-400" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-foreground truncate">
                              {parsedDocMeta?.fileName || "Attached Assignment Text"}
                            </p>
                            <p className="text-[11px] text-emerald-300/90 font-mono tabular-nums">
                              {countWords(questions).toLocaleString()} words ·{" "}
                              {questions.length.toLocaleString()} chars
                              {parsedDocMeta?.pageCount
                                ? ` · ${parsedDocMeta.pageCount} pages`
                                : ""}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px] border-white/10"
                            onClick={() => formFileRef.current?.click()}
                          >
                            <Upload className="h-3 w-3" />
                            Replace
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 text-[11px]"
                            onClick={() => setAssignmentInputMode("paste")}
                          >
                            <ClipboardPaste className="h-3 w-3" />
                            Edit Text
                          </Button>
                          <button
                            type="button"
                            onClick={() => {
                              setQuestions("");
                              setParsedDocMeta(null);
                            }}
                            className="p-1.5 rounded-md text-muted-foreground hover:text-rose-400 hover:bg-white/[0.04] cursor-pointer transition-colors"
                            title="Remove parsed assignment"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="border-t border-white/[0.06] pt-2">
                        <button
                          type="button"
                          onClick={() => setShowParsedPreview((v) => !v)}
                          className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          {showParsedPreview ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                          {showParsedPreview ? "Hide extracted preview" : "Show extracted preview"}
                        </button>
                        {showParsedPreview && (
                          <div className="mt-2 max-h-32 overflow-y-auto rounded-lg bg-black/35 border border-white/[0.06] p-2.5 text-[11px] text-muted-foreground whitespace-pre-wrap leading-relaxed">
                            {questions.slice(0, 1500)}
                            {questions.length > 1500 ? "\n..." : ""}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => formFileRef.current?.click()}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          formFileRef.current?.click();
                        }
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setAssignmentDragActive(true);
                      }}
                      onDragLeave={() => setAssignmentDragActive(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setAssignmentDragActive(false);
                        handleFormFileUpload(e.dataTransfer.files?.[0] || null);
                      }}
                      className={cn(
                        "rounded-xl border border-dashed p-6 text-center transition-all cursor-pointer",
                        assignmentDragActive
                          ? "border-primary bg-primary/15"
                          : "border-primary/35 bg-primary/[0.04] hover:border-primary/65 hover:bg-primary/[0.08]",
                      )}
                    >
                      <div className="mx-auto mb-2.5 h-10 w-10 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center">
                        <Upload className="h-4.5 w-4.5 text-primary" />
                      </div>
                      <p className="text-xs font-medium text-foreground">
                        Drop your assignment PDF or Word document here, or{" "}
                        <span className="text-accent underline underline-offset-2">
                          browse files
                        </span>
                      </p>
                      <div className="mt-2.5 flex items-center justify-center gap-1.5 flex-wrap">
                        {["PDF", "DOCX", "DOC", "ODT", "PPTX", "TXT"].map((ext) => (
                          <span
                            key={ext}
                            className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-white/[0.05] border border-white/10 text-muted-foreground"
                          >
                            .{ext.toLowerCase()}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <Textarea
                    id="dl-questions"
                    rows={5}
                    placeholder="Paste assignment questions, numericals, problem statement, or rubric..."
                    value={questions}
                    onChange={(e) => {
                      setQuestions(e.target.value);
                      if (parsedDocMeta) setParsedDocMeta(null);
                    }}
                    className="text-xs min-h-[128px] bg-black/35 border-white/10 resize-y"
                  />
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span className="font-mono tabular-nums">
                      {countWords(questions).toLocaleString()} words ·{" "}
                      {questions.length.toLocaleString()} chars
                    </span>
                    {questions.trim() && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuestions("");
                          setParsedDocMeta(null);
                        }}
                        className="text-muted-foreground hover:text-rose-400 cursor-pointer"
                      >
                        Clear text
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <DialogFooter className="pt-2 border-t border-white/[0.07]">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="glow"
                disabled={submitting || assignmentParsing}
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Saving...
                  </>
                ) : assignmentParsing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Parsing File...
                  </>
                ) : editing ? (
                  "Save Changes"
                ) : (
                  "Create Deadline"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* WhatsApp Chat Extractor Modal */}
      <Dialog open={waOpen} onOpenChange={setWaOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MessageSquareText className="h-5 w-5 text-emerald-400" />
              WhatsApp Group Chat Extractor
            </DialogTitle>
            <DialogDescription>
              Upload your exported WhatsApp <code>.txt</code> chat or paste
              messages to extract assignments, exams, calendar events, and shared
              notes.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-glass-border bg-muted/25 p-3 flex-wrap">
              <div className="flex items-center gap-2.5 min-w-0">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => waFileRef.current?.click()}
                  disabled={waParsing}
                >
                  <Upload className="h-4 w-4" />
                  {waFile ? "Change .txt File" : "Choose WhatsApp .txt Export"}
                </Button>
                {waFile && (
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs text-accent max-w-[240px] truncate">
                    <span className="truncate">{waFile.name}</span>
                    <button
                      type="button"
                      onClick={() => setWaFile(null)}
                      className="text-muted-foreground hover:text-foreground cursor-pointer"
                      aria-label="Clear file"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                )}
                <input
                  ref={waFileRef}
                  type="file"
                  accept=".txt,text/plain"
                  className="hidden"
                  onChange={(e) => setWaFile(e.target.files?.[0] || null)}
                />
              </div>

              <div className="flex items-center gap-2">
                {waParsing && (
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    onClick={stopWhatsAppParse}
                  >
                    <Square className="h-3.5 w-3.5" /> Stop
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="glow"
                  onClick={parseWhatsApp}
                  disabled={waParsing || (!waFile && !waText.trim())}
                >
                  {waParsing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Analyzing ({aiElapsed}s)
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" /> Extract Deadlines &amp; Events
                    </>
                  )}
                </Button>
              </div>
            </div>

            {!waFile && (
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Or paste WhatsApp messages directly
                </Label>
                <Textarea
                  rows={5}
                  placeholder="[10/03/26, 4:15 PM] CR: DBMS Assignment 2 submit by Friday..."
                  value={waText}
                  onChange={(e) => setWaText(e.target.value)}
                  disabled={waParsing}
                />
              </div>
            )}

            {(waDeadlines.length > 0 ||
              waEvents.length > 0 ||
              waMaterials.length > 0) && (
              <div className="space-y-4 pt-2 border-t border-glass-border">
                {waDeadlines.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                      <Target className="h-4 w-4 text-fuchsia-400" />
                      Extracted Deadlines ({waDeadlines.length})
                    </h4>
                    <div className="space-y-2">
                      {waDeadlines.map((d, i) => (
                        <div
                          key={i}
                          className="flex items-start gap-2.5 rounded-xl border border-glass-border/70 bg-muted/30 p-3 text-xs"
                        >
                          <StudioCheckbox
                            checked={Boolean(d.selected)}
                            onCheckedChange={(checked) =>
                              setWaDeadlines((prev) =>
                                prev.map((row, idx) =>
                                  idx === i ? { ...row, selected: checked } : row,
                                ),
                              )
                            }
                            className="mt-0.5"
                          />
                          <div className="flex-1 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-foreground">
                                {d.title}
                              </span>
                              <Badge variant="outline" className="text-[10px]">
                                {d.deadlineType || "ASSIGNMENT"}
                              </Badge>
                            </div>
                            <p className="text-muted-foreground">
                              Due: {formatDateTime(d.dueAt)}
                            </p>
                            {d.description && (
                              <p className="text-muted-foreground">{d.description}</p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {waEvents.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                      <CalendarPlus className="h-4 w-4 text-emerald-400" />
                      Extracted Events ({waEvents.length})
                    </h4>
                    <div className="space-y-2">
                      {waEvents.map((ev, i) => (
                        <div
                          key={i}
                          className="flex items-start gap-2.5 rounded-xl border border-glass-border/70 bg-muted/30 p-3 text-xs"
                        >
                          <StudioCheckbox
                            checked={Boolean(ev.selected)}
                            onCheckedChange={(checked) =>
                              setWaEvents((prev) =>
                                prev.map((row, idx) =>
                                  idx === i ? { ...row, selected: checked } : row,
                                ),
                              )
                            }
                            className="mt-0.5"
                          />
                          <div className="flex-1 space-y-0.5">
                            <span className="font-semibold text-foreground">
                              {ev.title}
                            </span>
                            <p className="text-muted-foreground">
                              {formatDateTime(ev.startAt)}
                              {ev.location ? ` • ${ev.location}` : ""}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {waMaterials.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                      <FileText className="h-4 w-4 text-indigo-400" />
                      Mentioned PDFs / Notes ({waMaterials.length})
                    </h4>
                    <div className="space-y-1.5">
                      {waMaterials.map((m, i) => (
                        <div
                          key={i}
                          className="rounded-xl border border-glass-border/60 bg-muted/30 p-3 text-xs"
                        >
                          <span className="font-medium text-foreground">
                            {m.name}
                          </span>
                          {m.subject && (
                            <span className="text-accent"> ({m.subject})</span>
                          )}
                          {m.context && (
                            <p className="text-muted-foreground mt-0.5">
                              {m.context}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <DialogFooter className="pt-2">
                  <Button
                    type="button"
                    variant="glow"
                    onClick={importSelectedFromWhatsApp}
                    disabled={waImporting}
                  >
                    {waImporting
                      ? "Importing..."
                      : "Import Selected Deadlines & Events"}
                  </Button>
                </DialogFooter>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
