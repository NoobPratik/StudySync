"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  Archive,
  Plus,
  Share2,
  Download,
  Copy,
  Check,
  Trash2,
  ArrowRightLeft,
  BookOpen,
  FileText,
  Layers,
  Target,
  Calendar,
  Pencil,
  Loader2,
  Link2,
  Sparkles,
  CheckCircle2,
  PauseCircle,
  PlayCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/ui/page-header";
import { DateInputDDMMYYYY } from "@/components/ui/date-input";
import { StudioCheckbox } from "@/components/ui/studio-controls";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { cn, formatDate } from "@/lib/utils";

interface SharedPackSummary {
  id: string;
  shareCode: string;
  termId: string;
  title: string;
  description: string | null;
  institution: string | null;
  program: string | null;
  branch: string | null;
  semester: string | null;
  cycle: string | null;
  includeSyllabus: boolean;
  includeNotes: boolean;
  includeFlashcards: boolean;
  includePapers: boolean;
  importCount: number;
  isActive: boolean;
  createdAt: string;
  term?: {
    id: string;
    name: string;
    cycle: string | null;
    semester: string | null;
  };
}

interface TermItem {
  id: string;
  name: string;
  cycle: string | null;
  semester: string | null;
  semesterEndDate: string | null;
  isActive: boolean;
  archivedAt: string | null;
  createdAt: string;
  _count: {
    subjects: number;
    notes: number;
    deadlines: number;
    calendarEvents: number;
    flashcardDecks: number;
    mockExams: number;
    pomodoroSessions: number;
  };
  sharedPacks: SharedPackSummary[];
}

interface PackPreview {
  shareCode: string;
  title: string;
  description: string | null;
  institution: string | null;
  program: string | null;
  branch: string | null;
  semester: string | null;
  cycle: string | null;
  includeSyllabus: boolean;
  includeNotes: boolean;
  includeFlashcards: boolean;
  includePapers: boolean;
  importCount: number;
  owner: { name: string };
  term: {
    name: string;
    subjects: Array<{
      id: string;
      name: string;
      code: string | null;
      color: string;
      modules: Array<{ id: string; name: string; _count: { topics: number } }>;
    }>;
    _count: {
      subjects: number;
      notes: number;
      flashcardDecks: number;
      samplePapers: number;
    };
  };
}

function extractCodeFromInput(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/\/packs\/([A-Za-z0-9_-]+)/);
  if (match) return match[1].toUpperCase();
  return trimmed.toUpperCase();
}

export default function SemestersPage() {
  const router = useRouter();
  const [terms, setTerms] = useState<TermItem[]>([]);
  const [packs, setPacks] = useState<SharedPackSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // New Semester modal
  const [newOpen, setNewOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCycle, setNewCycle] = useState("");
  const [newSemester, setNewSemester] = useState("");
  const [newEndDate, setNewEndDate] = useState("");
  const [creatingTerm, setCreatingTerm] = useState(false);

  // Rename modal
  const [renameTarget, setRenameTarget] = useState<TermItem | null>(null);
  const [renameName, setRenameName] = useState("");
  const [renameCycle, setRenameCycle] = useState("");
  const [renameSemester, setRenameSemester] = useState("");

  // Share Pack modal
  const [shareTarget, setShareTarget] = useState<TermItem | null>(null);
  const [packTitle, setPackTitle] = useState("");
  const [packDesc, setPackDesc] = useState("");
  const [incSyllabus, setIncSyllabus] = useState(true);
  const [incNotes, setIncNotes] = useState(true);
  const [incFlashcards, setIncFlashcards] = useState(true);
  const [incPapers, setIncPapers] = useState(true);
  const [creatingPack, setCreatingPack] = useState(false);

  // Import Pack modal
  const [importOpen, setImportOpen] = useState(false);
  const [importCodeInput, setImportCodeInput] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [packPreview, setPackPreview] = useState<PackPreview | null>(null);
  const [importMode, setImportMode] = useState<"new_term" | "current_term">("new_term");
  const [importTermName, setImportTermName] = useState("");
  const [importingPack, setImportingPack] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [tRes, pRes] = await Promise.all([
        fetch("/api/terms"),
        fetch("/api/packs"),
      ]);
      if (tRes.ok) {
        const tJson = await tRes.json();
        setTerms(tJson.terms || []);
      }
      if (pRes.ok) {
        const pJson = await pRes.json();
        setPacks(pJson.packs || []);
      }
    } catch {
      toast.error("Failed to load semesters");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/terms"), fetch("/api/packs")])
      .then(async ([tRes, pRes]) => {
        if (!active) return;
        if (tRes.ok) {
          const tJson = await tRes.json();
          if (active) setTerms(tJson.terms || []);
        }
        if (pRes.ok) {
          const pJson = await pRes.json();
          if (active) setPacks(pJson.packs || []);
        }
      })
      .catch(() => {
        if (active) toast.error("Failed to load semesters");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleStartNewSemester(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) {
      toast.error("Enter a name for the new semester");
      return;
    }
    setCreatingTerm(true);
    try {
      const res = await fetch("/api/terms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start_new",
          name: newName,
          cycle: newCycle || null,
          semester: newSemester || null,
          semesterEndDate: newEndDate || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to start new semester");

      toast.success(`Switched to fresh workspace: ${newName}`);
      setNewOpen(false);
      setNewName("");
      setNewCycle("");
      setNewSemester("");
      setNewEndDate("");
      window.dispatchEvent(new Event("academic-term-updated"));
      await loadData();
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create semester");
    } finally {
      setCreatingTerm(false);
    }
  }

  async function handleSwitchTerm(term: TermItem) {
    setBusyId(term.id);
    try {
      const res = await fetch("/api/terms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "switch", termId: term.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to switch semester");
      toast.success(`Active workspace switched to ${term.name}`);
      window.dispatchEvent(new Event("academic-term-updated"));
      await loadData();
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to switch semester");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRenameTerm(e: React.FormEvent) {
    e.preventDefault();
    if (!renameTarget || !renameName.trim()) return;
    setBusyId(renameTarget.id);
    try {
      const res = await fetch("/api/terms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "rename",
          termId: renameTarget.id,
          name: renameName,
          cycle: renameCycle || null,
          semester: renameSemester || null,
        }),
      });
      if (!res.ok) throw new Error("Failed to rename");
      toast.success("Semester updated");
      setRenameTarget(null);
      window.dispatchEvent(new Event("academic-term-updated"));
      await loadData();
    } catch {
      toast.error("Failed to rename semester");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteTerm(term: TermItem) {
    if (!confirm(`Permanently delete "${term.name}" and all its archived subjects, notes, and deadlines?`)) {
      return;
    }
    setBusyId(term.id);
    try {
      const res = await fetch("/api/terms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", termId: term.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Delete failed");
      toast.success("Archived semester deleted");
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete semester");
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreatePack(e: React.FormEvent) {
    e.preventDefault();
    if (!shareTarget || !packTitle.trim()) return;
    setCreatingPack(true);
    try {
      const res = await fetch("/api/packs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          termId: shareTarget.id,
          title: packTitle,
          description: packDesc || null,
          includeSyllabus: incSyllabus,
          includeNotes: incNotes,
          includeFlashcards: incFlashcards,
          includePapers: incPapers,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not create share pack");
      toast.success(`Share pack created: ${json.pack.shareCode}`);
      setShareTarget(null);
      setPackTitle("");
      setPackDesc("");
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to share semester");
    } finally {
      setCreatingPack(false);
    }
  }

  async function handleTogglePack(pack: SharedPackSummary) {
    try {
      const res = await fetch("/api/packs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: pack.id, isActive: !pack.isActive }),
      });
      if (!res.ok) throw new Error();
      toast.success(pack.isActive ? "Share link paused" : "Share link activated");
      await loadData();
    } catch {
      toast.error("Failed to update pack status");
    }
  }

  async function handleDeletePack(id: string) {
    if (!confirm("Delete this shared pack link? Existing imports by others won't be affected.")) {
      return;
    }
    try {
      const res = await fetch(`/api/packs?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error();
      toast.success("Shared pack removed");
      await loadData();
    } catch {
      toast.error("Failed to remove pack");
    }
  }

  async function lookupPackPreview() {
    const code = extractCodeFromInput(importCodeInput);
    if (!code) {
      toast.error("Enter a share code or pack URL");
      return;
    }
    setPreviewLoading(true);
    setPackPreview(null);
    try {
      const res = await fetch(`/api/packs/${encodeURIComponent(code)}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Pack not found");
      setPackPreview(json.pack);
      setImportTermName(json.pack.title || "");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not find pack");
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleImportPack() {
    if (!packPreview) return;
    setImportingPack(true);
    try {
      const res = await fetch(`/api/packs/${encodeURIComponent(packPreview.shareCode)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: importMode,
          termName: importTermName || packPreview.title,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Import failed");
      const s = json.stats;
      toast.success(
        `Imported ${s.subjectsImported} subjects, ${s.topicsImported} topics, and ${s.notesImported} notes!`,
      );
      setImportOpen(false);
      setPackPreview(null);
      setImportCodeInput("");
      window.dispatchEvent(new Event("academic-term-updated"));
      await loadData();
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to import pack");
    } finally {
      setImportingPack(false);
    }
  }

  function copyShareLink(code: string) {
    const url = `${window.location.origin}/packs/${code}`;
    navigator.clipboard.writeText(url);
    setCopiedCode(code);
    toast.success("Copied share link!");
    setTimeout(() => setCopiedCode(null), 1800);
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-14 w-72 rounded-xl shimmer" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="h-44 rounded-2xl shimmer" />
          <div className="h-44 rounded-2xl shimmer" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Archive}
        eyebrow="Lifecycle & Sharing"
        accentColor="violet"
        title={
          <>
            Semesters &amp; <span className="gradient-text">Pack Sharing</span>
          </>
        }
        description="Archive completed semesters, start fresh terms cleanly, and share syllabus + note packs with batchmates or juniors"
        secondaryAction={
          <Button variant="outline" onClick={() => setImportOpen(true)}>
            <Download className="h-4 w-4 text-primary" />
            Import Pack
          </Button>
        }
        primaryAction={
          <Button variant="glow" onClick={() => setNewOpen(true)}>
            <Plus className="h-4 w-4" />
            Start New Semester
          </Button>
        }
        includeAiLogs={false}
      />

      {/* Info Banner */}
      <div className="rounded-xl border border-glass-border/70 bg-muted/25 px-4 py-3 text-xs text-muted-foreground flex items-start gap-2.5">
        <Sparkles className="h-4 w-4 text-primary shrink-0 mt-0.5" />
        <span>
          Starting a new semester archives your current subjects, notes, syllabus progress, deadlines, calendar, and AI chats so you start fresh — while keeping everything browsable anytime. Sharing a pack exports only subjects, syllabus, notes, flashcards, and sample papers (your personal deadlines, grades, and chats stay private).
        </span>
      </div>

      {/* Semester Terms Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {terms.map((term) => (
          <div
            key={term.id}
            className={cn(
              "studio-shell flex flex-col justify-between transition-all",
              term.isActive
                ? "gradient-border"
                : "opacity-90 hover:opacity-100",
            )}
          >
            <div className="px-5 py-4 border-b border-glass-border/60 bg-muted/20">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-bold text-foreground truncate">
                      {term.name}
                    </h3>
                    {term.isActive ? (
                      <Badge variant="success" className="text-[10px]">
                        Active Workspace
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px]">
                        Archived
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground flex items-center gap-2 flex-wrap">
                    {term.semester && <span>Sem {term.semester}</span>}
                    {term.cycle && (
                      <>
                        {term.semester && <span>•</span>}
                        <span>{term.cycle}</span>
                      </>
                    )}
                    {term.archivedAt && (
                      <>
                        <span>•</span>
                        <span>Archived {formatDate(term.archivedAt)}</span>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    onClick={() => {
                      setRenameTarget(term);
                      setRenameName(term.name);
                      setRenameCycle(term.cycle || "");
                      setRenameSemester(term.semester || "");
                    }}
                    title="Rename semester"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  {!term.isActive && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 text-destructive hover:text-destructive"
                      onClick={() => handleDeleteTerm(term)}
                      disabled={busyId === term.id}
                      title="Delete archived semester"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5 text-center">
                {[
                  { label: "Subjects", val: term._count.subjects, icon: BookOpen },
                  { label: "Notes", val: term._count.notes, icon: FileText },
                  { label: "Deadlines", val: term._count.deadlines, icon: Target },
                  { label: "Events", val: term._count.calendarEvents, icon: Calendar },
                  { label: "Decks", val: term._count.flashcardDecks, icon: Layers },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-xl border border-glass-border/60 bg-white/[0.03] p-2.5"
                  >
                    <p className="text-sm font-bold text-foreground tabular-nums">{stat.val}</p>
                    <p className="text-[10px] text-muted-foreground">{stat.label}</p>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-glass-border/50">
                {!term.isActive ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyId === term.id}
                    onClick={() => handleSwitchTerm(term)}
                  >
                    {busyId === term.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ArrowRightLeft className="h-3.5 w-3.5 text-primary" />
                    )}
                    Open Workspace
                  </Button>
                ) : (
                  <span className="text-xs text-emerald-400 inline-flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Currently active across all pages
                  </span>
                )}

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setShareTarget(term);
                    setPackTitle(`${term.name} Pack`);
                    setPackDesc("");
                    setIncSyllabus(true);
                    setIncNotes(true);
                    setIncFlashcards(true);
                    setIncPapers(true);
                  }}
                >
                  <Share2 className="h-3.5 w-3.5 text-primary" />
                  Share Pack
                </Button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Shared Packs Ledger */}
      <section className="studio-shell overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/[0.06] bg-white/[0.02] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Link2 className="h-4 w-4 text-primary" />
              Shared Semester Packs
              <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-white/[0.06] text-muted-foreground">
                {packs.length}
              </span>
            </h2>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Shareable codes for batchmates or juniors switching cycles (e.g. Chemistry Cycle ↔ Physics Cycle).
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 text-xs border-white/10 shrink-0"
            onClick={() => setImportOpen(true)}
          >
            <Download className="h-3.5 w-3.5 text-primary" /> Import Code
          </Button>
        </div>

        {packs.length === 0 ? (
          <div className="p-8 text-center text-xs text-muted-foreground">
            No shared packs yet. Click <strong>Share Pack</strong> on any semester above to generate a shareable link.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {packs.map((pack) => (
              <div
                key={pack.id}
                className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.025] transition-colors"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-[13px] text-foreground">
                      {pack.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyShareLink(pack.shareCode)}
                      className="px-2 py-0.5 rounded bg-white/[0.06] border border-white/10 font-mono text-[11px] text-accent hover:border-primary/40 cursor-pointer"
                      title="Copy pack link"
                    >
                      {pack.shareCode}
                    </button>
                    <span
                      className={cn(
                        "px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider",
                        pack.isActive
                          ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                          : "bg-white/[0.05] text-muted-foreground border border-white/10",
                      )}
                    >
                      {pack.isActive ? "Active" : "Paused"}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    From {pack.term?.name || "Semester"} · {pack.importCount} import
                    {pack.importCount === 1 ? "" : "s"} ·{" "}
                    {[
                      pack.includeSyllabus && "Syllabus",
                      pack.includeNotes && "Notes",
                      pack.includeFlashcards && "Flashcards",
                      pack.includePapers && "Sample Papers",
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2.5 text-[11px]"
                    onClick={() => copyShareLink(pack.shareCode)}
                  >
                    {copiedCode === pack.shareCode ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    {copiedCode === pack.shareCode ? "Copied" : "Copy Link"}
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    onClick={() => handleTogglePack(pack)}
                    title={pack.isActive ? "Pause link" : "Activate link"}
                  >
                    {pack.isActive ? (
                      <PauseCircle className="h-3.5 w-3.5 text-amber-400" />
                    ) : (
                      <PlayCircle className="h-3.5 w-3.5 text-emerald-400" />
                    )}
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7 text-muted-foreground hover:text-rose-400"
                    onClick={() => handleDeletePack(pack.id)}
                    title="Delete pack"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Start New Semester Modal */}
      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Start a New Semester</DialogTitle>
            <DialogDescription>
              Your current semester will be archived safely so you can start fresh with empty notes, syllabus, deadlines, and calendar.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleStartNewSemester} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="new-sem-name">Semester Workspace Name</Label>
              <Input
                id="new-sem-name"
                placeholder="e.g. Sem 2 — Physics Cycle"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="new-sem-num">Semester</Label>
                <Input
                  id="new-sem-num"
                  placeholder="e.g. 2nd"
                  value={newSemester}
                  onChange={(e) => setNewSemester(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-sem-cycle">Cycle / Track (Optional)</Label>
                <Input
                  id="new-sem-cycle"
                  placeholder="e.g. Physics Cycle"
                  value={newCycle}
                  onChange={(e) => setNewCycle(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-sem-end">Target End-Sem Date (Optional)</Label>
              <DateInputDDMMYYYY
                id="new-sem-end"
                value={newEndDate}
                onChange={setNewEndDate}
                placeholder="DD/MM/YYYY"
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setNewOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="glow" disabled={creatingTerm}>
                {creatingTerm ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Creating...
                  </>
                ) : (
                  "Archive Current & Start Fresh"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Rename Modal */}
      <Dialog
        open={Boolean(renameTarget)}
        onOpenChange={(o) => !o && setRenameTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename Semester</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleRenameTerm} className="space-y-4">
            <div className="space-y-2">
              <Label>Name</Label>
              <Input
                value={renameName}
                onChange={(e) => setRenameName(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Semester</Label>
                <Input
                  value={renameSemester}
                  onChange={(e) => setRenameSemester(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Cycle / Track</Label>
                <Input
                  value={renameCycle}
                  onChange={(e) => setRenameCycle(e.target.value)}
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setRenameTarget(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="glow">
                Save Changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Share Pack Modal */}
      <Dialog
        open={Boolean(shareTarget)}
        onOpenChange={(o) => !o && setShareTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Share Semester Pack</DialogTitle>
            <DialogDescription>
              Create a shareable code & link for{" "}
              <strong>{shareTarget?.name}</strong>. Personal deadlines, calendar
              events, and AI chats are never included.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreatePack} className="space-y-4">
            <div className="space-y-2">
              <Label>Pack Title</Label>
              <Input
                value={packTitle}
                onChange={(e) => setPackTitle(e.target.value)}
                placeholder="e.g. 1st Sem Chemistry Cycle Complete Pack"
                required
              />
            </div>
            <div className="space-y-2">
              <Label>Description (Optional)</Label>
              <Textarea
                rows={2}
                value={packDesc}
                onChange={(e) => setPackDesc(e.target.value)}
                placeholder="Includes all module PDFs, extracted topics, and revision flashcards..."
              />
            </div>
            <div className="space-y-2">
              <Label>What to Include</Label>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                {[
                  { label: "Subjects & Syllabus", checked: incSyllabus, set: setIncSyllabus },
                  { label: "Course Notes & PDFs", checked: incNotes, set: setIncNotes },
                  { label: "Flashcard Decks", checked: incFlashcards, set: setIncFlashcards },
                  { label: "Sample Papers (PYQs)", checked: incPapers, set: setIncPapers },
                ].map((opt) => (
                  <div
                    key={opt.label}
                    onClick={() => opt.set(!opt.checked)}
                    className={cn(
                      "flex items-center gap-2.5 rounded-xl border px-3 py-2.5 cursor-pointer transition-colors",
                      opt.checked
                        ? "border-primary/40 bg-primary/10 text-foreground"
                        : "border-glass-border bg-white/[0.02] text-muted-foreground",
                    )}
                  >
                    <StudioCheckbox
                      checked={opt.checked}
                      onCheckedChange={opt.set}
                      ariaLabel={opt.label}
                    />
                    <span>{opt.label}</span>
                  </div>
                ))}
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setShareTarget(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="glow" disabled={creatingPack}>
                {creatingPack ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Creating...
                  </>
                ) : (
                  "Generate Share Link"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Import Pack Modal */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Import Semester Pack</DialogTitle>
            <DialogDescription>
              Paste a share code or link from a batchmate or senior to clone their subjects, syllabus, notes, and flashcards.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex gap-2">
              <Input
                placeholder="Paste share code (e.g. CHEM-A1B2C3) or /packs/..."
                value={importCodeInput}
                onChange={(e) => setImportCodeInput(e.target.value)}
              />
              <Button
                type="button"
                variant="outline"
                onClick={lookupPackPreview}
                disabled={previewLoading}
              >
                {previewLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  "Preview"
                )}
              </Button>
            </div>

            {packPreview && (
              <div className="rounded-xl border border-glass-border bg-muted/30 p-4 space-y-3">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-sm text-foreground">
                      {packPreview.title}
                    </p>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {packPreview.shareCode}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Shared by {packPreview.owner.name}
                    {packPreview.institution ? ` • ${packPreview.institution}` : ""}
                  </p>
                  {packPreview.description && (
                    <p className="text-xs text-foreground/85 mt-2">
                      {packPreview.description}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 flex-wrap text-xs">
                  <Badge variant="outline">
                    {packPreview.term._count.subjects} Subjects
                  </Badge>
                  {packPreview.includeNotes && (
                    <Badge variant="outline">
                      {packPreview.term._count.notes} Notes
                    </Badge>
                  )}
                  {packPreview.includeFlashcards && (
                    <Badge variant="outline">
                      {packPreview.term._count.flashcardDecks} Decks
                    </Badge>
                  )}
                  {packPreview.includePapers && (
                    <Badge variant="outline">
                      {packPreview.term._count.samplePapers} PYQs
                    </Badge>
                  )}
                </div>

                <div className="space-y-2 pt-1">
                  <Label className="text-xs">Import Destination</Label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setImportMode("new_term")}
                      className={cn(
                        "rounded-lg border px-3 py-2 text-xs text-left cursor-pointer transition-colors",
                        importMode === "new_term"
                          ? "border-primary bg-primary/15 text-foreground"
                          : "border-glass-border text-muted-foreground",
                      )}
                    >
                      <p className="font-semibold">New Fresh Semester</p>
                      <p className="text-[10px] opacity-80">
                        Archives current &amp; opens pack
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportMode("current_term")}
                      className={cn(
                        "rounded-lg border px-3 py-2 text-xs text-left cursor-pointer transition-colors",
                        importMode === "current_term"
                          ? "border-primary bg-primary/15 text-foreground"
                          : "border-glass-border text-muted-foreground",
                      )}
                    >
                      <p className="font-semibold">Merge Into Current</p>
                      <p className="text-[10px] opacity-80">
                        Adds into active semester
                      </p>
                    </button>
                  </div>

                  {importMode === "new_term" && (
                    <Input
                      placeholder="Name for new semester"
                      value={importTermName}
                      onChange={(e) => setImportTermName(e.target.value)}
                    />
                  )}
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setImportOpen(false)}
            >
              Close
            </Button>
            <Button
              type="button"
              variant="glow"
              disabled={!packPreview || importingPack}
              onClick={handleImportPack}
            >
              {importingPack ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Importing...
                </>
              ) : (
                "Import Pack"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
