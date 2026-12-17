"use client";

import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import {
  Upload,
  FileText,
  FileSpreadsheet,
  Image as ImageIcon,
  File,
  Search,
  Download,
  Trash2,
  ExternalLink,
  Plus,
  FolderPlus,
  Loader2,
  Edit2,
  Sparkles,
  LayoutGrid,
  List,
  Wand2,
  GripVertical,
  X,
  Folder,
  Inbox,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { StudioSwitch } from "@/components/ui/studio-controls";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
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
import { cn, formatDate, formatFileSize } from "@/lib/utils";
import { useElapsedSeconds } from "@/hooks/use-elapsed-timer";
import { PageHeader } from "@/components/ui/page-header";
import { SpotlightCard } from "@/components/ui/spatial-primitives";
import { TopicExtractionModal } from "@/components/topic-extraction-modal";
import {
  useBackgroundAi,
  useBackgroundExtraction,
} from "@/components/background-extraction-provider";
import { useAiStatus } from "@/hooks/use-ai-status";

interface Subject {
  id: string;
  name: string;
  code: string | null;
  color: string;
  modules?: Array<{ id: string; name: string }>;
}

interface NoteItem {
  id: string;
  title: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  uploadedAt: string;
  subjectId: string | null;
  subject: Subject | null;
}

interface QueuedFile {
  file: File;
  title: string;
  subjectId: string;
}

function getFileIcon(fileType: string, fileName: string) {
  const lower = `${fileType} ${fileName}`.toLowerCase();
  if (lower.includes("image") || /\.(png|jpg|jpeg|webp|gif)$/.test(lower)) {
    return ImageIcon;
  }
  if (lower.includes("presentation") || /\.(ppt|pptx)$/.test(lower)) {
    return FileSpreadsheet;
  }
  if (
    lower.includes("pdf") ||
    lower.includes("text") ||
    /\.(pdf|doc|docx|txt|md)$/.test(lower)
  ) {
    return FileText;
  }
  return File;
}

function sortAlphabetically(list: NoteItem[]): NoteItem[] {
  return [...list].sort((a, b) =>
    a.title.localeCompare(b.title, undefined, {
      numeric: true,
      sensitivity: "base",
    }),
  );
}

const SUBJECT_COLORS = [
  "#22D3EE",
  "#818CF8",
  "#34D399",
  "#F59E0B",
  "#FB7185",
  "#38BDF8",
  "#A78BFA",
  "#2DD4BF",
  "#F97316",
];

export default function NotesPage() {
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [loading, setLoading] = useState(true);

  const [viewMode, setViewMode] = useState<"GRID" | "LIST">("GRID");
  const [selectedSubject, setSelectedSubject] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [draggingFile, setDraggingFile] = useState(false);
  const [draggedNoteId, setDraggedNoteId] = useState<string | null>(null);
  const [dropTargetCol, setDropTargetCol] = useState<string | null>(null);

  // Bulk Upload modal
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const [uploadQueue, setUploadQueue] = useState<QueuedFile[]>([]);
  const [bulkSubjectId, setBulkSubjectId] = useState("NONE");
  const [autoExtractOnUpload, setAutoExtractOnUpload] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ done: 0, total: 0, stage: "" });

  // Edit note modal
  const [editingNote, setEditingNote] = useState<NoteItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editSubjectId, setEditSubjectId] = useState("NONE");

  // Bulk/Single New Subject modal
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [bulkSubjectsInput, setBulkSubjectsInput] = useState("");
  const [creatingSubjects, setCreatingSubjects] = useState(false);

  // Multi-PDF Topic Extraction modal
  const [extractModalTarget, setExtractModalTarget] = useState<{
    subject: Subject;
    items: NoteItem[];
    initialNoteId?: string;
  } | null>(null);

  // AI loading flags
  const { aiEnabled } = useAiStatus();
  const { startBatchExtraction, startExtraction, isRunning: isExtractingAny } =
    useBackgroundExtraction();
  const { startAiTask } = useBackgroundAi();
  const [categorizing, setCategorizing] = useState(false);
  const aiElapsed = useElapsedSeconds(categorizing);

  const loadData = useCallback(async () => {
    try {
      const [nRes, sRes] = await Promise.all([
        fetch("/api/notes"),
        fetch("/api/subjects"),
      ]);
      if (nRes.ok) {
        const nJson = await nRes.json();
        setNotes(sortAlphabetically(nJson.notes || []));
      }
      if (sRes.ok) {
        const sJson = await sRes.json();
        const subs: Subject[] = sJson.subjects || [];
        subs.sort((a, b) =>
          a.name.localeCompare(b.name, undefined, {
            numeric: true,
            sensitivity: "base",
          }),
        );
        setSubjects(subs);
      }
    } catch {
      toast.error("Failed to load notes");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/notes"), fetch("/api/subjects")])
      .then(async ([nRes, sRes]) => {
        if (!active) return;
        if (nRes.ok) {
          const nJson = await nRes.json();
          if (active) setNotes(sortAlphabetically(nJson.notes || []));
        }
        if (sRes.ok) {
          const sJson = await sRes.json();
          const subs: Subject[] = sJson.subjects || [];
          subs.sort((a, b) =>
            a.name.localeCompare(b.name, undefined, {
              numeric: true,
              sensitivity: "base",
            }),
          );
          if (active) setSubjects(subs);
        }
      })
      .catch(() => {
        if (active) toast.error("Failed to load notes");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function openUploadWithSubject(subjectId: string) {
    setBulkSubjectId(subjectId);
    fileInputRef.current?.click();
  }

  function handleFilesSelected(
    fileList: FileList | File[] | null | undefined,
    presetSubjectId?: string,
  ) {
    if (!fileList || fileList.length === 0) return;
    const defaultSub =
      presetSubjectId ??
      (bulkSubjectId !== "NONE"
        ? bulkSubjectId
        : selectedSubject !== "ALL" && selectedSubject !== "UNASSIGNED"
          ? selectedSubject
          : "NONE");

    const items: QueuedFile[] = Array.from(fileList).map((file) => ({
      file,
      title: file.name.replace(/\.[^/.]+$/, ""),
      subjectId: defaultSub,
    }));

    setBulkSubjectId(defaultSub);
    setUploadQueue(items);
    setUploadDialogOpen(true);
  }

  function applySubjectToAll(subId: string) {
    setBulkSubjectId(subId);
    setUploadQueue((prev) => prev.map((q) => ({ ...q, subjectId: subId })));
  }

  async function handleBulkUpload(e: React.FormEvent) {
    e.preventDefault();
    if (uploadQueue.length === 0) return;

    setUploading(true);
    setUploadProgress({
      done: 0,
      total: uploadQueue.length,
      stage: "Uploading & indexing...",
    });
    let succeeded = 0;
    const uploadedForExtraction: Array<{ id: string; subjectId: string; title: string }> = [];

    try {
      for (let i = 0; i < uploadQueue.length; i++) {
        const item = uploadQueue[i];
        const formData = new FormData();
        formData.append("file", item.file);
        formData.append("title", item.title.trim() || item.file.name);
        if (item.subjectId !== "NONE") {
          formData.append("subjectId", item.subjectId);
        }

        const res = await fetch("/api/notes", {
          method: "POST",
          body: formData,
        });

        if (res.ok) {
          succeeded++;
          const json = await res.json().catch(() => ({}));
          if (
            autoExtractOnUpload &&
            json.note?.id &&
            item.subjectId !== "NONE"
          ) {
            uploadedForExtraction.push({
              id: json.note.id,
              subjectId: item.subjectId,
              title: item.title.trim() || item.file.name,
            });
          }
        } else {
          const err = await res.json().catch(() => ({}));
          toast.error(`${item.file.name}: ${err.error || "Upload failed"}`);
        }
        setUploadProgress({
          done: i + 1,
          total: uploadQueue.length,
          stage: "Uploading & indexing...",
        });
      }

      if (uploadedForExtraction.length > 0) {
        const subjectMap = new Map(subjects.map((s) => [s.id, s.name]));
        const groupedBySub = new Map<
          string,
          Array<{ id: string; subjectId: string; title: string }>
        >();
        for (const target of uploadedForExtraction) {
          const arr = groupedBySub.get(target.subjectId) || [];
          arr.push(target);
          groupedBySub.set(target.subjectId, arr);
        }
        const queueReqs = Array.from(groupedBySub.entries()).map(
          ([subId, items]) => ({
            noteId: items[0].id,
            noteIds: items.map((x) => x.id),
            noteTitle:
              items.length === 1
                ? items[0].title
                : `${items.length} files (${items[0].title})`,
            subjectId: subId,
            subjectName: subjectMap.get(subId) || "Subject",
            consolidate: true,
            replaceExisting: false,
          }),
        );
        toast.success(
          `Uploaded ${succeeded} file(s)! Topic extraction queued in background.`,
        );
        setUploadDialogOpen(false);
        setUploadQueue([]);
        setBulkSubjectId("NONE");
        loadData();
        startBatchExtraction(queueReqs);
        return;
      } else if (succeeded > 0) {
        toast.success(
          `Uploaded & indexed ${succeeded}/${uploadQueue.length} file(s)!`,
        );
      }

      setUploadDialogOpen(false);
      setUploadQueue([]);
      setBulkSubjectId("NONE");
      loadData();
    } finally {
      setUploading(false);
    }
  }

  async function handleCreateSubjects(e: React.FormEvent) {
    e.preventDefault();
    const lines = bulkSubjectsInput
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    setCreatingSubjects(true);
    try {
      const existingNames = new Set(subjects.map((s) => s.name.toLowerCase()));
      let created = 0;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (existingNames.has(line.toLowerCase())) continue;
        const color =
          SUBJECT_COLORS[(subjects.length + i) % SUBJECT_COLORS.length];
        const res = await fetch("/api/subjects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: line, color }),
        });
        if (res.ok) created++;
      }
      toast.success(`Added ${created} subject vault(s)`);
      setSubjectModalOpen(false);
      setBulkSubjectsInput("");
      loadData();
    } catch {
      toast.error("Failed to create subjects");
    } finally {
      setCreatingSubjects(false);
    }
  }

  async function moveNoteToSubject(
    noteId: string,
    targetSubjectId: string | null,
  ) {
    try {
      const res = await fetch(`/api/notes/${noteId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subjectId: targetSubjectId }),
      });
      if (!res.ok) throw new Error();
      toast.success("Moved note");
      loadData();
    } catch {
      toast.error("Failed to move note");
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingNote || !editTitle.trim()) return;
    try {
      const res = await fetch(`/api/notes/${editingNote.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: editTitle.trim(),
          subjectId: editSubjectId === "NONE" ? null : editSubjectId,
        }),
      });
      if (!res.ok) throw new Error();
      toast.success("Note updated");
      setEditingNote(null);
      loadData();
    } catch {
      toast.error("Failed to update note");
    }
  }

  async function handleDelete(id: string) {
    try {
      const res = await fetch(`/api/notes/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      toast.success("Note deleted");
      loadData();
    } catch {
      toast.error("Failed to delete note");
    }
  }

  async function handleAiCategorize() {
    setCategorizing(true);
    try {
      await startAiTask({
        id: "notes-categorize",
        feature: "notes_categorize",
        title: "AI Notes Categorizer",
        subtitle: "Matching uncategorized notes to subjects...",
        actionLabel: "Open Notes",
        actionHref: "/notes",
        run: async (signal) => {
          const res = await fetch("/api/ai/notes/categorize", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal,
            body: JSON.stringify({}),
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.error || "Categorization failed");
          return json as { updatedCount: number };
        },
        onComplete: (json) => {
          toast.success(
            json.updatedCount > 0
              ? `AI categorized ${json.updatedCount} note(s) into subjects!`
              : "No uncategorized notes matched your subjects",
          );
          loadData();
        },
      });
    } finally {
      setCategorizing(false);
    }
  }

  function handleExtractTopics(note: NoteItem) {
    if (!note.subjectId) {
      toast.info(
        "Assign this note to a Subject vault first, then extract topics.",
      );
      return;
    }
    startExtraction({
      noteId: note.id,
      noteTitle: note.title,
      subjectId: note.subjectId,
      subjectName: note.subject?.name || "Subject",
      replaceExisting: false,
    });
  }

  const unassignedCount = useMemo(
    () => notes.filter((n) => !n.subjectId).length,
    [notes],
  );

  const subjectCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of notes) {
      if (n.subjectId) map.set(n.subjectId, (map.get(n.subjectId) || 0) + 1);
    }
    return map;
  }, [notes]);

  const activeSubjectObj = useMemo(
    () => subjects.find((s) => s.id === selectedSubject) || null,
    [subjects, selectedSubject],
  );

  const visibleNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notes.filter((n) => {
      if (selectedSubject === "UNASSIGNED" && n.subjectId !== null) return false;
      if (
        selectedSubject !== "ALL" &&
        selectedSubject !== "UNASSIGNED" &&
        n.subjectId !== selectedSubject
      ) {
        return false;
      }
      if (q) {
        const hitTitle = n.title.toLowerCase().includes(q);
        const hitFile = n.fileName.toLowerCase().includes(q);
        const hitSub = n.subject?.name.toLowerCase().includes(q);
        if (!hitTitle && !hitFile && !hitSub) return false;
      }
      return true;
    });
  }, [notes, selectedSubject, searchQuery]);

  return (
    <div className="space-y-5">
      <PageHeader
        icon={FileText}
        eyebrow="Study Library"
        accentColor="violet"
        title={
          <>
            Notes <span className="gradient-text">Vault</span>
          </>
        }
        description="Dual-pane file repository — drag notes onto any Subject folder on the left or run multi-PDF topic extraction."
        secondaryAction={
          aiEnabled ? (
            <Button
              variant="outline"
              size="sm"
              className="h-9 border-white/10"
              onClick={handleAiCategorize}
              disabled={categorizing}
            >
              {categorizing ? (
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
              ) : (
                <Wand2 className="h-4 w-4 text-primary" />
              )}
              {categorizing ? `Sorting (${aiElapsed}s)` : "AI Auto-Sort"}
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="h-9 border-white/10"
              onClick={() => setSubjectModalOpen(true)}
            >
              <FolderPlus className="h-4 w-4" />
              Add Subjects
            </Button>
          )
        }
        primaryAction={
          <Button
            variant="glow"
            size="sm"
            className="h-9"
            onClick={() => {
              openUploadWithSubject(
                selectedSubject !== "ALL" && selectedSubject !== "UNASSIGNED"
                  ? selectedSubject
                  : "NONE",
              );
            }}
          >
            <Upload className="h-4 w-4" />
            Upload Notes
          </Button>
        }
        overflowItems={
          aiEnabled
            ? [
                {
                  label: "Add Subjects",
                  icon: FolderPlus,
                  onClick: () => setSubjectModalOpen(true),
                },
              ]
            : []
        }
      />

      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          handleFilesSelected(e.target.files);
          e.target.value = "";
        }}
      />

      {/* Unified Command Bar + Global Drop Strip */}
      <div className="studio-shell px-3.5 py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 flex-1 min-w-0">
          <div className="relative flex-1 max-w-xs">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Search titles or filenames..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-8 pl-8 text-xs bg-input/70 border-glass-border"
            />
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDraggingFile(true);
            }}
            onDragLeave={() => setDraggingFile(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDraggingFile(false);
              handleFilesSelected(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={cn(
              "hidden lg:flex items-center gap-2 rounded-lg border border-dashed px-3 h-8 text-xs cursor-pointer transition-colors",
              draggingFile
                ? "border-primary bg-primary/15 text-primary"
                : "border-white/15 text-muted-foreground hover:border-primary/40 hover:text-foreground",
            )}
          >
            <Upload className="h-3.5 w-3.5 text-primary shrink-0" />
            <span className="truncate">Drop PDFs / PPTX / DOCX here to upload</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex rounded-xl bg-muted/80 border border-glass-border p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("LIST")}
              className={cn(
                "px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors",
                viewMode === "LIST"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <List className="h-3.5 w-3.5" /> Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode("GRID")}
              className={cn(
                "px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors",
                viewMode === "GRID"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <LayoutGrid className="h-3.5 w-3.5" /> Cards
            </button>
          </div>
        </div>
      </div>

      {/* Dual-Pane Finder Architecture */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Vault Sidebar (Drop Targets!) */}
        <aside className="lg:col-span-3 studio-shell overflow-hidden lg:sticky lg:top-6">
          <div className="px-3.5 py-2.5 border-b border-white/[0.06] bg-white/[0.02] flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Subject Vaults
            </span>
            <button
              type="button"
              onClick={() => setSubjectModalOpen(true)}
              className="text-[11px] font-medium text-primary hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="h-3 w-3" /> New
            </button>
          </div>

          <div className="p-2 space-y-0.5 max-h-[calc(100vh-14rem)] overflow-y-auto">
            <button
              type="button"
              onClick={() => setSelectedSubject("ALL")}
              className={cn(
                "w-full px-2.5 py-2 rounded-lg text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors",
                selectedSubject === "ALL"
                  ? "bg-primary/20 text-foreground font-medium border border-primary/40"
                  : "text-muted-foreground hover:text-foreground hover:bg-white/[0.04] border border-transparent",
              )}
            >
              <span className="inline-flex items-center gap-2 min-w-0 truncate">
                <Folder className="h-3.5 w-3.5 text-primary shrink-0" />
                <span className="truncate">All Files</span>
              </span>
              <span className="text-[10px] font-mono tabular-nums text-muted-foreground">
                {notes.length}
              </span>
            </button>

            <div
              onDragOver={(e) => {
                if (!draggedNoteId && !e.dataTransfer.types.includes("Files")) return;
                e.preventDefault();
                setDropTargetCol("NONE");
              }}
              onDragLeave={() => setDropTargetCol(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDropTargetCol(null);
                if (e.dataTransfer.files?.length) {
                  handleFilesSelected(e.dataTransfer.files, "NONE");
                } else if (draggedNoteId) {
                  moveNoteToSubject(draggedNoteId, null);
                  setDraggedNoteId(null);
                }
              }}
              onClick={() => setSelectedSubject("UNASSIGNED")}
              className={cn(
                "w-full px-2.5 py-2 rounded-lg text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors border",
                dropTargetCol === "NONE"
                  ? "border-primary bg-primary/15 text-foreground"
                  : selectedSubject === "UNASSIGNED"
                    ? "bg-primary/20 text-foreground font-medium border-primary/40"
                    : "text-muted-foreground hover:text-foreground hover:bg-white/[0.04] border-transparent",
              )}
            >
              <span className="inline-flex items-center gap-2 min-w-0 truncate">
                <Inbox className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                <span className="truncate">Inbox / Unsorted</span>
              </span>
              <span className="text-[10px] font-mono tabular-nums text-muted-foreground">
                {unassignedCount}
              </span>
            </div>

            {subjects.length > 0 && (
              <div className="my-1.5 border-t border-white/[0.06]" />
            )}

            {subjects.map((sub) => {
              const count = subjectCounts.get(sub.id) || 0;
              const active = selectedSubject === sub.id;
              const isDropTarget = dropTargetCol === sub.id;

              return (
                <div
                  key={sub.id}
                  onDragOver={(e) => {
                    if (!draggedNoteId && !e.dataTransfer.types.includes("Files")) return;
                    e.preventDefault();
                    setDropTargetCol(sub.id);
                  }}
                  onDragLeave={() => setDropTargetCol(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDropTargetCol(null);
                    if (e.dataTransfer.files?.length) {
                      handleFilesSelected(e.dataTransfer.files, sub.id);
                    } else if (draggedNoteId) {
                      moveNoteToSubject(draggedNoteId, sub.id);
                      setDraggedNoteId(null);
                    }
                  }}
                  onClick={() => setSelectedSubject(sub.id)}
                  className={cn(
                    "group w-full px-2.5 py-2 rounded-lg text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors border",
                    isDropTarget
                      ? "border-primary bg-primary/15 text-foreground"
                      : active
                        ? "bg-primary/20 text-foreground font-medium border-primary/40"
                        : "text-muted-foreground hover:text-foreground hover:bg-white/[0.04] border-transparent",
                  )}
                >
                  <span className="inline-flex items-center gap-2 min-w-0 flex-1">
                    <span
                      className="h-2.5 w-1 rounded-full shrink-0"
                      style={{ backgroundColor: sub.color }}
                    />
                    <span className="truncate">{sub.name}</span>
                  </span>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openUploadWithSubject(sub.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-white/10 text-muted-foreground hover:text-foreground cursor-pointer"
                      title={`Upload into ${sub.name}`}
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                    <span className="text-[10px] font-mono tabular-nums text-muted-foreground min-w-[16px] text-right">
                      {count}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Right File Browser Pane */}
        <section className="lg:col-span-9 studio-shell overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.06] bg-white/[0.02] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              {activeSubjectObj ? (
                <span
                  className="h-3 w-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: activeSubjectObj.color }}
                />
              ) : null}
              <h2 className="text-sm font-semibold truncate">
                {selectedSubject === "ALL"
                  ? "All Lecture Notes"
                  : selectedSubject === "UNASSIGNED"
                    ? "Inbox / Uncategorized"
                    : activeSubjectObj?.name || "Subject Files"}
              </h2>
              <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-white/[0.06] text-muted-foreground">
                {visibleNotes.length}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              {aiEnabled && activeSubjectObj && visibleNotes.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs border-primary/40 text-accent hover:text-foreground"
                  disabled={isExtractingAny}
                  onClick={() =>
                    setExtractModalTarget({
                      subject: activeSubjectObj,
                      items: visibleNotes,
                    })
                  }
                >
                  <Sparkles className="h-3 w-3 text-primary" />
                  Consolidate &amp; Extract Topics
                </Button>
              )}
              {aiEnabled &&
                (selectedSubject === "UNASSIGNED" || selectedSubject === "ALL") &&
                unassignedCount > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    disabled={categorizing}
                    onClick={handleAiCategorize}
                  >
                    <Wand2 className="h-3 w-3 text-primary" />
                    {categorizing ? `Sorting (${aiElapsed}s)` : "Auto-Sort Inbox"}
                  </Button>
                )}
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() =>
                  openUploadWithSubject(
                    selectedSubject !== "ALL" && selectedSubject !== "UNASSIGNED"
                      ? selectedSubject
                      : "NONE",
                  )
                }
              >
                <Plus className="h-3 w-3" /> Add File Here
              </Button>
            </div>
          </div>

          {loading ? (
            <div className="p-5 space-y-2.5">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-12 rounded-lg shimmer" />
              ))}
            </div>
          ) : visibleNotes.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <div className="h-12 w-12 rounded-2xl bg-primary/15 border border-primary/30 flex items-center justify-center mx-auto">
                <Upload className="h-5 w-5 text-primary" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">
                  {searchQuery.trim()
                    ? "No matching files"
                    : "No files in this vault yet"}
                </h3>
                <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                  Upload PDFs, slides, DOCX, or drop files directly onto any subject folder in the left rail.
                </p>
              </div>
              <Button
                size="sm"
                variant="glow"
                onClick={() =>
                  openUploadWithSubject(
                    selectedSubject !== "ALL" && selectedSubject !== "UNASSIGNED"
                      ? selectedSubject
                      : "NONE",
                  )
                }
              >
                <Upload className="h-3.5 w-3.5" /> Upload Files
              </Button>
            </div>
          ) : viewMode === "LIST" ? (
            <div className="divide-y divide-white/[0.06]">
              {visibleNotes.map((note) => {
                const Icon = getFileIcon(note.fileType, note.fileName);
                const canPreview =
                  note.fileType.includes("pdf") ||
                  note.fileType.includes("image") ||
                  note.fileType.includes("text");

                return (
                  <div
                    key={note.id}
                    draggable
                    onDragStart={() => setDraggedNoteId(note.id)}
                    onDragEnd={() => {
                      setDraggedNoteId(null);
                      setDropTargetCol(null);
                    }}
                    className="group px-5 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors cursor-grab active:cursor-grabbing"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <GripVertical className="h-3.5 w-3.5 text-muted-foreground/40 shrink-0 hidden sm:block" />
                      <div
                        className="h-8 w-8 rounded-lg flex items-center justify-center shrink-0 border border-white/10"
                        style={{
                          backgroundColor: note.subject?.color
                            ? `${note.subject.color}20`
                            : "rgba(124, 58, 237, 0.14)",
                        }}
                      >
                        <Icon
                          className="h-4 w-4"
                          style={{ color: note.subject?.color || "#A78BFA" }}
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-medium text-foreground truncate">
                          {note.title}
                        </p>
                        <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-0.5 flex-wrap">
                          <span className="truncate max-w-[200px]">{note.fileName}</span>
                          <span>·</span>
                          <span className="font-mono tabular-nums">
                            {formatFileSize(note.fileSize)}
                          </span>
                          <span>·</span>
                          <span className="tabular-nums">{formatDate(note.uploadedAt)}</span>
                          {note.subject && selectedSubject === "ALL" && (
                            <>
                              <span>·</span>
                              <span className="text-foreground/85">{note.subject.name}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {aiEnabled && note.subjectId && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-[11px] text-accent hover:text-primary"
                          onClick={() => handleExtractTopics(note)}
                          disabled={isExtractingAny}
                          title="Extract modules & topics from this PDF"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span className="hidden md:inline">Extract</span>
                        </Button>
                      )}
                      {canPreview && (
                        <Button variant="ghost" size="icon" className="h-7 w-7" asChild>
                          <a
                            href={`/api/notes/${note.id}/download?inline=1`}
                            target="_blank"
                            rel="noreferrer"
                            title="Preview"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </Button>
                      )}
                      <Button variant="ghost" size="icon" className="h-7 w-7" asChild>
                        <a href={`/api/notes/${note.id}/download`} title="Download">
                          <Download className="h-3.5 w-3.5" />
                        </a>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => {
                          setEditingNote(note);
                          setEditTitle(note.title);
                          setEditSubjectId(note.subjectId || "NONE");
                        }}
                        title="Rename or move"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-rose-400"
                        onClick={() => handleDelete(note.id)}
                        title="Delete"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {visibleNotes.map((note) => {
                const Icon = getFileIcon(note.fileType, note.fileName);
                const canPreview =
                  note.fileType.includes("pdf") ||
                  note.fileType.includes("image") ||
                  note.fileType.includes("text");

                return (
                  <SpotlightCard
                    key={note.id}
                    tilt
                    className="p-3.5 cursor-grab active:cursor-grabbing"
                  >
                    <div
                      draggable
                      onDragStart={() => setDraggedNoteId(note.id)}
                      onDragEnd={() => {
                        setDraggedNoteId(null);
                        setDropTargetCol(null);
                      }}
                      className="flex flex-col justify-between gap-3 h-full"
                    >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div
                        className="h-8 w-8 rounded-lg flex items-center justify-center shrink-0 border border-white/10"
                        style={{
                          backgroundColor: note.subject?.color
                            ? `${note.subject.color}20`
                            : "rgba(124, 58, 237, 0.14)",
                        }}
                      >
                        <Icon
                          className="h-4 w-4"
                          style={{ color: note.subject?.color || "#A78BFA" }}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-medium truncate text-foreground">
                          {note.title}
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate mt-0.5 tabular-nums">
                          {formatFileSize(note.fileSize)} · {formatDate(note.uploadedAt)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
                      {aiEnabled && note.subjectId ? (
                        <button
                          type="button"
                          onClick={() => handleExtractTopics(note)}
                          disabled={isExtractingAny}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:text-primary cursor-pointer"
                        >
                          <Sparkles className="h-3 w-3" />
                          Extract
                        </button>
                      ) : (
                        <span className="text-[10px] text-muted-foreground truncate max-w-[90px]">
                          {note.subject?.name || "Inbox"}
                        </span>
                      )}

                      <div className="flex items-center gap-0.5">
                        {canPreview && (
                          <Button variant="ghost" size="icon" className="h-7 w-7" asChild>
                            <a
                              href={`/api/notes/${note.id}/download?inline=1`}
                              target="_blank"
                              rel="noreferrer"
                              title="Preview"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          </Button>
                        )}
                        <Button variant="ghost" size="icon" className="h-7 w-7" asChild>
                          <a href={`/api/notes/${note.id}/download`} title="Download">
                            <Download className="h-3.5 w-3.5" />
                          </a>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => {
                            setEditingNote(note);
                            setEditTitle(note.title);
                            setEditSubjectId(note.subjectId || "NONE");
                          }}
                          title="Edit"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          onClick={() => handleDelete(note.id)}
                          title="Delete"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                    </div>
                  </SpotlightCard>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Bulk Upload Queue Dialog */}
      <Dialog
        open={uploadDialogOpen}
        onOpenChange={(open) => !uploading && setUploadDialogOpen(open)}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Bulk Upload {uploadQueue.length} File
              {uploadQueue.length === 1 ? "" : "s"}
            </DialogTitle>
            <DialogDescription>
              Assign subjects now or drop directly into a Subject folder later.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleBulkUpload} className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-glass-border bg-muted/25 p-3">
              <span className="text-xs font-medium text-foreground">
                Apply Subject to All Queued Files:
              </span>
              <Select value={bulkSubjectId} onValueChange={applySubjectToAll}>
                <SelectTrigger className="sm:w-64">
                  <SelectValue placeholder="Keep Uncategorized" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">Inbox / Uncategorized</SelectItem>
                  {subjects.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
              {uploadQueue.map((item, idx) => (
                <div
                  key={`${item.file.name}-${idx}`}
                  className="rounded-xl border border-glass-border bg-muted/30 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="truncate font-medium text-foreground">
                      {item.file.name} ({formatFileSize(item.file.size)})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setUploadQueue((prev) =>
                          prev.filter((_, i) => i !== idx),
                        )
                      }
                      className="text-muted-foreground hover:text-destructive cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Input
                      value={item.title}
                      onChange={(e) =>
                        setUploadQueue((prev) =>
                          prev.map((q, i) =>
                            i === idx ? { ...q, title: e.target.value } : q,
                          ),
                        )
                      }
                      placeholder="Note title"
                    />
                    <Select
                      value={item.subjectId}
                      onValueChange={(val) =>
                        setUploadQueue((prev) =>
                          prev.map((q, i) =>
                            i === idx ? { ...q, subjectId: val } : q,
                          ),
                        )
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="NONE">Uncategorized</SelectItem>
                        {subjects.map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            {s.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              ))}
            </div>

            {aiEnabled && (
              <div
                onClick={() => setAutoExtractOnUpload(!autoExtractOnUpload)}
                className={cn(
                  "rounded-xl border p-3.5 flex items-center justify-between gap-3 cursor-pointer transition-colors",
                  autoExtractOnUpload
                    ? "border-primary/40 bg-primary/[0.06]"
                    : "border-glass-border bg-white/[0.02]",
                )}
              >
                <div className="text-xs leading-snug">
                  <span className="font-semibold text-foreground inline-flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-primary" />
                    Auto-extract modules &amp; core topics after upload
                  </span>
                  <span className="block text-muted-foreground mt-0.5">
                    Uses your fast AI model to build concise module milestones on
                    Progress for every file assigned to a subject.
                  </span>
                </div>
                <div onClick={(e) => e.stopPropagation()}>
                  <StudioSwitch
                    id="auto-extract-upload"
                    checked={autoExtractOnUpload}
                    onCheckedChange={setAutoExtractOnUpload}
                    ariaLabel="Auto-extract modules and topics after upload"
                  />
                </div>
              </div>
            )}

            {uploading && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span className="truncate">
                    {uploadProgress.stage || "Uploading & extracting text..."}
                  </span>
                  <span className="tabular-nums">
                    {uploadProgress.done}/{uploadProgress.total}
                  </span>
                </div>
                <Progress
                  value={
                    uploadProgress.total > 0
                      ? Math.round(
                          (uploadProgress.done / uploadProgress.total) * 100,
                        )
                      : 0
                  }
                />
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setUploadDialogOpen(false)}
                disabled={uploading}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="glow"
                disabled={uploading || uploadQueue.length === 0}
              >
                {uploading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Uploading (
                    {uploadProgress.done}/{uploadProgress.total})
                  </>
                ) : (
                  `Upload ${uploadQueue.length} File${uploadQueue.length === 1 ? "" : "s"}`
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Note Dialog */}
      <Dialog
        open={Boolean(editingNote)}
        onOpenChange={(open) => !open && setEditingNote(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Note Details</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-note-title">Title</Label>
              <Input
                id="edit-note-title"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label>Subject Vault</Label>
              <Select value={editSubjectId} onValueChange={setEditSubjectId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">Inbox / Uncategorized</SelectItem>
                  {subjects.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.code ? `${s.code} — ${s.name}` : s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingNote(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="glow">
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Bulk / Single Add Subjects Modal */}
      <Dialog open={subjectModalOpen} onOpenChange={setSubjectModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Subject Vaults</DialogTitle>
            <DialogDescription>
              Enter one subject per line to create Subject folders instantly.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateSubjects} className="space-y-4">
            <Textarea
              rows={7}
              placeholder={
                "Chemistry Lab\nCPPS Lab\nCTS\nEngineering Chemistry\nEngineering Graphics & Generative Design\nEnvironmental Science\nHuman Centered Design\nIntro to C Programming\nLinear Algebra and Data Foundations"
              }
              value={bulkSubjectsInput}
              onChange={(e) => setBulkSubjectsInput(e.target.value)}
              required
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setSubjectModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="glow" disabled={creatingSubjects}>
                {creatingSubjects ? "Creating..." : "Create Vaults"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Multi-PDF Topic Extraction Modal */}
      {extractModalTarget && (
        <TopicExtractionModal
          open={Boolean(extractModalTarget)}
          onOpenChange={(o) => !o && setExtractModalTarget(null)}
          subjectId={extractModalTarget.subject.id}
          subjectName={extractModalTarget.subject.name}
          notes={extractModalTarget.items}
          modules={extractModalTarget.subject.modules || []}
          initialNoteId={extractModalTarget.initialNoteId}
        />
      )}
    </div>
  );
}
