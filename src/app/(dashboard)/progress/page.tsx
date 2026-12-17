"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  CheckCircle2,
  Circle,
  Trash2,
  BookOpen,
  Layers,
  CalendarClock,
  Sparkles,
  ChevronDown,
  ChevronRight,
  Loader2,
  CheckCheck,
  ChevronsDownUp,
  ChevronsUpDown,
  Bot,
  ArrowUp,
  ArrowDown,
  GripVertical,
  Pencil,
  Check,
  X,
  Wand2,
  FileDown,
  Upload,
  BookOpenCheck,
} from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { AnimatedNumber, SpotlightCard } from "@/components/ui/spatial-primitives";
import { OnlineSuggestionBanner } from "@/components/online-suggestion-banner";
import { AiDebugPanel } from "@/components/ui/ai-debug-panel";
import { exportElementAsPdf, type PdfStudentMeta } from "@/lib/export-pdf";
import { TopicExtractionModal } from "@/components/topic-extraction-modal";
import { useBackgroundAi } from "@/components/background-extraction-provider";
import { readSseStream } from "@/lib/sse-client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DateInputDDMMYYYY } from "@/components/ui/date-input";
import { SegmentedControl, StudioCheckbox } from "@/components/ui/studio-controls";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { useElapsedSeconds } from "@/hooks/use-elapsed-timer";
import { cn, formatDate } from "@/lib/utils";
import { useAiStatus } from "@/hooks/use-ai-status";

interface TopicItem {
  id: string;
  name: string;
  order: number;
  isCompleted: boolean;
  startPage?: number | null;
  endPage?: number | null;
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
  semester: string | null;
  color: string;
  modules: ModuleItem[];
}

interface NoteSummary {
  id: string;
  subjectId: string | null;
  title: string;
  fileName: string;
}

const SUBJECT_COLORS = [
  "#7C3AED",
  "#6366F1",
  "#EC4899",
  "#10B981",
  "#F59E0B",
  "#06B6D4",
];

export default function ProgressPage() {
  const router = useRouter();
  const { aiEnabled } = useAiStatus();
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [semesterEndDate, setSemesterEndDate] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeSubjectId, setActiveSubjectId] = useState<string | null>(null);
  const [expandedModules, setExpandedModules] = useState<
    Record<string, boolean>
  >({});
  const [topicFilter, setTopicFilter] = useState<
    "ALL" | "REMAINING" | "COMPLETED"
  >("ALL");
  const [viewTab, setViewTab] = useState<"progress" | "syllabus">("progress");
  const [nowMs, setNowMs] = useState<number>(0);

  // Official Syllabus Importer Modal & Printable Ref
  const syllabusSheetRef = useRef<HTMLDivElement>(null);
  const syllabusFileRef = useRef<HTMLInputElement>(null);
  const [syllabusModalOpen, setSyllabusModalOpen] = useState(false);
  const [syllabusText, setSyllabusText] = useState("");
  const [syllabusFile, setSyllabusFile] = useState<File | null>(null);
  const [syllabusUseAi, setSyllabusUseAi] = useState(false);
  const [parsingSyllabus, setParsingSyllabus] = useState(false);
  const [parsedSyllabusMods, setParsedSyllabusMods] = useState<
    Array<{ name: string; topics: string[]; selected: boolean }>
  >([]);
  const [syllabusImportMode, setSyllabusImportMode] = useState<"append" | "replace">("append");
  const [savingSyllabus, setSavingSyllabus] = useState(false);

  // Inline topic & module rename + module drag reorder
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [editingTopicName, setEditingTopicName] = useState("");
  const [editingModuleId, setEditingModuleId] = useState<string | null>(null);
  const [editingModuleName, setEditingModuleName] = useState("");
  const [draggedModuleId, setDraggedModuleId] = useState<string | null>(null);
  const [dragOverModuleId, setDragOverModuleId] = useState<string | null>(null);

  // Subject Modal
  const [subjectModal, setSubjectModal] = useState(false);
  const [subName, setSubName] = useState("");
  const [subCode, setSubCode] = useState("");
  const [subColor, setSubColor] = useState(SUBJECT_COLORS[0]);

  // Module Modal
  const [moduleTargetSubjectId, setModuleTargetSubjectId] = useState<
    string | null
  >(null);
  const [moduleName, setModuleName] = useState("");

  // Topic Modal
  const [topicTargetModuleId, setTopicTargetModuleId] = useState<string | null>(
    null,
  );
  const [topicInput, setTopicInput] = useState("");

  // Extract from Notes Modal
  const [extractSubject, setExtractSubject] = useState<SubjectItem | null>(null);

  // Target Date Modal
  const [targetModalOpen, setTargetModalOpen] = useState(false);
  const [targetDateInput, setTargetDateInput] = useState("");

  // AI Study Plan Modal
  const [planOpen, setPlanOpen] = useState(false);
  const [planLoading, setPlanLoading] = useState(false);
  const planBodyRef = useRef<HTMLDivElement>(null);
  const [studentMeta, setStudentMeta] = useState<PdfStudentMeta | null>(null);
  const [planContent, setPlanContent] = useState("");
  const [planThinking, setPlanThinking] = useState("");
  const [planDebugMode, setPlanDebugMode] = useState(false);
  const [planModel, setPlanModel] = useState("");
  const planElapsed = useElapsedSeconds(planLoading);
  const { upsertExternalTask, startAiTask } = useBackgroundAi();

  const syncSelectionDefaults = useCallback(
    (list: SubjectItem[], requestedSubjectId?: string | null) => {
      setActiveSubjectId((prev) => {
        if (requestedSubjectId && list.some((s) => s.id === requestedSubjectId)) {
          return requestedSubjectId;
        }
        if (prev && list.some((s) => s.id === prev)) return prev;
        return list[0]?.id || null;
      });
      setExpandedModules((prev) => {
        const next = { ...prev };
        for (const s of list) {
          for (const m of s.modules) {
            if (next[m.id] === undefined) {
              next[m.id] = false;
            }
          }
        }
        return next;
      });
    },
    [],
  );

  const loadData = useCallback(async () => {
    try {
      const [sRes, pRes, nRes] = await Promise.all([
        fetch("/api/subjects"),
        fetch("/api/profile"),
        fetch("/api/notes"),
      ]);
      setNowMs(Date.now());
      if (sRes.ok) {
        const sJson = await sRes.json();
        const list: SubjectItem[] = sJson.subjects || [];
        setSubjects(list);
        syncSelectionDefaults(list);
      }
      if (pRes.ok) {
        const pJson = await pRes.json();
        const end = pJson.profile?.semesterEndDate || null;
        setSemesterEndDate(end);
        if (end) setTargetDateInput(end.slice(0, 10));
      }
      if (nRes.ok) {
        const nJson = await nRes.json();
        setNotes(nJson.notes || []);
      }
    } catch {
      toast.error("Failed to load progress data");
    } finally {
      setLoading(false);
    }
  }, [syncSelectionDefaults]);

  useEffect(() => {
    let active = true;
    const requestedSub =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("subject")
        : null;
    const requestedTab =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("tab")
        : null;
    if (requestedTab === "syllabus") {
      setTimeout(() => {
        if (active) setViewTab("syllabus");
      }, 0);
    }

    Promise.all([fetch("/api/subjects"), fetch("/api/profile"), fetch("/api/notes")])
      .then(async ([sRes, pRes, nRes]) => {
        if (!active) return;
        setNowMs(Date.now());
        if (sRes.ok) {
          const sJson = await sRes.json();
          const list: SubjectItem[] = sJson.subjects || [];
          if (active) {
            setSubjects(list);
            syncSelectionDefaults(list, requestedSub);
          }
        }
        if (pRes.ok) {
          const pJson = await pRes.json();
          const end = pJson.profile?.semesterEndDate || null;
          if (active) {
            setSemesterEndDate(end);
            if (end) setTargetDateInput(end.slice(0, 10));
            if (pJson.user) {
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
        }
        if (nRes.ok) {
          const nJson = await nRes.json();
          if (active) setNotes(nJson.notes || []);
        }
      })
      .catch(() => {
        if (active) toast.error("Failed to load progress data");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const onUpdated = () => {
      loadData();
    };
    window.addEventListener("syllabus-updated", onUpdated);
    return () => {
      active = false;
      window.removeEventListener("syllabus-updated", onUpdated);
    };
  }, [syncSelectionDefaults, loadData]);

  const summary = useMemo(() => {
    let total = 0;
    let completed = 0;
    for (const s of subjects) {
      for (const m of s.modules) {
        for (const t of m.topics) {
          total += 1;
          if (t.isCompleted) completed += 1;
        }
      }
    }
    const remaining = total - completed;
    const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;

    let daysLeft: number | null = null;
    let pacePerDay: number | null = null;
    if (semesterEndDate && nowMs > 0) {
      const diff = new Date(semesterEndDate).getTime() - nowMs;
      daysLeft = Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
      pacePerDay =
        remaining === 0
          ? 0
          : daysLeft > 0
            ? Number((remaining / daysLeft).toFixed(1))
            : remaining;
    }

    return { total, completed, remaining, percentage, daysLeft, pacePerDay };
  }, [subjects, semesterEndDate, nowMs]);

  const activeSubject = useMemo(
    () => subjects.find((s) => s.id === activeSubjectId) || subjects[0] || null,
    [subjects, activeSubjectId],
  );

  async function createSubject(e: React.FormEvent) {
    e.preventDefault();
    if (!subName.trim()) return;
    try {
      const res = await fetch("/api/subjects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: subName.trim(),
          code: subCode.trim() || null,
          color: subColor,
        }),
      });
      if (!res.ok) throw new Error();
      const created = await res.json().catch(() => null);
      toast.success("Subject added");
      setSubjectModal(false);
      setSubName("");
      setSubCode("");
      await loadData();
      if (created?.subject?.id) setActiveSubjectId(created.subject.id);
    } catch {
      toast.error("Failed to add subject");
    }
  }

  async function deleteSubject(id: string) {
    try {
      const res = await fetch(`/api/subjects/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      toast.success("Subject deleted");
      if (activeSubjectId === id) setActiveSubjectId(null);
      loadData();
    } catch {
      toast.error("Failed to delete subject");
    }
  }

  async function createModule(e: React.FormEvent) {
    e.preventDefault();
    if (!moduleTargetSubjectId || !moduleName.trim()) return;
    try {
      const res = await fetch("/api/modules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId: moduleTargetSubjectId,
          name: moduleName.trim(),
        }),
      });
      if (!res.ok) throw new Error();
      toast.success("Module added");
      setModuleTargetSubjectId(null);
      setModuleName("");
      loadData();
    } catch {
      toast.error("Failed to add module");
    }
  }

  async function deleteModule(id: string) {
    try {
      const res = await fetch(`/api/modules/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      toast.success("Module removed");
      loadData();
    } catch {
      toast.error("Failed to delete module");
    }
  }

  async function createTopics(e: React.FormEvent) {
    e.preventDefault();
    if (!topicTargetModuleId) return;
    const lines = topicInput
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    try {
      for (const name of lines) {
        const res = await fetch("/api/topics", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ moduleId: topicTargetModuleId, name }),
        });
        if (!res.ok) throw new Error();
      }
      toast.success(
        lines.length === 1 ? "Topic added" : `${lines.length} topics added`,
      );
      setTopicTargetModuleId(null);
      setTopicInput("");
      loadData();
    } catch {
      toast.error("Failed to add topics");
    }
  }

  async function toggleTopic(topic: TopicItem) {
    setSubjects((prev) =>
      prev.map((s) => ({
        ...s,
        modules: s.modules.map((m) => ({
          ...m,
          topics: m.topics.map((t) =>
            t.id === topic.id ? { ...t, isCompleted: !t.isCompleted } : t,
          ),
        })),
      })),
    );
    try {
      const res = await fetch(`/api/topics/${topic.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isCompleted: !topic.isCompleted }),
      });
      if (!res.ok) throw new Error();
    } catch {
      toast.error("Failed to update topic");
      loadData();
    }
  }

  async function saveTopicRename(topicId: string) {
    const clean = editingTopicName.trim();
    if (!clean) return;
    try {
      const res = await fetch(`/api/topics/${topicId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: clean }),
      });
      if (!res.ok) throw new Error();
      setSubjects((prev) =>
        prev.map((s) => ({
          ...s,
          modules: s.modules.map((m) => ({
            ...m,
            topics: m.topics.map((t) =>
              t.id === topicId ? { ...t, name: clean } : t,
            ),
          })),
        })),
      );
      setEditingTopicId(null);
      toast.success("Topic updated");
    } catch {
      toast.error("Failed to rename topic");
    }
  }

  async function saveModuleRename(moduleId: string) {
    const clean = editingModuleName.trim();
    if (!clean) {
      setEditingModuleId(null);
      return;
    }
    try {
      const res = await fetch(`/api/modules/${moduleId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: clean }),
      });
      if (!res.ok) throw new Error();
      setSubjects((prev) =>
        prev.map((s) => ({
          ...s,
          modules: s.modules.map((m) =>
            m.id === moduleId ? { ...m, name: clean } : m,
          ),
        })),
      );
      setEditingModuleId(null);
      toast.success("Module renamed");
    } catch {
      toast.error("Failed to rename module");
    }
  }

  async function moveTopic(
    mod: ModuleItem,
    topicIndex: number,
    direction: -1 | 1,
  ) {
    const targetIdx = topicIndex + direction;
    if (targetIdx < 0 || targetIdx >= mod.topics.length) return;

    const reordered = [...mod.topics];
    const [item] = reordered.splice(topicIndex, 1);
    reordered.splice(targetIdx, 0, item);
    const updatedTopics = reordered.map((t, idx) => ({ ...t, order: idx }));

    setSubjects((prev) =>
      prev.map((s) => ({
        ...s,
        modules: s.modules.map((m) =>
          m.id === mod.id ? { ...m, topics: updatedTopics } : m,
        ),
      })),
    );

    try {
      const res = await fetch("/api/topics/reorder", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          moduleId: mod.id,
          topicIds: updatedTopics.map((t) => t.id),
        }),
      });
      if (!res.ok) throw new Error();
    } catch {
      toast.error("Failed to reorder topic");
      loadData();
    }
  }

  async function persistModuleOrder(
    subjectId: string,
    reorderedModules: ModuleItem[],
  ) {
    const updatedModules = reorderedModules.map((m, idx) => ({
      ...m,
      order: idx,
    }));

    setSubjects((prev) =>
      prev.map((s) =>
        s.id === subjectId ? { ...s, modules: updatedModules } : s,
      ),
    );

    try {
      const res = await fetch("/api/modules/reorder", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId,
          moduleIds: updatedModules.map((m) => m.id),
        }),
      });
      if (!res.ok) throw new Error();
      toast.success("Module order updated");
    } catch {
      toast.error("Failed to reorder modules");
      loadData();
    }
  }

  async function moveModule(
    subject: SubjectItem,
    moduleIndex: number,
    direction: -1 | 1,
  ) {
    const targetIdx = moduleIndex + direction;
    if (targetIdx < 0 || targetIdx >= subject.modules.length) return;
    const reordered = [...subject.modules];
    const [item] = reordered.splice(moduleIndex, 1);
    reordered.splice(targetIdx, 0, item);
    await persistModuleOrder(subject.id, reordered);
  }

  async function handleModuleDrop(
    subject: SubjectItem,
    sourceId: string,
    targetId: string,
  ) {
    setDraggedModuleId(null);
    setDragOverModuleId(null);
    if (!sourceId || !targetId || sourceId === targetId) return;
    const fromIdx = subject.modules.findIndex((m) => m.id === sourceId);
    const toIdx = subject.modules.findIndex((m) => m.id === targetId);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;

    const reordered = [...subject.modules];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    await persistModuleOrder(subject.id, reordered);
  }

  async function toggleModuleComplete(mod: ModuleItem) {
    const allDone =
      mod.topics.length > 0 && mod.topics.every((t) => t.isCompleted);
    const nextState = !allDone;

    setSubjects((prev) =>
      prev.map((s) => ({
        ...s,
        modules: s.modules.map((m) =>
          m.id === mod.id
            ? {
                ...m,
                topics: m.topics.map((t) => ({
                  ...t,
                  isCompleted: nextState,
                })),
              }
            : m,
        ),
      })),
    );
    if (nextState) {
      setExpandedModules((p) => ({ ...p, [mod.id]: false }));
    }

    try {
      await Promise.all(
        mod.topics.map((t) =>
          fetch(`/api/topics/${t.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ isCompleted: nextState }),
          }),
        ),
      );
      toast.success(
        nextState ? `Completed "${mod.name}"!` : `Reset "${mod.name}"`,
      );
    } catch {
      toast.error("Failed to update module");
      loadData();
    }
  }

  async function deleteTopic(id: string) {
    try {
      const res = await fetch(`/api/topics/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      loadData();
    } catch {
      toast.error("Failed to delete topic");
    }
  }

  async function saveTargetDate(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          semesterEndDate: targetDateInput || null,
        }),
      });
      if (!res.ok) throw new Error();
      toast.success("Target exam date saved");
      setTargetModalOpen(false);
      loadData();
    } catch {
      toast.error("Failed to save target date");
    }
  }

  async function generateStudyPlan() {
    const ac = new AbortController();
    setPlanOpen(true);
    setPlanLoading(true);
    setPlanContent("");
    setPlanThinking("");

    const taskId = "study-plan-gen";
    upsertExternalTask(
      {
        id: taskId,
        feature: "study_plan",
        title: "7-Day AI Study Plan",
        subtitle: "Calculating optimal topic schedule...",
        status: "running",
        actionLabel: "Open Plan",
        onOpenResult: () => setPlanOpen(true),
      },
      () => ac.abort(),
    );

    try {
      const res = await fetch("/api/ai/study-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ac.signal,
        body: JSON.stringify({ stream: true }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || "Failed to generate plan");
      }
      await readSseStream<
        { debugMode?: boolean; model?: string },
        { plan?: string; model?: string }
      >(res, {
        onMeta: (meta) => {
          if (meta.debugMode !== undefined) setPlanDebugMode(meta.debugMode);
          if (meta.model) setPlanModel(meta.model);
        },
        onThinking: (txt) => setPlanThinking((p) => p + txt),
        onToken: (tok) => setPlanContent((p) => p + tok),
        onDone: (done) => {
          if (done.plan) setPlanContent(done.plan);
          upsertExternalTask({
            id: taskId,
            feature: "study_plan",
            title: "7-Day AI Study Plan",
            subtitle: "Study plan ready",
            status: "done",
            actionLabel: "Open Plan",
            onOpenResult: () => setPlanOpen(true),
          });
        },
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        upsertExternalTask({
          id: taskId,
          feature: "study_plan",
          title: "7-Day AI Study Plan",
          subtitle: "Stopped by user",
          status: "stopped",
        });
        toast.info("Study plan generation stopped");
      } else {
        const msg =
          err instanceof Error ? err.message : "Could not generate study plan";
        upsertExternalTask({
          id: taskId,
          feature: "study_plan",
          title: "7-Day AI Study Plan",
          subtitle: "Failed",
          status: "error",
          errorText: msg,
        });
        toast.error(msg);
        setPlanContent(`Error: ${msg}`);
      }
    } finally {
      setPlanLoading(false);
    }
  }

  const activeAnyModExpanded = useMemo(() => {
    if (!activeSubject) return false;
    return activeSubject.modules.some((m) => expandedModules[m.id] ?? false);
  }, [activeSubject, expandedModules]);

  function toggleAllModulesForActive() {
    if (!activeSubject) return;
    const nextState = !activeAnyModExpanded;
    setExpandedModules((prev) => {
      const next = { ...prev };
      for (const m of activeSubject.modules) next[m.id] = nextState;
      return next;
    });
  }

  function explainTopicWithAi(
    subjectId: string,
    moduleId: string,
    topicId: string,
  ) {
    const params = new URLSearchParams({
      study: "1",
      subjectId,
      moduleId,
      topicId,
    });
    router.push(`/chat?${params.toString()}`);
  }

  function openSyllabusImporter() {
    setSyllabusText("");
    setSyllabusFile(null);
    setParsedSyllabusMods([]);
    setSyllabusImportMode("append");
    setSyllabusUseAi(aiEnabled);
    setSyllabusModalOpen(true);
  }

  async function handleParseSyllabus() {
    if (!activeSubject) return;
    if (!syllabusFile && !syllabusText.trim()) {
      toast.error("Paste syllabus text or choose a syllabus file first");
      return;
    }

    const targetSubjectId = activeSubject.id;
    const targetSubjectName = activeSubject.name;
    const capturedFile = syllabusFile;
    const capturedText = syllabusText;
    const useAiFlag = syllabusUseAi;

    setParsingSyllabus(true);
    try {
      await startAiTask({
        feature: "syllabus_parse",
        title: `Syllabus Parse: ${targetSubjectName}`,
        subtitle: useAiFlag
          ? "AI structuring syllabus modules in background..."
          : "Extracting structured units...",
        actionLabel: "Review Modules",
        onOpenResult: (mods) => {
          setActiveSubjectId(targetSubjectId);
          setViewTab("syllabus");
          if (Array.isArray(mods) && mods.length > 0) {
            setParsedSyllabusMods(mods);
            setSyllabusModalOpen(true);
          }
        },
        run: async (signal) => {
          const fd = new FormData();
          if (capturedFile) fd.append("file", capturedFile);
          else fd.append("text", capturedText);
          fd.append("subjectName", targetSubjectName);
          fd.append("useAi", String(useAiFlag));

          const res = await fetch("/api/syllabus/parse", {
            method: "POST",
            body: fd,
            signal,
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.error || "Failed to parse syllabus");

          const mods = (json.modules || []).map(
            (m: { name: string; topics: string[] }) => ({
              name: m.name,
              topics: m.topics,
              selected: true,
            }),
          );
          if (mods.length === 0) {
            toast.info(
              "No structured modules found — try turning on AI parsing or adding Module headings.",
            );
          } else {
            setParsedSyllabusMods(mods);
            toast.success(
              `Parsed ${mods.length} module(s) (${json.method === "ai" ? "AI structured" : "instant parser"})`,
            );
          }
          return mods as Array<{ name: string; topics: string[]; selected: boolean }>;
        },
      });
    } finally {
      setParsingSyllabus(false);
    }
  }

  async function handleSaveParsedSyllabus() {
    if (!activeSubject) return;
    const chosen = parsedSyllabusMods.filter((m) => m.selected && m.name.trim());
    if (chosen.length === 0) {
      toast.error("Select at least one module to save");
      return;
    }
    setSavingSyllabus(true);
    try {
      const res = await fetch("/api/syllabus/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId: activeSubject.id,
          mode: syllabusImportMode,
          modules: chosen.map((m) => ({ name: m.name, topics: m.topics })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Save failed");
      toast.success(
        `Saved ${json.modulesCreated} module(s) and ${json.topicsCreated} topic(s) into ${activeSubject.name}`,
      );
      setSyllabusModalOpen(false);
      setParsedSyllabusMods([]);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save syllabus");
    } finally {
      setSavingSyllabus(false);
    }
  }

  const subjectNotesForModal = useMemo(
    () =>
      extractSubject
        ? notes.filter((n) => n.subjectId === extractSubject.id)
        : [],
    [notes, extractSubject],
  );

  const activeSubStats = useMemo(() => {
    if (!activeSubject) return { total: 0, done: 0, pct: 0 };
    let total = 0;
    let done = 0;
    for (const m of activeSubject.modules) {
      for (const t of m.topics) {
        total += 1;
        if (t.isCompleted) done += 1;
      }
    }
    return {
      total,
      done,
      pct: total > 0 ? Math.round((done / total) * 100) : 0,
    };
  }, [activeSubject]);

  return (
    <div className="space-y-5">
      <PageHeader
        icon={BookOpen}
        eyebrow="Syllabus Engine"
        accentColor="emerald"
        title={
          <>
            Syllabus &amp; <span className="gradient-text">Progress</span>
          </>
        }
        description="Manage official course syllabi, upload/paste syllabus outlines, extract lecture topics, and track study mastery."
        secondaryAction={
          <Button
            variant="outline"
            size="sm"
            className="h-9 border-white/10"
            onClick={() => setTargetModalOpen(true)}
          >
            <CalendarClock className="h-4 w-4 text-primary" />
            {semesterEndDate ? `Target: ${formatDate(semesterEndDate)}` : "Set Exam Date"}
          </Button>
        }
        primaryAction={
          aiEnabled ? (
            <Button
              variant="glow"
              size="sm"
              className="h-9"
              onClick={generateStudyPlan}
            >
              <Sparkles className="h-4 w-4" />
              7-Day Study Plan
            </Button>
          ) : (
            <Button
              variant="glow"
              size="sm"
              className="h-9"
              onClick={() => setSubjectModal(true)}
            >
              <Plus className="h-4 w-4" />
              Add Subject
            </Button>
          )
        }
        overflowItems={
          aiEnabled
            ? [
                {
                  label: "Add Subject",
                  icon: Plus,
                  onClick: () => setSubjectModal(true),
                },
              ]
            : []
        }
      />

      {/* Compact Semester Pacing Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <SpotlightCard tilt className="px-4 py-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Overall Mastery
              </p>
              <p className="font-display text-xl font-bold tabular-nums text-foreground mt-0.5">
                <AnimatedNumber value={summary.percentage} suffix="%" />
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-muted-foreground">
              {summary.completed}/{summary.total}
            </span>
          </div>
        </SpotlightCard>

        <SpotlightCard tilt className="px-4 py-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Topics Left
              </p>
              <p className="font-display text-xl font-bold tabular-nums text-foreground mt-0.5">
                <AnimatedNumber value={summary.remaining} />
              </p>
            </div>
            <Layers className="h-4 w-4 text-secondary" />
          </div>
        </SpotlightCard>

        <SpotlightCard tilt className="px-4 py-3">
          <button
            type="button"
            onClick={() => setTargetModalOpen(true)}
            className="w-full flex items-center justify-between text-left cursor-pointer"
          >
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Exam Countdown
              </p>
              <p className="font-display text-xl font-bold tabular-nums text-foreground mt-0.5">
                {summary.daysLeft !== null ? `${summary.daysLeft}d` : "Unset"}
              </p>
            </div>
            <CalendarClock className="h-4 w-4 text-warning" />
          </button>
        </SpotlightCard>

        <SpotlightCard tilt className="px-4 py-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Target Pace
              </p>
              <p className="font-display text-xl font-bold tabular-nums text-foreground mt-0.5">
                {summary.pacePerDay !== null ? `${summary.pacePerDay}/day` : "—"}
              </p>
            </div>
            <Sparkles className="h-4 w-4 text-success" />
          </div>
        </SpotlightCard>
      </div>

      {/* Master-Detail Split Workspace */}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 h-96 rounded-2xl shimmer" />
          <div className="lg:col-span-8 h-96 rounded-2xl shimmer" />
        </div>
      ) : subjects.length === 0 ? (
        <div className="studio-shell p-12 text-center space-y-3">
          <div className="h-12 w-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto">
            <BookOpen className="h-5 w-5 text-emerald-400" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-semibold">No subjects tracked yet</h3>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto">
              Add your subjects and either insert modules manually or extract them from uploaded PDF notes.
            </p>
          </div>
          <Button variant="glow" size="sm" onClick={() => setSubjectModal(true)}>
            <Plus className="h-3.5 w-3.5" /> Add First Subject
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Subject Selector Rail */}
          <aside className="lg:col-span-4 studio-shell overflow-hidden lg:sticky lg:top-6">
            <div className="px-4 py-3 border-b border-white/[0.06] bg-white/[0.02] flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Subjects ({subjects.length})
              </span>
              <button
                type="button"
                onClick={() => setSubjectModal(true)}
                className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </div>

            <div className="divide-y divide-white/[0.05] max-h-[calc(100vh-14rem)] overflow-y-auto">
              {subjects.map((sub) => {
                let sTotal = 0;
                let sDone = 0;
                for (const m of sub.modules) {
                  for (const t of m.topics) {
                    sTotal += 1;
                    if (t.isCompleted) sDone += 1;
                  }
                }
                const pct = sTotal > 0 ? Math.round((sDone / sTotal) * 100) : 0;
                const isSelected = activeSubject?.id === sub.id;

                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setActiveSubjectId(sub.id)}
                    className={cn(
                      "w-full px-4 py-3 text-left transition-colors cursor-pointer flex flex-col gap-2 border-l-2",
                      isSelected
                        ? "bg-primary/15 border-l-primary"
                        : "hover:bg-white/[0.03] border-l-transparent",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: sub.color }}
                        />
                        <span className="text-[13px] font-medium text-foreground truncate">
                          {sub.name}
                        </span>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-foreground shrink-0">
                        {pct}%
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <div className="h-1 flex-1 rounded-full bg-white/[0.07] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: sub.color || "#7C3AED",
                          }}
                        />
                      </div>
                      <span className="text-[10px] font-mono tabular-nums text-muted-foreground shrink-0">
                        {sDone}/{sTotal}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Right Active Subject Detail Canvas */}
          {activeSubject && (
            <section className="lg:col-span-8 space-y-4">
              {/* Active Subject Command Header */}
              <div className="studio-shell p-4 sm:p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className="w-1.5 h-10 rounded-full shrink-0 mt-0.5"
                      style={{ backgroundColor: activeSubject.color }}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-lg font-semibold text-foreground truncate">
                          {activeSubject.name}
                        </h2>
                        {activeSubject.code && (
                          <Badge variant="outline" className="text-[10px] font-mono">
                            {activeSubject.code}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground tabular-nums mt-0.5">
                        {activeSubject.modules.length} module(s) · {activeSubStats.done}/
                        {activeSubStats.total} topics completed ({activeSubStats.pct}%)
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs border-emerald-500/35 text-emerald-300 hover:text-emerald-200"
                      onClick={openSyllabusImporter}
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Import Syllabus
                    </Button>
                    {aiEnabled && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs border-primary/40 text-accent"
                        onClick={() => setExtractSubject(activeSubject)}
                      >
                        <Wand2 className="h-3.5 w-3.5 text-primary" />
                        Extract Notes
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs"
                      onClick={() => setModuleTargetSubjectId(activeSubject.id)}
                    >
                      <Plus className="h-3.5 w-3.5" /> Module
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 text-muted-foreground hover:text-rose-400"
                      onClick={() => deleteSubject(activeSubject.id)}
                      title="Delete subject"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-white/[0.06] flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <SegmentedControl
                      value={viewTab}
                      onChange={(v) => setViewTab(v as "progress" | "syllabus")}
                      options={[
                        { value: "progress", label: "Topic Checklist" },
                        { value: "syllabus", label: "Official Syllabus" },
                      ]}
                    />
                    {viewTab === "progress" && (
                      <SegmentedControl
                        value={topicFilter}
                        onChange={(v) =>
                          setTopicFilter(v as "ALL" | "REMAINING" | "COMPLETED")
                        }
                        options={[
                          { value: "ALL", label: "All" },
                          { value: "REMAINING", label: "Remaining" },
                          { value: "COMPLETED", label: "Done" },
                        ]}
                      />
                    )}
                  </div>

                  {viewTab === "progress" && activeSubject.modules.length > 0 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs text-muted-foreground hover:text-foreground self-start sm:self-auto"
                      onClick={toggleAllModulesForActive}
                    >
                      {activeAnyModExpanded ? (
                        <>
                          <ChevronsDownUp className="h-3.5 w-3.5" /> Collapse All
                        </>
                      ) : (
                        <>
                          <ChevronsUpDown className="h-3.5 w-3.5" /> Expand All
                        </>
                      )}
                    </Button>
                  )}

                  {viewTab === "syllabus" && activeSubject.modules.length > 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs border-white/10"
                      onClick={() => {
                        const ok = exportElementAsPdf({
                          title: `${activeSubject.name} — Course Syllabus`,
                          subtitle: activeSubject.code
                            ? `Course Code: ${activeSubject.code}`
                            : "Official Subject Syllabus",
                          subjectName: activeSubject.name,
                          contentElement: syllabusSheetRef.current,
                          student: studentMeta,
                          includeStudentHeader: true,
                        });
                        if (!ok) toast.error("Could not prepare syllabus PDF");
                      }}
                    >
                      <FileDown className="h-3.5 w-3.5 text-primary" />
                      Export Syllabus PDF
                    </Button>
                  )}
                </div>
              </div>

              {/* Modules List / Official Syllabus Sheet inside Active Subject */}
              {activeSubject.modules.length === 0 ? (
                <div className="studio-shell p-10 text-center space-y-3">
                  <p className="text-sm text-muted-foreground">
                    No modules or syllabus topics in {activeSubject.name} yet.
                  </p>
                  <div className="flex items-center justify-center gap-2 flex-wrap">
                    <Button
                      size="sm"
                      variant="glow"
                      onClick={openSyllabusImporter}
                    >
                      <Upload className="h-3.5 w-3.5" /> Paste / Upload Official Syllabus
                    </Button>
                    {aiEnabled && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setExtractSubject(activeSubject)}
                      >
                        <Wand2 className="h-3.5 w-3.5" /> Extract from PDF Notes
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setModuleTargetSubjectId(activeSubject.id)}
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Module Manually
                    </Button>
                  </div>
                </div>
              ) : viewTab === "syllabus" ? (
                /* Clean Printable Official Syllabus Sheet */
                <div ref={syllabusSheetRef} className="studio-shell overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-white/[0.06] bg-white/[0.02] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <BookOpenCheck className="h-4 w-4 text-emerald-400" />
                      <h3 className="text-sm font-semibold">
                        Structured Syllabus Sheet — {activeSubject.name}
                      </h3>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs text-primary"
                      onClick={openSyllabusImporter}
                    >
                      <Upload className="h-3 w-3" /> Update / Paste More
                    </Button>
                  </div>
                  <div className="divide-y divide-white/[0.06]">
                    {activeSubject.modules.map((mod, mIdx) => {
                      const isDragging = draggedModuleId === mod.id;
                      const isDragOver =
                        dragOverModuleId === mod.id && draggedModuleId !== mod.id;
                      return (
                      <div
                        key={mod.id}
                        draggable={editingModuleId !== mod.id}
                        onDragStart={(e) => {
                          setDraggedModuleId(mod.id);
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", mod.id);
                        }}
                        onDragOver={(e) => {
                          if (!draggedModuleId || draggedModuleId === mod.id) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "move";
                          if (dragOverModuleId !== mod.id) {
                            setDragOverModuleId(mod.id);
                          }
                        }}
                        onDragLeave={() => {
                          if (dragOverModuleId === mod.id) {
                            setDragOverModuleId(null);
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const sourceId =
                            draggedModuleId || e.dataTransfer.getData("text/plain");
                          handleModuleDrop(activeSubject, sourceId, mod.id);
                        }}
                        onDragEnd={() => {
                          setDraggedModuleId(null);
                          setDragOverModuleId(null);
                        }}
                        className={cn(
                          "p-5 space-y-2.5 transition-colors",
                          isDragging && "opacity-50 bg-primary/5",
                          isDragOver && "bg-primary/10 ring-1 ring-inset ring-primary/50",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          {editingModuleId === mod.id ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                saveModuleRename(mod.id);
                              }}
                              className="flex items-center gap-1.5 flex-1 max-w-lg"
                            >
                              <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-primary/15 text-primary border border-primary/30 shrink-0">
                                Unit {mIdx + 1}
                              </span>
                              <Input
                                value={editingModuleName}
                                onChange={(e) => setEditingModuleName(e.target.value)}
                                className="h-7 text-xs flex-1"
                                autoFocus
                              />
                              <Button
                                type="submit"
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-emerald-400"
                                title="Save module name"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-muted-foreground"
                                onClick={() => setEditingModuleId(null)}
                                title="Cancel"
                              >
                                <X className="h-3.5 w-3.5" />
                              </Button>
                            </form>
                          ) : (
                            <h4 className="text-sm font-semibold text-foreground flex items-center gap-2 min-w-0">
                              <span
                                className="text-muted-foreground/70 hover:text-foreground cursor-grab active:cursor-grabbing shrink-0"
                                title="Drag to reorder module"
                              >
                                <GripVertical className="h-4 w-4" />
                              </span>
                              <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-primary/15 text-primary border border-primary/30 shrink-0">
                                Unit {mIdx + 1}
                              </span>
                              <span className="truncate">{mod.name}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingModuleId(mod.id);
                                  setEditingModuleName(mod.name);
                                }}
                                className="text-muted-foreground hover:text-foreground cursor-pointer p-0.5 shrink-0"
                                title="Rename module"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                            </h4>
                          )}
                          <div className="flex items-center gap-1 shrink-0">
                            {activeSubject.modules.length > 1 && (
                              <div className="flex items-center">
                                <button
                                  type="button"
                                  disabled={mIdx === 0}
                                  onClick={() => moveModule(activeSubject, mIdx, -1)}
                                  className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-25 cursor-pointer"
                                  title="Move module up"
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={mIdx === activeSubject.modules.length - 1}
                                  onClick={() => moveModule(activeSubject, mIdx, 1)}
                                  className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-25 cursor-pointer"
                                  title="Move module down"
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-[11px] shrink-0"
                              onClick={() => setTopicTargetModuleId(mod.id)}
                            >
                              <Plus className="h-3 w-3" /> Add Topic
                            </Button>
                          </div>
                        </div>
                        {mod.topics.length === 0 ? (
                          <p className="text-xs text-muted-foreground">No syllabus topics entered yet.</p>
                        ) : (
                          <p className="text-xs text-foreground/85 leading-relaxed">
                            {mod.topics.map((t) => t.name).join(" • ")}
                          </p>
                        )}
                      </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {activeSubject.modules.map((mod, mIdx) => {
                    const modTotal = mod.topics.length;
                    const modDone = mod.topics.filter((t) => t.isCompleted).length;
                    const isModComplete = modTotal > 0 && modDone === modTotal;
                    const modExpanded = expandedModules[mod.id] ?? false;
                    const isDragging = draggedModuleId === mod.id;
                    const isDragOver =
                      dragOverModuleId === mod.id && draggedModuleId !== mod.id;

                    const visibleTopics = mod.topics
                      .map((topic, index) => ({ topic, index }))
                      .filter(({ topic }) => {
                        if (topicFilter === "REMAINING") return !topic.isCompleted;
                        if (topicFilter === "COMPLETED") return topic.isCompleted;
                        return true;
                      });

                    const firstUncompletedId = mod.topics.find(
                      (t) => !t.isCompleted,
                    )?.id;

                    return (
                      <div
                        key={mod.id}
                        onDragOver={(e) => {
                          if (!draggedModuleId || draggedModuleId === mod.id) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "move";
                          if (dragOverModuleId !== mod.id) {
                            setDragOverModuleId(mod.id);
                          }
                        }}
                        onDragLeave={() => {
                          if (dragOverModuleId === mod.id) {
                            setDragOverModuleId(null);
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const sourceId =
                            draggedModuleId || e.dataTransfer.getData("text/plain");
                          handleModuleDrop(activeSubject, sourceId, mod.id);
                        }}
                        className={cn(
                          "studio-shell overflow-hidden transition-all",
                          isDragging && "opacity-50 ring-1 ring-primary/40",
                          isDragOver && "ring-2 ring-primary/60 bg-primary/5",
                        )}
                      >
                        {/* Module Header (draggable handle for reordering modules) */}
                        <div
                          draggable={editingModuleId !== mod.id}
                          onDragStart={(e) => {
                            setDraggedModuleId(mod.id);
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData("text/plain", mod.id);
                          }}
                          onDragEnd={() => {
                            setDraggedModuleId(null);
                            setDragOverModuleId(null);
                          }}
                          className="px-4 py-3 bg-white/[0.02] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          {editingModuleId === mod.id ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                saveModuleRename(mod.id);
                              }}
                              className="flex items-center gap-1.5 flex-1 min-w-0"
                            >
                              <Input
                                value={editingModuleName}
                                onChange={(e) => setEditingModuleName(e.target.value)}
                                className="h-7 text-xs flex-1"
                                autoFocus
                              />
                              <Button
                                type="submit"
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-emerald-400"
                                title="Save module name"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-muted-foreground"
                                onClick={() => setEditingModuleId(null)}
                                title="Cancel"
                              >
                                <X className="h-3.5 w-3.5" />
                              </Button>
                            </form>
                          ) : (
                            <div className="flex items-center gap-1.5 min-w-0 flex-1">
                              <span
                                className="text-muted-foreground/70 hover:text-foreground cursor-grab active:cursor-grabbing shrink-0 p-0.5"
                                title="Drag to reorder module"
                              >
                                <GripVertical className="h-4 w-4" />
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedModules((p) => ({
                                    ...p,
                                    [mod.id]: !modExpanded,
                                  }))
                                }
                                className="flex items-center gap-2 text-left cursor-pointer min-w-0 flex-1"
                              >
                                {modExpanded ? (
                                  <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
                                ) : (
                                  <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                                )}
                                <span
                                  className={cn(
                                    "text-sm font-semibold truncate",
                                    isModComplete && "text-emerald-400",
                                  )}
                                >
                                  {mod.name}
                                </span>
                                <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-white/[0.06] text-muted-foreground shrink-0">
                                  {modDone}/{modTotal}
                                </span>
                              </button>
                            </div>
                          )}

                          <div className="flex items-center gap-1 shrink-0">
                            {activeSubject.modules.length > 1 && (
                              <div className="flex items-center">
                                <button
                                  type="button"
                                  disabled={mIdx === 0}
                                  onClick={() => moveModule(activeSubject, mIdx, -1)}
                                  className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-25 cursor-pointer"
                                  title="Move module up"
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={mIdx === activeSubject.modules.length - 1}
                                  onClick={() => moveModule(activeSubject, mIdx, 1)}
                                  className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-25 cursor-pointer"
                                  title="Move module down"
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                            {modTotal > 0 && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-xs"
                                onClick={() => toggleModuleComplete(mod)}
                              >
                                <CheckCheck
                                  className={cn(
                                    "h-3.5 w-3.5",
                                    isModComplete && "text-emerald-400",
                                  )}
                                />
                                {isModComplete ? "Reset" : "Complete All"}
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs"
                              onClick={() => setTopicTargetModuleId(mod.id)}
                            >
                              <Plus className="h-3 w-3" /> Topics
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 text-muted-foreground hover:text-foreground"
                              onClick={() => {
                                setEditingModuleId(mod.id);
                                setEditingModuleName(mod.name);
                              }}
                              title="Rename module"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 text-muted-foreground hover:text-rose-400"
                              onClick={() => deleteModule(mod.id)}
                              title="Delete module"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>

                        {/* Numbered Sequential Checklist Rows */}
                        {modExpanded && (
                          <div className="divide-y divide-white/[0.05] border-t border-white/[0.06]">
                            {visibleTopics.length === 0 ? (
                              <p className="text-xs text-muted-foreground py-4 px-5">
                                {mod.topics.length === 0
                                  ? "No topics added yet."
                                  : "No topics match current filter."}
                              </p>
                            ) : (
                              visibleTopics.map(({ topic, index }) => {
                                const isNextUp = topic.id === firstUncompletedId;
                                const isEditing = editingTopicId === topic.id;

                                return (
                                  <div
                                    key={topic.id}
                                    className={cn(
                                      "group px-4 py-2.5 flex items-start justify-between gap-2.5 transition-colors",
                                      topic.isCompleted
                                        ? "bg-emerald-500/[0.03]"
                                        : isNextUp
                                          ? "bg-primary/[0.07] border-l-2 border-l-primary"
                                          : "hover:bg-white/[0.025]",
                                    )}
                                  >
                                    {isEditing ? (
                                      <form
                                        onSubmit={(e) => {
                                          e.preventDefault();
                                          saveTopicRename(topic.id);
                                        }}
                                        className="flex items-center gap-2 flex-1"
                                      >
                                        <Input
                                          value={editingTopicName}
                                          onChange={(e) =>
                                            setEditingTopicName(e.target.value)
                                          }
                                          className="h-8 text-xs"
                                          autoFocus
                                        />
                                        <Button
                                          type="submit"
                                          size="icon"
                                          variant="ghost"
                                          className="h-7 w-7 text-emerald-400"
                                        >
                                          <Check className="h-3.5 w-3.5" />
                                        </Button>
                                        <Button
                                          type="button"
                                          size="icon"
                                          variant="ghost"
                                          className="h-7 w-7"
                                          onClick={() => setEditingTopicId(null)}
                                        >
                                          <X className="h-3.5 w-3.5" />
                                        </Button>
                                      </form>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => toggleTopic(topic)}
                                        className="flex items-start gap-2.5 text-left flex-1 cursor-pointer min-w-0"
                                      >
                                        {topic.isCompleted ? (
                                          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                                        ) : (
                                          <Circle
                                            className={cn(
                                              "h-4 w-4 shrink-0 mt-0.5",
                                              isNextUp
                                                ? "text-primary"
                                                : "text-muted-foreground",
                                            )}
                                          />
                                        )}
                                        <div className="min-w-0 flex-1">
                                          <span
                                            className={cn(
                                              "text-xs font-mono tabular-nums mr-2",
                                              isNextUp
                                                ? "text-primary font-semibold"
                                                : "text-muted-foreground",
                                            )}
                                          >
                                            {index + 1}.
                                          </span>
                                          <span
                                            className={cn(
                                              "text-[13px] leading-snug break-words",
                                              topic.isCompleted &&
                                                "line-through text-muted-foreground",
                                            )}
                                          >
                                            {topic.name}
                                          </span>
                                          {topic.startPage != null && (
                                            <span className="ml-2 text-[10px] font-mono tabular-nums text-muted-foreground/80">
                                              p.{topic.startPage}
                                              {topic.endPage &&
                                              topic.endPage !== topic.startPage
                                                ? `–${topic.endPage}`
                                                : ""}
                                            </span>
                                          )}
                                          {isNextUp && (
                                            <Badge
                                              variant="outline"
                                              className="ml-2 text-[9px] border-primary/40 text-primary align-middle"
                                            >
                                              Next Up
                                            </Badge>
                                          )}
                                        </div>
                                      </button>
                                    )}

                                    {!isEditing && (
                                      <div className="flex items-center gap-1 shrink-0">
                                        {aiEnabled && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              explainTopicWithAi(
                                                activeSubject.id,
                                                mod.id,
                                                topic.id,
                                              )
                                            }
                                            className={cn(
                                              "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer",
                                              isNextUp
                                                ? "bg-primary/20 text-primary hover:bg-primary/30"
                                                : "text-accent hover:text-primary hover:bg-primary/10",
                                            )}
                                            title="Open topic chat in AI Tutor"
                                          >
                                            <Bot className="h-3 w-3" />
                                            <span>Open Chat</span>
                                          </button>
                                        )}

                                        {topicFilter === "ALL" && (
                                          <div className="hidden sm:flex items-center opacity-0 group-hover:opacity-100 transition-opacity">
                                            <button
                                              type="button"
                                              disabled={index === 0}
                                              onClick={() => moveTopic(mod, index, -1)}
                                              className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-25 cursor-pointer"
                                              title="Move up"
                                            >
                                              <ArrowUp className="h-3 w-3" />
                                            </button>
                                            <button
                                              type="button"
                                              disabled={index === mod.topics.length - 1}
                                              onClick={() => moveTopic(mod, index, 1)}
                                              className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-25 cursor-pointer"
                                              title="Move down"
                                            >
                                              <ArrowDown className="h-3 w-3" />
                                            </button>
                                          </div>
                                        )}

                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingTopicId(topic.id);
                                            setEditingTopicName(topic.name);
                                          }}
                                          className="hidden sm:inline-flex opacity-0 group-hover:opacity-100 p-1 text-muted-foreground hover:text-foreground transition-opacity cursor-pointer"
                                          title="Rename"
                                        >
                                          <Pencil className="h-3 w-3" />
                                        </button>

                                        <button
                                          type="button"
                                          onClick={() => deleteTopic(topic.id)}
                                          className="sm:opacity-0 sm:group-hover:opacity-100 p-1 text-muted-foreground hover:text-rose-400 transition-opacity cursor-pointer"
                                          title="Remove topic"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                );
                              })
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      <OnlineSuggestionBanner contextLabel="share your topic completion velocity and focus streaks on the campus leaderboard" />

      {/* Official Syllabus Importer Modal (Upload PDF or Paste Text -> Parse -> Save) */}
      <Dialog open={syllabusModalOpen} onOpenChange={setSyllabusModalOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <BookOpenCheck className="h-5 w-5 text-emerald-400" />
              Import Official Syllabus — {activeSubject?.name}
            </DialogTitle>
            <DialogDescription>
              Upload your university syllabus PDF/DOCX/TXT or paste unit outlines to populate structured Modules &amp; Topics automatically.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-glass-border bg-input/60 p-3">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => syllabusFileRef.current?.click()}
                  disabled={parsingSyllabus}
                >
                  <Upload className="h-3.5 w-3.5 text-primary" />
                  {syllabusFile ? syllabusFile.name : "Upload Syllabus PDF / DOCX / TXT"}
                </Button>
                {syllabusFile && (
                  <button
                    type="button"
                    onClick={() => setSyllabusFile(null)}
                    className="text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
                <input
                  ref={syllabusFileRef}
                  type="file"
                  accept=".pdf,.docx,.txt,.md"
                  className="hidden"
                  onChange={(e) => setSyllabusFile(e.target.files?.[0] || null)}
                />
              </div>

              {aiEnabled && (
                <button
                  type="button"
                  onClick={() => setSyllabusUseAi((v) => !v)}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[11px] font-medium border inline-flex items-center gap-1.5 cursor-pointer transition-colors",
                    syllabusUseAi
                      ? "bg-primary/20 border-primary/50 text-primary"
                      : "border-white/10 text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Sparkles className="h-3 w-3" />
                  AI Smart Structuring {syllabusUseAi ? "On" : "Off"}
                </button>
              )}
            </div>

            {!syllabusFile && (
              <div className="space-y-1.5">
                <Label className="text-xs">Or Paste Syllabus Outline</Label>
                <Textarea
                  rows={6}
                  placeholder={
                    "Module 1: Electrochemistry & Energy Systems\nElectrode potential, Nernst equation, Lithium-ion batteries\n\nModule 2: Corrosion Science\nElectrochemical theory of corrosion, Galvanic series, Cathodic protection"
                  }
                  value={syllabusText}
                  onChange={(e) => setSyllabusText(e.target.value)}
                  disabled={parsingSyllabus}
                  className="text-xs min-h-[120px]"
                />
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-muted-foreground">
                {parsingSyllabus
                  ? "Running in background dock — you can close this modal and review once finished."
                  : "Runs in background so you can keep navigating while parsing."}
              </span>
              <Button
                type="button"
                variant="glow"
                size="sm"
                onClick={handleParseSyllabus}
                disabled={parsingSyllabus || (!syllabusFile && !syllabusText.trim())}
              >
                {parsingSyllabus ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Parsing in Background...
                  </>
                ) : (
                  <>
                    <Wand2 className="h-3.5 w-3.5" /> Parse &amp; Preview Modules
                  </>
                )}
              </Button>
            </div>

            {parsedSyllabusMods.length > 0 && (
              <div className="space-y-3 pt-3 border-t border-white/[0.08]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    Preview ({parsedSyllabusMods.filter((m) => m.selected).length}/{parsedSyllabusMods.length} modules selected)
                  </span>
                  <SegmentedControl
                    value={syllabusImportMode}
                    onChange={(v) => setSyllabusImportMode(v as "append" | "replace")}
                    options={[
                      { value: "append", label: "Append New" },
                      { value: "replace", label: "Replace Existing" },
                    ]}
                  />
                </div>

                <div className="space-y-2.5 max-h-[260px] overflow-y-auto pr-1">
                  {parsedSyllabusMods.map((mod, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-white/[0.08] bg-black/25 p-3 space-y-2"
                    >
                      <div className="flex items-center gap-2.5">
                        <StudioCheckbox
                          checked={mod.selected}
                          onCheckedChange={(checked) =>
                            setParsedSyllabusMods((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, selected: checked } : row,
                              ),
                            )
                          }
                        />
                        <Input
                          value={mod.name}
                          onChange={(e) =>
                            setParsedSyllabusMods((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, name: e.target.value } : row,
                              ),
                            )
                          }
                          className="h-8 text-xs font-semibold"
                        />
                      </div>
                      <p className="text-[11px] text-muted-foreground pl-7 leading-relaxed">
                        {mod.topics.length} topics: {mod.topics.join(" · ")}
                      </p>
                    </div>
                  ))}
                </div>

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setSyllabusModalOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="glow"
                    onClick={handleSaveParsedSyllabus}
                    disabled={savingSyllabus}
                  >
                    {savingSyllabus ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving...
                      </>
                    ) : (
                      "Save Syllabus Into Subject"
                    )}
                  </Button>
                </DialogFooter>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Extract Chronological Topics from Subject Notes Modal */}
      {extractSubject && (
        <TopicExtractionModal
          open={Boolean(extractSubject)}
          onOpenChange={(o) => !o && setExtractSubject(null)}
          subjectId={extractSubject.id}
          subjectName={extractSubject.name}
          notes={subjectNotesForModal}
          modules={extractSubject.modules}
        />
      )}

      {/* Add Subject Modal */}
      <Dialog open={subjectModal} onOpenChange={setSubjectModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Subject</DialogTitle>
          </DialogHeader>
          <form onSubmit={createSubject} className="space-y-4">
            <div className="space-y-2">
              <Label>Subject Name</Label>
              <Input
                placeholder="e.g., Linear Algebra and Data Foundations"
                value={subName}
                onChange={(e) => setSubName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label>Course Code (Optional)</Label>
              <Input
                placeholder="e.g., MA101"
                value={subCode}
                onChange={(e) => setSubCode(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Accent Color</Label>
              <div className="flex items-center gap-2">
                {SUBJECT_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setSubColor(color)}
                    className={cn(
                      "h-7 w-7 rounded-full cursor-pointer transition-transform",
                      subColor === color && "ring-2 ring-white ring-offset-2 ring-offset-background scale-110",
                    )}
                    style={{ backgroundColor: color }}
                  />
                ))}
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setSubjectModal(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="glow">
                Add Subject
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Module Modal */}
      <Dialog
        open={Boolean(moduleTargetSubjectId)}
        onOpenChange={(open) => !open && setModuleTargetSubjectId(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Module / Unit</DialogTitle>
          </DialogHeader>
          <form onSubmit={createModule} className="space-y-4">
            <div className="space-y-2">
              <Label>Module Name</Label>
              <Input
                placeholder="e.g., Module 3: Sensor Technologies"
                value={moduleName}
                onChange={(e) => setModuleName(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setModuleTargetSubjectId(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="glow">
                Add Module
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Topics Modal */}
      <Dialog
        open={Boolean(topicTargetModuleId)}
        onOpenChange={(open) => !open && setTopicTargetModuleId(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Topics</DialogTitle>
            <DialogDescription>
              Enter one topic per line to build your sequential checklist.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={createTopics} className="space-y-4">
            <Textarea
              rows={6}
              placeholder={"Conductometric Sensors\nPotentiometric Sensors\nOptical Fiber Biosensors"}
              value={topicInput}
              onChange={(e) => setTopicInput(e.target.value)}
              required
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setTopicTargetModuleId(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="glow">
                Add Topics
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Target Exam Date Modal */}
      <Dialog open={targetModalOpen} onOpenChange={setTargetModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Set Exam / Semester Target Date</DialogTitle>
            <DialogDescription>
              Used to compute countdown days left and daily pacing targets.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveTargetDate} className="space-y-4">
            <div className="space-y-2">
              <Label>Target Date (DD-MM-YYYY)</Label>
              <DateInputDDMMYYYY
                value={targetDateInput}
                onChange={setTargetDateInput}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setTargetModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="glow">
                Save Date
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 7-Day AI Study Plan Modal */}
      <Dialog open={planOpen} onOpenChange={setPlanOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-start justify-between gap-3">
              <div>
                <DialogTitle className="flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-primary" />
                  7-Day AI Study Plan
                </DialogTitle>
                <DialogDescription>
                  Tailored pacing schedule across your remaining syllabus topics and deadlines.
                </DialogDescription>
              </div>
              {planContent && !planLoading && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs shrink-0"
                  onClick={() => {
                    const ok = exportElementAsPdf({
                      title: "7-Day AI Study Plan",
                      subtitle: "Personalized Exam & Syllabus Pacing Schedule",
                      contentElement: planBodyRef.current,
                      student: studentMeta,
                      includeStudentHeader: true,
                    });
                    if (!ok) toast.error("Could not prepare PDF print view");
                  }}
                >
                  <FileDown className="h-3.5 w-3.5 text-primary" />
                  Export PDF
                </Button>
              )}
            </div>
          </DialogHeader>
          <div className="rounded-xl border border-glass-border bg-muted/40 p-4 min-h-[220px] max-h-[480px] overflow-y-auto space-y-3">
            <AiDebugPanel
              active={planDebugMode}
              loading={planLoading && !planContent}
              elapsedSeconds={planElapsed}
              thinkingText={planThinking}
              model={planModel}
            />
            {planLoading && !planContent ? (
              <div className="flex flex-col items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
                <span>
                  Balancing topics across remaining days... ({planElapsed}s)
                </span>
                <span className="text-xs opacity-70">
                  Local models may take 30–120s on 8GB VRAM
                </span>
              </div>
            ) : (
              <div ref={planBodyRef}>
                <MarkdownRenderer content={planContent} />
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
