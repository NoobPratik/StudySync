"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  FileCheck2,
  Flame,
  GraduationCap,
  Layers,
  Network,
  Play,
  ScanSearch,
  Sparkles,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import {
  AnimatedNumber,
  SpotlightCard,
} from "@/components/ui/spatial-primitives";
import { useAiStatus } from "@/hooks/use-ai-status";
import { cn } from "@/lib/utils";
import type {
  FlashcardDeck,
  MindmapSummary,
  MockExam,
  QuestionArchetype,
  SamplePaper,
} from "@/components/practice/types";

function parseMindmapResponse(payload: unknown): MindmapSummary[] {
  if (!payload || typeof payload !== "object") return [];
  const obj = payload as Record<string, unknown>;
  const rawList = Array.isArray(obj.mindmaps)
    ? obj.mindmaps
    : Array.isArray(obj.maps)
      ? obj.maps
      : Array.isArray(payload)
        ? payload
        : [];

  return rawList
    .filter((item): item is Record<string, unknown> =>
      Boolean(item && typeof item === "object"),
    )
    .map((item, idx) => ({
      id: typeof item.id === "string" ? item.id : `mindmap-${idx}`,
      title:
        typeof item.title === "string" && item.title.trim()
          ? item.title
          : "Untitled Mindmap",
      subjectName:
        typeof item.subjectName === "string"
          ? item.subjectName
          : item.subject &&
              typeof item.subject === "object" &&
              typeof (item.subject as Record<string, unknown>).name === "string"
            ? ((item.subject as Record<string, unknown>).name as string)
            : null,
      nodeCount: typeof item.nodeCount === "number" ? item.nodeCount : undefined,
      updatedAt:
        typeof item.updatedAt === "string" ? item.updatedAt : undefined,
    }));
}

export default function PracticeHubPage() {
  const router = useRouter();
  const { aiEnabled, loaded: aiStatusLoaded } = useAiStatus();
  const [decks, setDecks] = useState<FlashcardDeck[]>([]);
  const [samplePapers, setSamplePapers] = useState<SamplePaper[]>([]);
  const [mockExams, setMockExams] = useState<MockExam[]>([]);
  const [archetypes, setArchetypes] = useState<QuestionArchetype[]>([]);
  const [mindmaps, setMindmaps] = useState<MindmapSummary[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(0);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const requestedTab = new URLSearchParams(window.location.search).get(
        "tab",
      );
      if (requestedTab === "patterns") {
        router.replace("/practice/patterns");
        return;
      }
      if (requestedTab === "exams" || requestedTab === "mock-exams") {
        router.replace("/practice/mock-exams");
        return;
      }
      if (requestedTab === "flashcards") {
        router.replace("/practice/flashcards");
        return;
      }
      if (requestedTab === "mindmap") {
        router.replace("/practice/mindmap");
        return;
      }
    }

    let active = true;
    Promise.allSettled([
      fetch("/api/flashcards"),
      fetch("/api/sample-papers"),
      fetch("/api/mock-exams"),
      fetch("/api/sample-papers/archetypes"),
      fetch("/api/ai/mindmap"),
    ])
      .then(async ([dRes, pRes, eRes, aRes, mRes]) => {
        if (!active) return;
        setNowMs(Date.now());
        if (dRes.status === "fulfilled" && dRes.value.ok) {
          setDecks(((await dRes.value.json()).decks || []) as FlashcardDeck[]);
        }
        if (pRes.status === "fulfilled" && pRes.value.ok) {
          setSamplePapers(
            ((await pRes.value.json()).samplePapers || []) as SamplePaper[],
          );
        }
        if (eRes.status === "fulfilled" && eRes.value.ok) {
          setMockExams(
            ((await eRes.value.json()).mockExams || []) as MockExam[],
          );
        }
        if (aRes.status === "fulfilled" && aRes.value.ok) {
          setArchetypes(
            ((await aRes.value.json()).archetypes ||
              []) as QuestionArchetype[],
          );
        }
        if (mRes.status === "fulfilled" && mRes.value.ok) {
          setMindmaps(parseMindmapResponse(await mRes.value.json()));
        } else {
          setMindmaps(null);
        }
      })
      .catch(() => {
        if (active) toast.error("Failed to load practice studio overview");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [router]);

  const metrics = useMemo(() => {
    let totalCards = 0;
    let dueCards = 0;
    let masteredCards = 0;
    let topDueDeck: FlashcardDeck | null = null;
    let topDueCount = 0;

    for (const d of decks) {
      let deckDue = 0;
      for (const c of d.cards) {
        totalCards += 1;
        if (c.repetitions >= 2) masteredCards += 1;
        if (nowMs > 0 && new Date(c.nextReviewAt).getTime() <= nowMs) {
          dueCards += 1;
          deckDue += 1;
        }
      }
      if (deckDue > topDueCount) {
        topDueCount = deckDue;
        topDueDeck = d;
      }
    }

    const scored = mockExams.filter((m) => m.score !== null && m.totalMarks > 0);
    const avgPct =
      scored.length > 0
        ? Math.round(
            scored.reduce(
              (acc, m) => acc + ((m.score || 0) / m.totalMarks) * 100,
              0,
            ) / scored.length,
          )
        : null;

    const topPatterns = [...archetypes]
      .sort((a, b) => b.frequency - a.frequency)
      .slice(0, 2);

    return {
      totalCards,
      dueCards,
      masteryPct:
        totalCards > 0 ? Math.round((masteredCards / totalCards) * 100) : 0,
      quickStudyDeck: topDueDeck || decks[0] || null,
      avgPct,
      latestExam: mockExams[0] || null,
      topPatterns,
    };
  }, [decks, mockExams, archetypes, nowMs]);

  if (aiStatusLoaded && !aiEnabled) {
    return (
      <div className="studio-shell max-w-xl mx-auto mt-10 p-8 text-center space-y-3">
        <Layers className="h-9 w-9 text-muted-foreground mx-auto" />
        <h2 className="text-lg font-semibold">Practice Studio Is Disabled</h2>
        <p className="text-sm text-muted-foreground">
          AI flashcard, pattern, mindmap, and mock exam tools are turned off in
          Settings.
        </p>
        <Button size="sm" variant="glow" asChild>
          <Link href="/settings">Enable AI in Settings</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={GraduationCap}
        eyebrow="Active Recall & Assessment"
        accentColor="emerald"
        title={
          <>
            Practice <span className="gradient-text">Studio</span>
          </>
        }
        description="Pick a focused study workspace — spaced-repetition flashcards, PYQ pattern drills, timed mock exams, or interactive concept mindmaps."
        primaryAction={
          metrics.quickStudyDeck ? (
            <Button size="sm" variant="glow" asChild>
              <Link
                href={`/practice/flashcards?study=${encodeURIComponent(metrics.quickStudyDeck.id)}`}
              >
                <Play className="h-3.5 w-3.5" />
                {metrics.dueCards > 0
                  ? `Review ${metrics.dueCards} Due`
                  : "Quick Study Deck"}
              </Link>
            </Button>
          ) : (
            <Button size="sm" variant="glow" asChild>
              <Link href="/practice/flashcards">
                <Sparkles className="h-3.5 w-3.5" /> Launch Flashcards
              </Link>
            </Button>
          )
        }
      />

      {/* Compact Overview Telemetry Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Link href="/practice/flashcards" className="block group">
          <SpotlightCard tilt className="px-4 py-3 h-full">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Due Flashcards
                </p>
                <p
                  className={cn(
                    "font-display text-xl font-bold tabular-nums mt-0.5",
                    metrics.dueCards > 0 ? "text-warning" : "text-emerald-400",
                  )}
                >
                  <AnimatedNumber value={metrics.dueCards} />
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                  {metrics.totalCards} cards across {decks.length} decks
                </p>
              </div>
              <Flame className="h-4 w-4 text-warning shrink-0 group-hover:scale-110 transition-transform" />
            </div>
          </SpotlightCard>
        </Link>

        <Link href="/practice/patterns" className="block group">
          <SpotlightCard tilt className="px-4 py-3 h-full">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Question Patterns
                </p>
                <p className="font-display text-xl font-bold tabular-nums mt-0.5">
                  <AnimatedNumber value={archetypes.length} />
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                  {samplePapers.length} uploaded PYQ papers
                </p>
              </div>
              <ScanSearch className="h-4 w-4 text-primary shrink-0 group-hover:scale-110 transition-transform" />
            </div>
          </SpotlightCard>
        </Link>

        <Link href="/practice/mock-exams" className="block group">
          <SpotlightCard tilt className="px-4 py-3 h-full">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Mock Exams
                </p>
                <p className="font-display text-xl font-bold tabular-nums mt-0.5">
                  <AnimatedNumber value={mockExams.length} />
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                  {metrics.avgPct !== null
                    ? `${metrics.avgPct}% average score`
                    : "Timed PYQ simulations"}
                </p>
              </div>
              <FileCheck2 className="h-4 w-4 text-success shrink-0 group-hover:scale-110 transition-transform" />
            </div>
          </SpotlightCard>
        </Link>

        <Link href="/practice/mindmap" className="block group">
          <SpotlightCard tilt className="px-4 py-3 h-full">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Concept Mindmaps
                </p>
                <p className="font-display text-xl font-bold tabular-nums mt-0.5">
                  {mindmaps !== null ? (
                    <AnimatedNumber value={mindmaps.length} />
                  ) : (
                    "Visual"
                  )}
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                  Interactive topic graphs
                </p>
              </div>
              <Network className="h-4 w-4 text-accent shrink-0 group-hover:scale-110 transition-transform" />
            </div>
          </SpotlightCard>
        </Link>
      </div>

      {/* 4 Focused Studio Workspace Cards */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-60 rounded-2xl shimmer" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* 1. Flashcards Workspace */}
          <SpotlightCard className="p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                    <Layers className="h-5 w-5 text-emerald-400" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-foreground">
                      Flashcards &amp; SRS
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Active-recall decks with SM-2 spaced repetition ratings.
                    </p>
                  </div>
                </div>
                <Badge
                  variant="outline"
                  className={cn(
                    "font-mono text-[11px] shrink-0",
                    metrics.dueCards > 0
                      ? "border-amber-500/40 text-amber-300"
                      : "border-emerald-500/40 text-emerald-400",
                  )}
                >
                  {metrics.dueCards > 0 ? `${metrics.dueCards} due` : "Caught up"}
                </Badge>
              </div>

              {decks.length > 0 ? (
                <div className="space-y-1.5">
                  {decks.slice(0, 2).map((d) => {
                    const due =
                      nowMs > 0
                        ? d.cards.filter(
                            (c) => new Date(c.nextReviewAt).getTime() <= nowMs,
                          ).length
                        : d.cards.length;
                    return (
                      <Link
                        key={d.id}
                        href={`/practice/flashcards?study=${encodeURIComponent(d.id)}`}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-xs hover:border-primary/40 hover:bg-white/[0.04] transition-colors"
                      >
                        <span className="truncate font-medium text-foreground">
                          {d.title}
                        </span>
                        <span className="text-[11px] font-mono text-muted-foreground shrink-0">
                          {d.cards.length} cards · {due} due
                        </span>
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-3 text-xs text-muted-foreground">
                  No decks yet — generate one directly from your subject PDFs.
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
              <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
                {decks.length} decks · {metrics.masteryPct}% mastered
              </span>
              <div className="flex items-center gap-2">
                {metrics.quickStudyDeck && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    asChild
                  >
                    <Link
                      href={`/practice/flashcards?study=${encodeURIComponent(metrics.quickStudyDeck.id)}`}
                    >
                      <Play className="h-3 w-3" /> Study
                    </Link>
                  </Button>
                )}
                <Button size="sm" variant="glow" className="h-8 text-xs" asChild>
                  <Link href="/practice/flashcards">
                    Open Studio <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </div>
            </div>
          </SpotlightCard>

          {/* 2. Question Patterns Workspace */}
          <SpotlightCard className="p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-10 w-10 rounded-xl bg-primary/15 border border-primary/30 flex items-center justify-center shrink-0">
                    <ScanSearch className="h-5 w-5 text-primary" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-foreground">
                      Question Patterns (PYQ)
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Deduplicate repeated exam archetypes and drill fresh values.
                    </p>
                  </div>
                </div>
                <Badge variant="outline" className="font-mono text-[11px] shrink-0">
                  {archetypes.length} patterns
                </Badge>
              </div>

              {metrics.topPatterns.length > 0 ? (
                <div className="space-y-1.5">
                  {metrics.topPatterns.map((arch) => (
                    <Link
                      key={arch.id}
                      href="/practice/patterns"
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-xs hover:border-primary/40 hover:bg-white/[0.04] transition-colors"
                    >
                      <span className="truncate font-medium text-foreground">
                        {arch.title}
                      </span>
                      <span className="text-[11px] font-mono text-primary shrink-0">
                        {arch.frequency}× · {arch.questionStyle}
                      </span>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-3 text-xs text-muted-foreground">
                  Upload a sample or PYQ paper to extract recurring question
                  types.
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
              <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
                {samplePapers.length} PYQ papers indexed
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs"
                  asChild
                >
                  <Link href="/practice/patterns?upload=1">
                    <Upload className="h-3 w-3" /> Upload PYQ
                  </Link>
                </Button>
                <Button size="sm" variant="glow" className="h-8 text-xs" asChild>
                  <Link href="/practice/patterns">
                    Open Studio <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </div>
            </div>
          </SpotlightCard>

          {/* 3. Mock Exams Workspace */}
          <SpotlightCard className="p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-10 w-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                    <FileCheck2 className="h-5 w-5 text-amber-400" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-foreground">
                      Mock Exams Runner
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      PYQ-calibrated timed papers with model answers &amp;
                      scoring.
                    </p>
                  </div>
                </div>
                <Badge variant="outline" className="font-mono text-[11px] shrink-0">
                  {mockExams.length} papers
                </Badge>
              </div>

              {mockExams.length > 0 ? (
                <div className="space-y-1.5">
                  {mockExams.slice(0, 2).map((exam) => (
                    <Link
                      key={exam.id}
                      href={`/practice/mock-exams?attempt=${encodeURIComponent(exam.id)}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-xs hover:border-primary/40 hover:bg-white/[0.04] transition-colors"
                    >
                      <span className="truncate font-medium text-foreground">
                        {exam.title}
                      </span>
                      <span className="text-[11px] font-mono text-muted-foreground shrink-0">
                        {exam.score !== null
                          ? `${exam.score}/${exam.totalMarks}`
                          : `${exam.totalMarks}M · ${exam.durationMinutes}m`}
                      </span>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-3 text-xs text-muted-foreground">
                  No mock papers yet — generate a timed paper matching your
                  university pattern.
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
              <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
                {metrics.avgPct !== null
                  ? `Avg score: ${metrics.avgPct}%`
                  : "Ready for timed attempt"}
              </span>
              <div className="flex items-center gap-2">
                {metrics.latestExam && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    asChild
                  >
                    <Link
                      href={`/practice/mock-exams?attempt=${encodeURIComponent(metrics.latestExam.id)}`}
                    >
                      <Play className="h-3 w-3" /> Attempt Latest
                    </Link>
                  </Button>
                )}
                <Button size="sm" variant="glow" className="h-8 text-xs" asChild>
                  <Link href="/practice/mock-exams">
                    Open Studio <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </div>
            </div>
          </SpotlightCard>

          {/* 4. Concept Mindmaps Workspace */}
          <SpotlightCard className="p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-10 w-10 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
                    <Network className="h-5 w-5 text-sky-400" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-foreground">
                      Concept Mindmaps
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Interactive node-graph concept maps with formulas, exam
                      tips &amp; Mermaid export.
                    </p>
                  </div>
                </div>
                <Badge variant="outline" className="font-mono text-[11px] shrink-0">
                  {mindmaps !== null ? `${mindmaps.length} saved` : "Visual Canvas"}
                </Badge>
              </div>

              {mindmaps && mindmaps.length > 0 ? (
                <div className="space-y-1.5">
                  {mindmaps.slice(0, 2).map((m) => (
                    <Link
                      key={m.id}
                      href="/practice/mindmap"
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-xs hover:border-primary/40 hover:bg-white/[0.04] transition-colors"
                    >
                      <span className="truncate font-medium text-foreground">
                        {m.title}
                      </span>
                      <span className="text-[11px] font-mono text-muted-foreground shrink-0">
                        {m.subjectName || "Mindmap"}
                      </span>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-3 text-xs text-muted-foreground">
                  Turn any Subject, Module, uploaded Note, or custom concept into
                  an interactive study graph.
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
              <span className="text-[11px] text-muted-foreground font-mono">
                Radial · Tree · Concept Flow
              </span>
              <Button size="sm" variant="glow" className="h-8 text-xs" asChild>
                <Link href="/practice/mindmap">
                  Open Studio <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>
          </SpotlightCard>
        </div>
      )}
    </div>
  );
}
