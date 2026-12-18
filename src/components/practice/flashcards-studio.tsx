"use client";

import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import Link from "next/link";
import {
  Layers,
  Sparkles,
  Trash2,
  RotateCw,
  Loader2,
  Square,
  ChevronLeft,
  ChevronRight,
  Play,
  Flame,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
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
} from "@/components/ui/dialog";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { useElapsedSeconds } from "@/hooks/use-elapsed-timer";
import { useAiStatus } from "@/hooks/use-ai-status";
import { cn, formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { useBackgroundAi } from "@/components/background-extraction-provider";
import { safeReadJsonResponse } from "@/lib/sse-client";
import type { FlashcardDeck, Subject } from "./types";

export function FlashcardsStudio() {
  const { aiEnabled, loaded: aiStatusLoaded } = useAiStatus();
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [decks, setDecks] = useState<FlashcardDeck[]>([]);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(0);

  // Flashcard generation form
  const fcAbortRef = useRef<AbortController | null>(null);
  const [fcSubjectId, setFcSubjectId] = useState("");
  const [fcModuleId, setFcModuleId] = useState("ALL");
  const [fcCount, setFcCount] = useState(10);
  const [generatingDeck, setGeneratingDeck] = useState(false);

  // Active flashcard study modal
  const [studyDeck, setStudyDeck] = useState<FlashcardDeck | null>(null);
  const [studyIdx, setStudyIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const autoOpenedStudyRef = useRef(false);

  const aiElapsed = useElapsedSeconds(generatingDeck);
  const { startAiTask, stopAiTask } = useBackgroundAi();

  const loadData = useCallback(async () => {
    try {
      const [sRes, dRes] = await Promise.all([
        fetch("/api/subjects"),
        fetch("/api/flashcards"),
      ]);
      setNowMs(Date.now());
      if (sRes.ok) {
        const subs: Subject[] = (await sRes.json()).subjects || [];
        setSubjects(subs);
        if (subs.length > 0) {
          setFcSubjectId((prev) => prev || subs[0].id);
        }
      }
      if (dRes.ok) {
        const loadedDecks: FlashcardDeck[] = (await dRes.json()).decks || [];
        setDecks(loadedDecks);
        if (!autoOpenedStudyRef.current && typeof window !== "undefined") {
          const studyId = new URLSearchParams(window.location.search).get("study");
          if (studyId) {
            const match = loadedDecks.find((d) => d.id === studyId);
            if (match && match.cards.length > 0) {
              autoOpenedStudyRef.current = true;
              setStudyDeck(match);
              setStudyIdx(0);
              setFlipped(false);
            }
          }
        }
      }
    } catch {
      toast.error("Failed to load flashcards studio");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/subjects"), fetch("/api/flashcards")])
      .then(async ([sRes, dRes]) => {
        if (!active) return;
        setNowMs(Date.now());
        if (sRes.ok) {
          const subs: Subject[] = (await sRes.json()).subjects || [];
          if (active) {
            setSubjects(subs);
            if (subs.length > 0) {
              setFcSubjectId((prev) => prev || subs[0].id);
            }
          }
        }
        if (dRes.ok && active) {
          const loadedDecks: FlashcardDeck[] = (await dRes.json()).decks || [];
          setDecks(loadedDecks);
          if (!autoOpenedStudyRef.current && typeof window !== "undefined") {
            const studyId = new URLSearchParams(window.location.search).get(
              "study",
            );
            if (studyId) {
              const match = loadedDecks.find((d) => d.id === studyId);
              if (match && match.cards.length > 0) {
                autoOpenedStudyRef.current = true;
                setStudyDeck(match);
                setStudyIdx(0);
                setFlipped(false);
              }
            }
          }
        }
      })
      .catch(() => {
        if (active) toast.error("Failed to load flashcards studio");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onAiComplete = (evt: Event) => {
      const detail = (evt as CustomEvent<{ feature?: string }>).detail;
      if (detail?.feature === "flashcards_generate") {
        loadData();
      }
    };
    window.addEventListener("ai-task-completed", onAiComplete);
    return () => window.removeEventListener("ai-task-completed", onAiComplete);
  }, [loadData]);

  async function handleGenerateDeck(e: React.FormEvent) {
    e.preventDefault();
    if (!fcSubjectId) {
      toast.error("Create/select a Subject first");
      return;
    }
    const subName =
      subjects.find((s) => s.id === fcSubjectId)?.name || "Subject";
    setGeneratingDeck(true);
    try {
      await startAiTask({
        id: "flashcards-gen",
        feature: "flashcards_generate",
        title: "Flashcard Deck Generator",
        subtitle: `Building ${fcCount} active-recall cards for ${subName}...`,
        actionLabel: "Study Deck",
        actionHref: "/practice/flashcards",
        run: async (signal) => {
          const res = await fetch("/api/flashcards", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal,
            body: JSON.stringify({
              subjectId: fcSubjectId,
              moduleId: fcModuleId === "ALL" ? null : fcModuleId,
              count: fcCount,
            }),
          });
          const json = await safeReadJsonResponse<{
            deck: FlashcardDeck;
            error?: string;
          }>(res);
          if (!res.ok) throw new Error(json.error || "Failed to generate deck");
          return json.deck as FlashcardDeck;
        },
        onComplete: (deck) => {
          toast.success(`Created "${deck.title}" (${deck.cards.length} cards)`);
          loadData();
        },
        onOpenResult: (deck) => {
          setStudyDeck(deck);
          setStudyIdx(0);
          setFlipped(false);
        },
      });
    } finally {
      setGeneratingDeck(false);
    }
  }

  function stopDeckGeneration() {
    stopAiTask("flashcards-gen");
    fcAbortRef.current?.abort();
  }

  const rateCard = useCallback(
    async (quality: "AGAIN" | "HARD" | "GOOD" | "EASY") => {
      if (!studyDeck) return;
      const current = studyDeck.cards[studyIdx];
      if (!current) return;

      try {
        const res = await fetch(`/api/flashcards/${current.id}/review`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ quality }),
        });
        if (!res.ok) throw new Error();
        const { card } = await safeReadJsonResponse<{ card: FlashcardDeck["cards"][number] }>(res);

        setStudyDeck((prev) =>
          prev
            ? {
                ...prev,
                cards: prev.cards.map((c) => (c.id === card.id ? card : c)),
              }
            : null,
        );
        setFlipped(false);
        if (studyIdx + 1 < studyDeck.cards.length) {
          setStudyIdx((i) => i + 1);
        } else {
          toast.success("Deck session complete!");
          setStudyDeck(null);
          loadData();
        }
      } catch {
        toast.error("Could not save card rating");
      }
    },
    [studyDeck, studyIdx, loadData],
  );

  useEffect(() => {
    if (!studyDeck) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.code === "Space" || e.key === "Enter") {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (flipped) {
        if (e.key === "1") rateCard("AGAIN");
        else if (e.key === "2") rateCard("HARD");
        else if (e.key === "3") rateCard("GOOD");
        else if (e.key === "4") rateCard("EASY");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [studyDeck, flipped, rateCard]);

  async function deleteDeck(deckId: string) {
    await fetch(`/api/flashcards?deckId=${encodeURIComponent(deckId)}`, {
      method: "DELETE",
    });
    toast.success("Deck deleted");
    loadData();
  }

  const metrics = useMemo(() => {
    let totalCards = 0;
    let dueCards = 0;
    for (const d of decks) {
      for (const c of d.cards) {
        totalCards += 1;
        if (nowMs > 0 && new Date(c.nextReviewAt).getTime() <= nowMs) {
          dueCards += 1;
        }
      }
    }
    return { totalCards, dueCards };
  }, [decks, nowMs]);

  const selectedFcSubject = subjects.find((s) => s.id === fcSubjectId);

  if (aiStatusLoaded && !aiEnabled) {
    return (
      <div className="studio-shell max-w-xl mx-auto mt-10 p-8 text-center space-y-3">
        <Layers className="h-9 w-9 text-muted-foreground mx-auto" />
        <h2 className="text-lg font-semibold">Flashcards Studio Is Disabled</h2>
        <p className="text-sm text-muted-foreground">
          AI flashcard generation is turned off in Settings.
        </p>
        <Button size="sm" variant="glow" asChild>
          <Link href="/settings">Enable AI in Settings</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Layers}
        eyebrow="Spaced Repetition & SRS"
        accentColor="emerald"
        title={
          <>
            Flashcards <span className="gradient-text">Studio</span>
          </>
        }
        description="Generate active-recall decks grounded in your syllabus and lecture PDFs, and review due cards with SM-2 spacing."
        primaryAction={
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="font-mono tabular-nums text-xs">
              {decks.length} decks · {metrics.totalCards} cards
            </Badge>
            <Badge
              variant="outline"
              className={cn(
                "font-mono tabular-nums text-xs gap-1",
                metrics.dueCards > 0
                  ? "border-amber-500/40 text-amber-300 bg-amber-500/10"
                  : "border-emerald-500/40 text-emerald-400 bg-emerald-500/10",
              )}
            >
              <Flame className="h-3 w-3" />
              {metrics.dueCards} due
            </Badge>
          </div>
        }
      />

      {/* Compact Generator Strip */}
      <div className="studio-shell p-4 sm:p-5">
        <form
          onSubmit={handleGenerateDeck}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3.5 items-end"
        >
          <div className="flex flex-col gap-1.5 lg:col-span-4">
            <Label className="text-xs text-muted-foreground">Subject</Label>
            <Select
              value={fcSubjectId}
              onValueChange={(v) => {
                setFcSubjectId(v);
                setFcModuleId("ALL");
              }}
            >
              <SelectTrigger className="h-9 bg-black/25 border-white/10">
                <SelectValue placeholder="Select subject" />
              </SelectTrigger>
              <SelectContent>
                {subjects.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5 lg:col-span-4">
            <Label className="text-xs text-muted-foreground">Module Scope</Label>
            <Select value={fcModuleId} onValueChange={setFcModuleId}>
              <SelectTrigger className="h-9 bg-black/25 border-white/10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">
                  All Modules (Prioritize Remaining)
                </SelectItem>
                {(selectedFcSubject?.modules || []).map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5 lg:col-span-2">
            <Label className="text-xs text-muted-foreground">Deck Size</Label>
            <Select
              value={String(fcCount)}
              onValueChange={(v) => setFcCount(Number(v))}
            >
              <SelectTrigger className="h-9 bg-black/25 border-white/10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="6">6 Cards</SelectItem>
                <SelectItem value="10">10 Cards</SelectItem>
                <SelectItem value="15">15 Cards</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="lg:col-span-2 flex items-center gap-2">
            <Button
              type="submit"
              variant="glow"
              size="sm"
              className="flex-1 h-9"
              disabled={generatingDeck}
            >
              {generatingDeck ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {aiElapsed}s
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" /> Generate
                </>
              )}
            </Button>
            {generatingDeck && (
              <Button
                type="button"
                variant="destructive"
                size="icon"
                className="h-9 w-9 shrink-0"
                onClick={stopDeckGeneration}
                title="Stop generation"
              >
                <Square className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </form>
      </div>

      {/* Flashcard Decks Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 rounded-2xl shimmer" />
          ))}
        </div>
      ) : decks.length === 0 ? (
        <div className="studio-shell p-12 text-center space-y-3">
          <div className="h-12 w-12 rounded-2xl bg-primary/15 border border-primary/30 flex items-center justify-center mx-auto">
            <Layers className="h-5 w-5 text-primary" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-semibold">No flashcard decks yet</h3>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto">
              Select a subject above to generate active-recall flashcards
              grounded in your lecture PDFs.
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {decks.map((deck) => {
            const dueCount =
              nowMs > 0
                ? deck.cards.filter(
                    (c) => new Date(c.nextReviewAt).getTime() <= nowMs,
                  ).length
                : deck.cards.length;
            const masteredCount = deck.cards.filter(
              (c) => c.repetitions >= 2,
            ).length;
            const masteryPct =
              deck.cards.length > 0
                ? Math.round((masteredCount / deck.cards.length) * 100)
                : 0;

            return (
              <div
                key={deck.id}
                className="studio-shell overflow-hidden flex flex-col justify-between border-l-4"
                style={{ borderLeftColor: deck.subject?.color || "#7C3AED" }}
              >
                <div className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground truncate block">
                        {deck.subject?.name || "General"}
                      </span>
                      <h3 className="text-sm font-semibold text-foreground truncate mt-0.5">
                        {deck.title}
                      </h3>
                    </div>

                    <button
                      type="button"
                      onClick={() => deleteDeck(deck.id)}
                      className="text-muted-foreground hover:text-rose-400 p-1 cursor-pointer shrink-0"
                      title="Delete deck"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] tabular-nums">
                      <span className="text-muted-foreground">
                        {deck.cards.length} cards · {masteryPct}% mastered
                      </span>
                      <span
                        className={cn(
                          "font-mono font-medium",
                          dueCount > 0 ? "text-amber-300" : "text-emerald-400",
                        )}
                      >
                        {dueCount > 0 ? `${dueCount} due` : "Caught up"}
                      </span>
                    </div>
                    <div className="h-1 rounded-full bg-white/[0.07] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${masteryPct}%`,
                          backgroundColor: deck.subject?.color || "#10B981",
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div className="px-4 py-2.5 border-t border-white/[0.06] bg-white/[0.02] flex items-center justify-between">
                  <span className="text-[10px] text-muted-foreground tabular-nums">
                    Created {formatDate(deck.createdAt)}
                  </span>
                  <Button
                    size="sm"
                    variant={dueCount > 0 ? "glow" : "outline"}
                    className="h-7 px-3 text-xs"
                    disabled={deck.cards.length === 0}
                    onClick={() => {
                      setStudyDeck(deck);
                      setStudyIdx(0);
                      setFlipped(false);
                    }}
                  >
                    <Play className="h-3 w-3" /> Study
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Flashcard Study Runner Modal */}
      <Dialog
        open={Boolean(studyDeck)}
        onOpenChange={(o) => !o && setStudyDeck(null)}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between pr-6">
              <span className="truncate">{studyDeck?.title}</span>
              <Badge variant="outline" className="tabular-nums">
                {studyIdx + 1} / {studyDeck?.cards.length}
              </Badge>
            </DialogTitle>
            <DialogDescription>
              Space / Enter flips · Keys 1–4 rate recall · or click card to flip
            </DialogDescription>
          </DialogHeader>

          {studyDeck && studyDeck.cards[studyIdx] && (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="h-7 w-7 shrink-0"
                  disabled={studyIdx === 0}
                  onClick={() => {
                    setFlipped(false);
                    setStudyIdx((i) => Math.max(0, i - 1));
                  }}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>
                <div className="h-1.5 flex-1 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-primary to-accent transition-all duration-300"
                    style={{
                      width: `${((studyIdx + 1) / Math.max(1, studyDeck.cards.length)) * 100}%`,
                    }}
                  />
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="h-7 w-7 shrink-0"
                  disabled={studyIdx + 1 >= studyDeck.cards.length}
                  onClick={() => {
                    setFlipped(false);
                    setStudyIdx((i) =>
                      Math.min(studyDeck.cards.length - 1, i + 1),
                    );
                  }}
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>

              <div className="relative">
                {/* 3D Depth Stack Layers */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-4 -bottom-2.5 h-8 rounded-2xl border border-glass-border bg-card/55"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-8 -bottom-4 h-6 rounded-2xl border border-glass-border/70 bg-card/35"
                />
                <div className="perspective-1200 h-[290px] sm:h-[310px] w-full relative z-10">
                  <div
                    onClick={() => setFlipped((f) => !f)}
                    className={cn(
                      "relative h-full w-full preserve-3d cursor-pointer",
                      flipped && "rotate-y-180",
                    )}
                  >
                    <div className="absolute inset-0 backface-hidden rounded-2xl border border-primary/45 bg-card/95 p-5 sm:p-6 flex flex-col justify-between shadow-[0_20px_50px_-16px_rgba(0,0,0,0.6),inset_0_1px_0_var(--ss-specular)]">
                      <div className="flex items-center justify-between text-xs text-muted-foreground gap-2 shrink-0">
                        <Badge
                          variant="outline"
                          className="border-primary/40 text-primary"
                        >
                          Question Prompt
                        </Badge>
                        {studyDeck.cards[studyIdx].topicTag && (
                          <span className="text-accent truncate max-w-[60%]">
                            {studyDeck.cards[studyIdx].topicTag}
                          </span>
                        )}
                      </div>

                      <div className="flex-1 overflow-y-auto my-3 pr-1 flex items-center">
                        <div className="w-full text-base">
                          <MarkdownRenderer
                            content={studyDeck.cards[studyIdx].front}
                          />
                        </div>
                      </div>

                      <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 justify-end shrink-0">
                        <RotateCw className="h-3 w-3" /> Click card or press
                        Space to reveal answer
                      </p>
                    </div>

                    <div className="absolute inset-0 backface-hidden rotate-y-180 rounded-2xl border border-success/50 bg-card/98 p-5 sm:p-6 flex flex-col justify-between shadow-[0_20px_50px_-16px_rgba(0,0,0,0.6),inset_0_1px_0_var(--ss-specular)]">
                      <div className="flex items-center justify-between text-xs text-muted-foreground gap-2 shrink-0">
                        <Badge variant="success">
                          Answer &amp; Key Formula
                        </Badge>
                        {studyDeck.cards[studyIdx].topicTag && (
                          <span className="text-success truncate max-w-[60%]">
                            {studyDeck.cards[studyIdx].topicTag}
                          </span>
                        )}
                      </div>

                      <div className="flex-1 overflow-y-auto my-3 pr-1">
                        <MarkdownRenderer
                          content={studyDeck.cards[studyIdx].back}
                        />
                      </div>

                      <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 justify-end shrink-0">
                        <RotateCw className="h-3 w-3" /> Rate recall below (or
                        press 1–4)
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="min-h-[54px] flex items-center">
                {flipped ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full">
                    <button
                      type="button"
                      onClick={() => rateCard("AGAIN")}
                      className="rounded-xl border border-destructive/40 bg-destructive/15 hover:bg-destructive/25 px-2.5 py-2 text-center transition-colors cursor-pointer"
                    >
                      <span className="block text-xs font-semibold text-red-300">
                        1 · Forgot
                      </span>
                      <span className="block text-[10px] text-red-300/75">
                        Reset · 10m
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => rateCard("HARD")}
                      className="rounded-xl border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 px-2.5 py-2 text-center transition-colors cursor-pointer"
                    >
                      <span className="block text-xs font-semibold text-amber-300">
                        2 · Shaky
                      </span>
                      <span className="block text-[10px] text-amber-300/75">
                        Review · 1d
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => rateCard("GOOD")}
                      className="rounded-xl border border-primary/50 bg-primary/20 hover:bg-primary/30 px-2.5 py-2 text-center transition-colors cursor-pointer"
                    >
                      <span className="block text-xs font-semibold text-accent">
                        3 · Got It
                      </span>
                      <span className="block text-[10px] text-accent/80">
                        Normal · 3–6d
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => rateCard("EASY")}
                      className="rounded-xl border border-emerald-500/45 bg-emerald-500/15 hover:bg-emerald-500/25 px-2.5 py-2 text-center transition-colors cursor-pointer"
                    >
                      <span className="block text-xs font-semibold text-emerald-300">
                        4 · Mastered
                      </span>
                      <span className="block text-[10px] text-emerald-300/75">
                        Push far
                      </span>
                    </button>
                  </div>
                ) : (
                  <Button
                    className="w-full h-11"
                    variant="glow"
                    onClick={() => setFlipped(true)}
                  >
                    <RotateCw className="h-4 w-4" /> Flip Card &amp; Check
                    Answer
                  </Button>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
