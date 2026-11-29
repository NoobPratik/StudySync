"use client";

import { useState, useEffect } from "react";
import {
  Wand2,
  FileText,
  Layers,
  Check,
  Sparkles,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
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
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { useBackgroundExtraction } from "@/components/background-extraction-provider";
import { cn } from "@/lib/utils";

export interface ExtractableNote {
  id: string;
  title: string;
  fileName: string;
}

export interface ExtractableModule {
  id: string;
  name: string;
}

export function TopicExtractionModal({
  open,
  onOpenChange,
  subjectId,
  subjectName,
  notes,
  modules = [],
  initialNoteId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subjectId: string;
  subjectName: string;
  notes: ExtractableNote[];
  modules?: ExtractableModule[];
  initialNoteId?: string;
}) {
  const { startExtraction, isRunning } = useBackgroundExtraction();
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>(
    initialNoteId ? [initialNoteId] : notes[0] ? [notes[0].id] : [],
  );
  const [moduleMode, setModuleMode] = useState<"auto" | "lock">("auto");
  const [lockedTarget, setLockedTarget] = useState<string>(
    modules[0]?.id || "CUSTOM",
  );
  const [customModuleName, setCustomModuleName] = useState("");
  const [consolidate, setConsolidate] = useState(true);
  const [replaceExisting, setReplaceExisting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const defaultIds = initialNoteId
      ? [initialNoteId]
      : notes[0]
        ? [notes[0].id]
        : [];
    const t = setTimeout(() => {
      setSelectedNoteIds(defaultIds);
      setModuleMode("auto");
      setLockedTarget(modules[0]?.id || "CUSTOM");
      setCustomModuleName("");
      setConsolidate(true);
      setReplaceExisting(false);
    }, 0);
    return () => clearTimeout(t);
  }, [open, initialNoteId, notes, modules]);

  function toggleNote(id: string) {
    setSelectedNoteIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function handleStart(e: React.FormEvent) {
    e.preventDefault();
    const chosen = notes.filter((n) => selectedNoteIds.includes(n.id));
    if (chosen.length === 0) return;

    const noteTitle =
      chosen.length === 1
        ? chosen[0].title
        : `${chosen.length} PDFs (${chosen[0].title} +${chosen.length - 1})`;

    const targetModuleId =
      moduleMode === "lock" && lockedTarget !== "CUSTOM" ? lockedTarget : null;
    const targetModuleName =
      moduleMode === "lock" &&
      lockedTarget === "CUSTOM" &&
      customModuleName.trim()
        ? customModuleName.trim()
        : null;

    startExtraction({
      noteId: chosen[0].id,
      noteIds: chosen.map((n) => n.id),
      noteTitle,
      subjectId,
      subjectName,
      targetModuleId,
      targetModuleName,
      consolidate,
      replaceExisting,
    });
    onOpenChange(false);
  }

  const allSelected = notes.length > 0 && selectedNoteIds.length === notes.length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] max-w-xl bg-[#0c0c1e]/98 border-glass-border/80 p-0 overflow-hidden max-h-[90vh] flex flex-col">
        {/* Clean Header */}
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-glass-border/50 bg-gradient-to-r from-primary/10 via-transparent to-transparent">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-primary/15 border border-primary/30 flex items-center justify-center shrink-0">
              <Wand2 className="h-4.5 w-4.5 text-primary" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base font-semibold tracking-tight">
                Extract Syllabus Topics
              </DialogTitle>
              <DialogDescription className="text-xs mt-0.5 truncate">
                {subjectName} • Build a clean chronological module checklist
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form
          onSubmit={handleStart}
          className="flex-1 overflow-y-auto px-6 py-5 space-y-5"
        >
          {/* Step 1: Select PDFs */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  1. Source Notes / PDFs
                </Label>
                <Badge
                  variant="outline"
                  className="text-[10px] border-primary/35 bg-primary/10 text-accent"
                >
                  {selectedNoteIds.length} of {notes.length}
                </Badge>
              </div>
              {notes.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedNoteIds(allSelected ? [] : notes.map((n) => n.id))
                  }
                  className="text-xs font-medium text-accent hover:text-primary transition-colors cursor-pointer"
                >
                  {allSelected ? "Clear selection" : "Select all"}
                </button>
              )}
            </div>

            <div className="rounded-xl border border-glass-border/70 bg-black/25 divide-y divide-glass-border/40 max-h-48 overflow-y-auto">
              {notes.map((n) => {
                const checked = selectedNoteIds.includes(n.id);
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => toggleNote(n.id)}
                    className={cn(
                      "w-full flex items-center gap-3 px-3.5 py-2.5 text-left transition-colors cursor-pointer",
                      checked
                        ? "bg-primary/12 text-foreground"
                        : "hover:bg-glass-hover/50 text-muted-foreground",
                    )}
                  >
                    <span
                      className={cn(
                        "h-4.5 w-4.5 rounded-md border flex items-center justify-center shrink-0 transition-all",
                        checked
                          ? "bg-primary border-primary text-white shadow-sm"
                          : "border-glass-border bg-background/40",
                      )}
                    >
                      {checked && <Check className="h-3 w-3 stroke-[2.75]" />}
                    </span>
                    <FileText
                      className={cn(
                        "h-4 w-4 shrink-0",
                        checked ? "text-primary" : "text-muted-foreground/70",
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-foreground truncate">
                        {n.title}
                      </p>
                      <p className="text-[11px] text-muted-foreground/80 truncate">
                        {n.fileName}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Target Module Routing */}
          <div className="space-y-2.5">
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-primary" />
              2. Target Module
            </Label>

            <div className="grid grid-cols-2 rounded-xl border border-glass-border/70 bg-muted/30 p-1 gap-1">
              <button
                type="button"
                onClick={() => setModuleMode("auto")}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-medium transition-all cursor-pointer",
                  moduleMode === "auto"
                    ? "bg-primary text-white shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Auto-detect from PDFs
              </button>
              <button
                type="button"
                onClick={() => setModuleMode("lock")}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-medium transition-all cursor-pointer",
                  moduleMode === "lock"
                    ? "bg-primary text-white shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Lock to One Module
              </button>
            </div>

            {moduleMode === "lock" && (
              <div className="space-y-2.5 pt-1">
                <Select value={lockedTarget} onValueChange={setLockedTarget}>
                  <SelectTrigger className="h-9 text-xs bg-background/50">
                    <SelectValue placeholder="Choose or create a module" />
                  </SelectTrigger>
                  <SelectContent>
                    {modules.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                    <SelectItem value="CUSTOM">
                      + New module name...
                    </SelectItem>
                  </SelectContent>
                </Select>

                {lockedTarget === "CUSTOM" && (
                  <Input
                    className="h-9 text-xs bg-background/50"
                    placeholder="e.g. Module 3: Sensor Technologies"
                    value={customModuleName}
                    onChange={(e) => setCustomModuleName(e.target.value)}
                    required
                  />
                )}
              </div>
            )}
          </div>

          {/* Step 3: Clean Toggle Card */}
          <div className="rounded-xl border border-glass-border/60 bg-muted/20 divide-y divide-glass-border/40">
            <button
              type="button"
              onClick={() => setConsolidate((v) => !v)}
              className="w-full flex items-center justify-between gap-4 px-4 py-3 text-left hover:bg-glass-hover/30 transition-colors cursor-pointer"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <Sparkles className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-foreground">
                    Consolidate &amp; deduplicate topics
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Merges overlapping topics across selected PDFs into crisp milestones
                  </p>
                </div>
              </div>
              <span
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 rounded-full border transition-colors",
                  consolidate
                    ? "bg-primary border-primary"
                    : "bg-muted border-glass-border",
                )}
              >
                <span
                  className={cn(
                    "inline-block h-4 w-4 rounded-full bg-white shadow transition-transform mt-[1px]",
                    consolidate ? "translate-x-4" : "translate-x-0.5",
                  )}
                />
              </span>
            </button>

            <button
              type="button"
              onClick={() => setReplaceExisting((v) => !v)}
              className="w-full flex items-center justify-between gap-4 px-4 py-3 text-left hover:bg-glass-hover/30 transition-colors cursor-pointer"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <RefreshCw className="h-4 w-4 text-accent shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-foreground">
                    Rebuild matched module order
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Replaces existing topics in PDF order while keeping your checkmarks
                  </p>
                </div>
              </div>
              <span
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 rounded-full border transition-colors",
                  replaceExisting
                    ? "bg-primary border-primary"
                    : "bg-muted border-glass-border",
                )}
              >
                <span
                  className={cn(
                    "inline-block h-4 w-4 rounded-full bg-white shadow transition-transform mt-[1px]",
                    replaceExisting ? "translate-x-4" : "translate-x-0.5",
                  )}
                />
              </span>
            </button>
          </div>

          <DialogFooter className="pt-2 border-t border-glass-border/50 flex items-center justify-between sm:justify-between gap-3">
            <span className="text-[11px] text-muted-foreground hidden sm:inline">
              Runs in background with fast syllabus compression
            </span>
            <div className="flex items-center gap-2 ml-auto">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="glow"
                size="sm"
                disabled={
                  selectedNoteIds.length === 0 ||
                  isRunning ||
                  (moduleMode === "lock" &&
                    lockedTarget === "CUSTOM" &&
                    !customModuleName.trim())
                }
              >
                <Wand2 className="h-3.5 w-3.5" />
                {isRunning
                  ? "Extraction Running..."
                  : selectedNoteIds.length > 1
                    ? `Extract ${selectedNoteIds.length} PDFs`
                    : "Start Extraction"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
