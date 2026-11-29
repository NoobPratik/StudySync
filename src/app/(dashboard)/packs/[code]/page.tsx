"use client";

import { useEffect, useState, use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  BookOpen,
  Download,
  FileText,
  Layers,
  Loader2,
  ShieldCheck,
  ArrowLeft,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";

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

export default function PackPreviewPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = use(params);
  const router = useRouter();
  const [pack, setPack] = useState<PackPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [importMode, setImportMode] = useState<"new_term" | "current_term">("new_term");
  const [termName, setTermName] = useState("");
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`/api/packs/${encodeURIComponent(code)}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Pack not found");
        if (active) {
          setPack(json.pack);
          setTermName(json.pack.title || "");
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load pack");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [code]);

  async function handleImport() {
    if (!pack) return;
    setImporting(true);
    try {
      const res = await fetch(`/api/packs/${encodeURIComponent(pack.shareCode)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: importMode,
          termName: termName || pack.title,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Import failed");
      const s = json.stats;
      toast.success(
        `Imported ${s.subjectsImported} subjects, ${s.topicsImported} topics, and ${s.notesImported} notes!`,
      );
      window.dispatchEvent(new Event("academic-term-updated"));
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to import pack");
    } finally {
      setImporting(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6 max-w-3xl">
        <div className="h-14 w-72 rounded-xl shimmer" />
        <div className="h-64 rounded-2xl shimmer" />
      </div>
    );
  }

  if (error || !pack) {
    return (
      <div className="space-y-6 max-w-2xl">
        <PageHeader
          icon={Archive}
          eyebrow="Semester Pack"
          accentColor="violet"
          title="Pack Unavailable"
          description={error || "This semester pack could not be found or has been paused."}
          primaryAction={
            <Button variant="outline" asChild>
              <Link href="/semesters">
                <ArrowLeft className="h-4 w-4" />
                Back to Semesters
              </Link>
            </Button>
          }
          includeAiLogs={false}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        icon={Archive}
        eyebrow={`Shared Semester Pack • ${pack.shareCode}`}
        accentColor="violet"
        title={pack.title}
        description={`Shared by ${pack.owner.name}${pack.institution ? ` • ${pack.institution}` : ""}`}
        primaryAction={
          <Button variant="outline" size="sm" asChild>
            <Link href="/semesters">
              <ArrowLeft className="h-3.5 w-3.5" />
              All Semesters
            </Link>
          </Button>
        }
        includeAiLogs={false}
      />

      <div className="studio-shell gradient-border">
        <div className="px-6 py-4 border-b border-glass-border/60 bg-muted/20 flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              Included Academic Content
            </h2>
            {pack.description && (
              <p className="text-xs text-muted-foreground mt-0.5">
                {pack.description}
              </p>
            )}
          </div>
          <Badge variant="outline" className="text-xs">
            Imported {pack.importCount} time{pack.importCount === 1 ? "" : "s"}
          </Badge>
        </div>
        <div className="p-6 space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            <div className="rounded-xl border border-glass-border bg-muted/35 p-3">
              <BookOpen className="h-4 w-4 text-primary mx-auto mb-1" />
              <p className="text-lg font-bold">{pack.term._count.subjects}</p>
              <p className="text-[11px] text-muted-foreground">Subjects</p>
            </div>
            <div className="rounded-xl border border-glass-border bg-muted/35 p-3">
              <FileText className="h-4 w-4 text-violet-400 mx-auto mb-1" />
              <p className="text-lg font-bold">
                {pack.includeNotes ? pack.term._count.notes : 0}
              </p>
              <p className="text-[11px] text-muted-foreground">Course Notes</p>
            </div>
            <div className="rounded-xl border border-glass-border bg-muted/35 p-3">
              <Layers className="h-4 w-4 text-emerald-400 mx-auto mb-1" />
              <p className="text-lg font-bold">
                {pack.includeFlashcards ? pack.term._count.flashcardDecks : 0}
              </p>
              <p className="text-[11px] text-muted-foreground">Flashcard Decks</p>
            </div>
            <div className="rounded-xl border border-glass-border bg-muted/35 p-3">
              <FileText className="h-4 w-4 text-amber-400 mx-auto mb-1" />
              <p className="text-lg font-bold">
                {pack.includePapers ? pack.term._count.samplePapers : 0}
              </p>
              <p className="text-[11px] text-muted-foreground">Sample Papers</p>
            </div>
          </div>

          {pack.term.subjects.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Subjects Preview
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {pack.term.subjects.map((sub) => (
                  <div
                    key={sub.id}
                    className="rounded-lg border border-glass-border/70 bg-muted/25 px-3 py-2 text-xs flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: sub.color }}
                      />
                      <span className="font-medium truncate">
                        {sub.code ? `${sub.code} — ` : ""}
                        {sub.name}
                      </span>
                    </div>
                    <span className="text-[11px] text-muted-foreground shrink-0">
                      {sub.modules.length} mod
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-3.5 py-2.5 text-xs text-muted-foreground flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>
              Your syllabus progress starts at 0% so you can track your own mastery cleanly.
            </span>
          </div>

          <div className="space-y-3 pt-1">
            <Label className="text-xs">Where should we import this pack?</Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setImportMode("new_term")}
                className={cn(
                  "rounded-xl border px-3.5 py-2.5 text-xs text-left cursor-pointer transition-colors",
                  importMode === "new_term"
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-glass-border text-muted-foreground",
                )}
              >
                <p className="font-semibold">Create New Fresh Semester</p>
                <p className="text-[11px] opacity-80 mt-0.5">
                  Archives your current semester safely and activates this one
                </p>
              </button>
              <button
                type="button"
                onClick={() => setImportMode("current_term")}
                className={cn(
                  "rounded-xl border px-3.5 py-2.5 text-xs text-left cursor-pointer transition-colors",
                  importMode === "current_term"
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-glass-border text-muted-foreground",
                )}
              >
                <p className="font-semibold">Add to Current Semester</p>
                <p className="text-[11px] opacity-80 mt-0.5">
                  Merges these subjects and notes into your active workspace
                </p>
              </button>
            </div>

            {importMode === "new_term" && (
              <div className="space-y-1.5">
                <Label className="text-xs">New Semester Name</Label>
                <Input
                  value={termName}
                  onChange={(e) => setTermName(e.target.value)}
                  placeholder="e.g. Sem 2 — Chemistry Cycle"
                />
              </div>
            )}
          </div>

          <div className="flex justify-end pt-2">
            <Button variant="glow" onClick={handleImport} disabled={importing}>
              {importing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Importing...
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" /> Import Semester Pack
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
