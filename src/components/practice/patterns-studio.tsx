"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import {
  ScanSearch,
  Sparkles,
  Trash2,
  Upload,
  Loader2,
  Eye,
  EyeOff,
  Square,
  RefreshCw,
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
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { useBackgroundAi } from "@/components/background-extraction-provider";
import { runLocalLlmChatRelay, type RelayChatMessage } from "@/lib/local-llm-relay";
import type { AiApiFormat } from "@/lib/ai-protocol";
import { readSseStream, safeReadJsonResponse } from "@/lib/sse-client";
import { postWithStreamOrRelay } from "@/lib/stream-or-relay-client";
import { PyqUploadDialog } from "./pyq-upload-dialog";
import type {
  PatternPracticeSet,
  QuestionArchetype,
  SamplePaper,
  Subject,
} from "./types";

export function PatternsStudio() {
  const { aiEnabled, loaded: aiStatusLoaded } = useAiStatus();
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [samplePapers, setSamplePapers] = useState<SamplePaper[]>([]);
  const [archetypes, setArchetypes] = useState<QuestionArchetype[]>([]);
  const [loading, setLoading] = useState(true);

  const [pyqOpen, setPyqOpen] = useState(false);
  const autoOpenedUploadRef = useRef(false);

  const [patSubjectId, setPatSubjectId] = useState("");
  const [patModuleFilter, setPatModuleFilter] = useState("ALL");
  const [patStyleFilter, setPatStyleFilter] = useState("ALL");
  const [selectedArchetypeIds, setSelectedArchetypeIds] = useState<string[]>(
    [],
  );
  const [extractingPatterns, setExtractingPatterns] = useState(false);
  const [generatingPractice, setGeneratingPractice] = useState(false);
  const [practiceCount, setPracticeCount] = useState(4);
  const [practiceDifficulty, setPracticeDifficulty] = useState<"SAME" | "HARDER">(
    "SAME",
  );
  const [activePracticeSet, setActivePracticeSet] =
    useState<PatternPracticeSet | null>(null);
  const [activePracticeSourceIds, setActivePracticeSourceIds] = useState<
    string[]
  >([]);
  const [practiceSolutionsOpen, setPracticeSolutionsOpen] = useState<
    Record<number, boolean>
  >({});

  const aiElapsed = useElapsedSeconds(extractingPatterns || generatingPractice);
  const { startAiTask, stopAiTask } = useBackgroundAi();

  const loadData = useCallback(async () => {
    try {
      const [sRes, pRes, aRes] = await Promise.all([
        fetch("/api/subjects"),
        fetch("/api/sample-papers"),
        fetch("/api/sample-papers/archetypes"),
      ]);
      if (sRes.ok) {
        const subs: Subject[] = (await sRes.json()).subjects || [];
        setSubjects(subs);
        if (subs.length > 0) {
          setPatSubjectId((prev) => prev || subs[0].id);
        }
      }
      if (pRes.ok) setSamplePapers((await pRes.json()).samplePapers || []);
      if (aRes.ok) setArchetypes((await aRes.json()).archetypes || []);
    } catch {
      toast.error("Failed to load question patterns studio");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    if (!autoOpenedUploadRef.current && typeof window !== "undefined") {
      const shouldUpload = new URLSearchParams(window.location.search).get(
        "upload",
      );
      if (shouldUpload === "1") {
        autoOpenedUploadRef.current = true;
        setTimeout(() => {
          if (active) setPyqOpen(true);
        }, 0);
      }
    }

    Promise.all([
      fetch("/api/subjects"),
      fetch("/api/sample-papers"),
      fetch("/api/sample-papers/archetypes"),
    ])
      .then(async ([sRes, pRes, aRes]) => {
        if (!active) return;
        if (sRes.ok) {
          const subs: Subject[] = (await sRes.json()).subjects || [];
          if (active) {
            setSubjects(subs);
            if (subs.length > 0) {
              setPatSubjectId((prev) => prev || subs[0].id);
            }
          }
        }
        if (pRes.ok && active) {
          setSamplePapers((await pRes.json()).samplePapers || []);
        }
        if (aRes.ok && active) {
          setArchetypes((await aRes.json()).archetypes || []);
        }
      })
      .catch(() => {
        if (active) toast.error("Failed to load question patterns studio");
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
      if (detail?.feature === "sample_paper_archetypes_extract") {
        loadData();
      }
    };
    window.addEventListener("ai-task-completed", onAiComplete);
    return () => window.removeEventListener("ai-task-completed", onAiComplete);
  }, [loadData]);

  async function handleExtractPatterns(replaceExisting = false) {
    if (!patSubjectId) {
      toast.error("Select a Subject first");
      return;
    }
    const subName =
      subjects.find((s) => s.id === patSubjectId)?.name || "Subject";
    setExtractingPatterns(true);
    try {
      await startAiTask({
        id: "extract-patterns",
        feature: "sample_paper_archetypes_extract",
        title: "PYQ Pattern Extractor",
        subtitle: `Scanning sample papers for ${subName}...`,
        actionLabel: "View Patterns",
        actionHref: "/practice/patterns",
        run: async (signal) => {
          const res = await fetch("/api/sample-papers/archetypes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal,
            body: JSON.stringify({
              action: "extract",
              subjectId: patSubjectId,
              replaceExisting,
              stream: true,
              allowBrowserRelay: true,
            }),
          });

          const ct = String(res.headers.get("content-type") || "").toLowerCase();
          if (res.ok && ct.includes("text/event-stream")) {
            let doneRes: {
              createdCount: number;
              mergedCount: number;
              papersAnalyzed: number;
            } | null = null;
            await readSseStream<
              Record<string, unknown>,
              {
                createdCount: number;
                mergedCount: number;
                papersAnalyzed: number;
              }
            >(res, {
              onDone: (d) => {
                doneRes = d;
              },
            });
            if (!doneRes) {
              throw new Error("Pattern extraction stream ended unexpectedly");
            }
            return doneRes;
          }

          const json = await safeReadJsonResponse<{
            relayExtract?: boolean;
            subjectId?: string;
            papersAnalyzed?: number;
            chunks?: Array<{
              samplePaperId: string;
              messages: RelayChatMessage[];
              aiConfig: {
                baseUrl: string;
                apiFormat?: AiApiFormat;
                model: string;
                contextWindow: number;
                timeoutSeconds: number;
                temperature: number;
              };
              relayRequest: {
                think?: boolean;
                temperature?: number;
                maxTokens?: number;
                jsonMode: boolean;
              };
            }>;
            createdCount?: number;
            mergedCount?: number;
            error?: string;
          }>(res);
          if (!res.ok) throw new Error(json.error || "Pattern extraction failed");

          if (json.relayExtract && Array.isArray(json.chunks)) {
            let createdCount = 0;
            let mergedCount = 0;
            for (const ch of json.chunks) {
              const relayRes = await runLocalLlmChatRelay({
                baseUrl: ch.aiConfig.baseUrl,
                apiFormat: ch.aiConfig.apiFormat,
                model: ch.aiConfig.model,
                contextWindow: ch.aiConfig.contextWindow,
                timeoutSeconds: ch.aiConfig.timeoutSeconds,
                messages: ch.messages,
                think: ch.relayRequest.think,
                temperature: ch.relayRequest.temperature ?? ch.aiConfig.temperature,
                maxTokens: ch.relayRequest.maxTokens,
                jsonMode: ch.relayRequest.jsonMode,
                signal,
                onToken: () => {},
              });
              const commitRes = await fetch("/api/sample-papers/archetypes", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                signal,
                body: JSON.stringify({
                  action: "commit_extract_chunk",
                  subjectId: json.subjectId || patSubjectId,
                  samplePaperId: ch.samplePaperId,
                  rawContent: relayRes.content,
                }),
              });
              const commitJson = await safeReadJsonResponse<{
                createdCount?: number;
                mergedCount?: number;
                error?: string;
              }>(commitRes);
              if (!commitRes.ok) {
                throw new Error(commitJson.error || "Failed to save extracted patterns");
              }
              createdCount += commitJson.createdCount || 0;
              mergedCount += commitJson.mergedCount || 0;
            }
            return {
              createdCount,
              mergedCount,
              papersAnalyzed: json.papersAnalyzed || 0,
            };
          }

          return {
            createdCount: json.createdCount || 0,
            mergedCount: json.mergedCount || 0,
            papersAnalyzed: json.papersAnalyzed || 0,
          };
        },
        onComplete: (res) => {
          toast.success(
            `Extracted ${res.createdCount} unique question type(s) (${res.mergedCount} repeated occurrences grouped) across ${res.papersAnalyzed} paper(s)!`,
          );
          loadData();
        },
      });
    } finally {
      setExtractingPatterns(false);
    }
  }

  async function handleGeneratePatternPractice(
    targetIds: string[],
    overrideDifficulty?: "SAME" | "HARDER",
  ) {
    if (!patSubjectId || targetIds.length === 0) return;
    setGeneratingPractice(true);
    setActivePracticeSourceIds(targetIds);
    const diff = overrideDifficulty || practiceDifficulty;
    try {
      const json = await postWithStreamOrRelay<{
        practiceSet: PatternPracticeSet;
      }>({
        url: "/api/sample-papers/archetypes",
        body: {
          action: "practice",
          subjectId: patSubjectId,
          archetypeIds: targetIds,
          count: practiceCount,
          difficulty: diff,
        },
      });
      setActivePracticeSet(json.practiceSet);
      setPracticeSolutionsOpen({});
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Failed to generate practice variations",
      );
    } finally {
      setGeneratingPractice(false);
    }
  }

  async function deleteArchetype(id: string) {
    await fetch(`/api/sample-papers/archetypes?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    setSelectedArchetypeIds((prev) => prev.filter((x) => x !== id));
    toast.success("Question pattern removed");
    loadData();
  }

  const selectedPatSubject = subjects.find((s) => s.id === patSubjectId);
  const patSamplePapers = samplePapers.filter(
    (p) => p.subjectId === patSubjectId,
  );
  const subjectArchetypes = useMemo(
    () => archetypes.filter((a) => !patSubjectId || a.subjectId === patSubjectId),
    [archetypes, patSubjectId],
  );
  const filteredArchetypes = useMemo(
    () =>
      subjectArchetypes.filter((a) => {
        if (patModuleFilter !== "ALL" && a.moduleId !== patModuleFilter)
          return false;
        if (patStyleFilter !== "ALL" && a.questionStyle !== patStyleFilter)
          return false;
        return true;
      }),
    [subjectArchetypes, patModuleFilter, patStyleFilter],
  );
  const patStyleBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    let total = 0;
    for (const a of subjectArchetypes) {
      counts.set(
        a.questionStyle,
        (counts.get(a.questionStyle) || 0) + a.frequency,
      );
      total += a.frequency;
    }
    if (total === 0) return [];
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([style, count]) => ({
        style,
        pct: Math.round((count / total) * 100),
      }));
  }, [subjectArchetypes]);

  if (aiStatusLoaded && !aiEnabled) {
    return (
      <div className="studio-shell max-w-xl mx-auto mt-10 p-8 text-center space-y-3">
        <ScanSearch className="h-9 w-9 text-muted-foreground mx-auto" />
        <h2 className="text-lg font-semibold">
          Question Patterns Studio Is Disabled
        </h2>
        <p className="text-sm text-muted-foreground">
          AI pattern extraction and variation generation are turned off in
          Settings.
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
        icon={ScanSearch}
        eyebrow="PYQ Archetype Intelligence"
        accentColor="violet"
        title={
          <>
            Question <span className="gradient-text">Patterns</span>
          </>
        }
        description="Deduplicate repeated PYQ question types into reusable archetypes and drill unlimited fresh numerical or conceptual variations."
        primaryAction={
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-9 text-xs shrink-0"
            onClick={() => setPyqOpen(true)}
          >
            <Upload className="h-3.5 w-3.5 text-primary" /> Upload PYQ
          </Button>
        }
        secondaryAction={
          <Badge variant="outline" className="font-mono tabular-nums text-xs">
            {subjectArchetypes.length} patterns · {patSamplePapers.length} PYQs
          </Badge>
        }
      />

      <div className="studio-shell p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          <div className="space-y-1.5 lg:col-span-4">
            <Label className="text-xs text-muted-foreground">Subject</Label>
            <Select
              value={patSubjectId}
              onValueChange={(v) => {
                setPatSubjectId(v);
                setPatModuleFilter("ALL");
                setSelectedArchetypeIds([]);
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

          <div className="space-y-1.5 lg:col-span-3">
            <Label className="text-xs text-muted-foreground">
              Module Filter
            </Label>
            <Select value={patModuleFilter} onValueChange={setPatModuleFilter}>
              <SelectTrigger className="h-9 bg-black/25 border-white/10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Modules</SelectItem>
                {(selectedPatSubject?.modules || []).map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5 lg:col-span-2">
            <Label className="text-xs text-muted-foreground">
              Style Filter
            </Label>
            <Select value={patStyleFilter} onValueChange={setPatStyleFilter}>
              <SelectTrigger className="h-9 bg-black/25 border-white/10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Styles</SelectItem>
                <SelectItem value="NUMERICAL">Numerical / Solving</SelectItem>
                <SelectItem value="DERIVATION">Derivation / Proof</SelectItem>
                <SelectItem value="APPLICATION">Word / Application</SelectItem>
                <SelectItem value="CONCEPTUAL">Conceptual</SelectItem>
                <SelectItem value="CODING">Coding</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="lg:col-span-3 flex items-center gap-2">
            <Button
              type="button"
              variant="glow"
              size="sm"
              className="flex-1 h-9"
              disabled={extractingPatterns || patSamplePapers.length === 0}
              onClick={() => handleExtractPatterns(false)}
            >
              {extractingPatterns ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Scanning ({aiElapsed}s)
                </>
              ) : (
                <>
                  <ScanSearch className="h-3.5 w-3.5" />
                  Extract Patterns ({patSamplePapers.length})
                </>
              )}
            </Button>
            {extractingPatterns && (
              <Button
                type="button"
                variant="destructive"
                size="icon"
                className="h-9 w-9 shrink-0"
                onClick={() => stopAiTask("extract-patterns")}
                title="Stop extraction"
              >
                <Square className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>

        {patStyleBreakdown.length > 0 && (
          <div className="flex items-center justify-between gap-3 flex-wrap pt-2 border-t border-white/[0.06] text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-medium text-muted-foreground">
                Detected Exam Pattern:
              </span>
              {patStyleBreakdown.map((item) => (
                <Badge
                  key={item.style}
                  variant="outline"
                  className="text-[10px] font-mono"
                >
                  {item.pct}% {item.style}
                </Badge>
              ))}
            </div>
            {subjectArchetypes.length > 0 && (
              <button
                type="button"
                disabled={extractingPatterns || patSamplePapers.length === 0}
                onClick={() => handleExtractPatterns(true)}
                className="text-[11px] text-muted-foreground hover:text-foreground underline cursor-pointer"
              >
                Re-scan &amp; Rebuild All
              </button>
            )}
          </div>
        )}
      </div>

      {selectedArchetypeIds.length > 0 && (
        <div className="studio-shell p-3.5 border-primary/40 bg-primary/10 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 text-xs">
            <Badge className="tabular-nums">
              {selectedArchetypeIds.length} selected
            </Badge>
            <span className="text-foreground font-medium">
              Generate fresh practice problems across selected patterns:
            </span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Select
              value={String(practiceCount)}
              onValueChange={(v) => setPracticeCount(Number(v))}
            >
              <SelectTrigger className="h-8 w-28 text-xs bg-black/25 border-white/10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="3">3 Problems</SelectItem>
                <SelectItem value="4">4 Problems</SelectItem>
                <SelectItem value="6">6 Problems</SelectItem>
                <SelectItem value="8">8 Problems</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={practiceDifficulty}
              onValueChange={(v) =>
                setPracticeDifficulty(v as "SAME" | "HARDER")
              }
            >
              <SelectTrigger className="h-8 w-32 text-xs bg-black/25 border-white/10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="SAME">Exam Level</SelectItem>
                <SelectItem value="HARDER">Harder / Twist</SelectItem>
              </SelectContent>
            </Select>
            <Button
              type="button"
              size="sm"
              variant="glow"
              className="h-8 text-xs"
              disabled={generatingPractice}
              onClick={() => handleGeneratePatternPractice(selectedArchetypeIds)}
            >
              {generatingPractice ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Generating ({aiElapsed}s)
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" /> Practice Selected
                </>
              )}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-8 text-xs"
              onClick={() => setSelectedArchetypeIds([])}
            >
              Clear
            </Button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-56 rounded-2xl shimmer" />
          ))}
        </div>
      ) : filteredArchetypes.length === 0 ? (
        <div className="studio-shell p-10 text-center space-y-2.5">
          <ScanSearch className="h-8 w-8 text-primary mx-auto opacity-80" />
          <p className="text-sm font-medium">
            {patSamplePapers.length === 0
              ? "No Sample / PYQ Papers uploaded for this subject yet"
              : "No question patterns extracted yet"}
          </p>
          <p className="text-xs text-muted-foreground max-w-md mx-auto leading-relaxed">
            {patSamplePapers.length === 0
              ? "Upload a sample paper or PYQ PDF for this subject, then extract unique question types so you can drill fresh variations with different numbers."
              : 'Click "Extract Patterns" above to deduplicate your sample paper(s) into reusable question archetypes.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredArchetypes.map((arch) => {
            const isSelected = selectedArchetypeIds.includes(arch.id);
            let tags: string[] = [];
            try {
              const parsedTags = JSON.parse(arch.topicTags);
              if (Array.isArray(parsedTags)) tags = parsedTags;
            } catch {
              tags = [];
            }
            return (
              <div
                key={arch.id}
                className={cn(
                  "studio-shell p-4 space-y-3 transition-colors border",
                  isSelected
                    ? "border-primary/60 bg-primary/[0.06]"
                    : "border-glass-border",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-0">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedArchetypeIds((prev) => [...prev, arch.id]);
                        } else {
                          setSelectedArchetypeIds((prev) =>
                            prev.filter((x) => x !== arch.id),
                          );
                        }
                      }}
                      className="mt-1 h-4 w-4 rounded border-white/20 bg-black/30 accent-primary cursor-pointer shrink-0"
                    />
                    <div className="min-w-0 space-y-1">
                      <h3 className="text-sm font-semibold text-foreground leading-snug">
                        {arch.title}
                      </h3>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Badge
                          variant="outline"
                          className="text-[10px] font-mono border-primary/40 text-primary"
                        >
                          {arch.questionStyle}
                        </Badge>
                        <Badge
                          variant="outline"
                          className="text-[10px] font-mono"
                        >
                          Appeared {arch.frequency}×
                        </Badge>
                        <Badge
                          variant="outline"
                          className="text-[10px] font-mono"
                        >
                          ~{arch.typicalMarks}M
                        </Badge>
                        {arch.module && (
                          <span className="text-[10px] text-accent truncate max-w-[160px]">
                            {arch.module.name}
                          </span>
                        )}
                      </div>
                    </div>
                  </label>

                  <button
                    type="button"
                    onClick={() => deleteArchetype(arch.id)}
                    className="text-muted-foreground hover:text-rose-400 cursor-pointer p-1 shrink-0"
                    title="Delete question pattern"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <p className="text-xs text-muted-foreground leading-relaxed">
                  {arch.cognitiveAction}
                </p>

                {tags.length > 0 && (
                  <div className="flex items-center gap-1 flex-wrap">
                    {tags.map((tag) => (
                      <span
                        key={tag}
                        className="text-[10px] px-2 py-0.5 rounded-md bg-white/[0.05] text-muted-foreground"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}

                <div className="rounded-lg border border-white/[0.06] bg-black/25 p-2.5 text-xs">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
                    PYQ Example
                  </p>
                  <div className="max-h-28 overflow-y-auto text-foreground/90">
                    <MarkdownRenderer content={arch.examplePrompt} />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[10px] text-muted-foreground truncate">
                    {arch.samplePaper?.title || "Sample Paper"}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2.5 text-xs gap-1.5 border-primary/35 text-primary hover:bg-primary/15"
                    disabled={generatingPractice}
                    onClick={() => handleGeneratePatternPractice([arch.id])}
                  >
                    {generatingPractice &&
                    activePracticeSourceIds.length === 1 &&
                    activePracticeSourceIds[0] === arch.id ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" />
                        {aiElapsed}s
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3 w-3" /> Practice New Values
                      </>
                    )}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <PyqUploadDialog
        open={pyqOpen}
        onOpenChange={setPyqOpen}
        subjects={subjects}
        defaultSubjectId={patSubjectId || "NONE"}
        onSaved={async () => {
          await loadData();
        }}
      />

      {/* Pattern Variation Practice Runner Modal */}
      <Dialog
        open={Boolean(activePracticeSet)}
        onOpenChange={(o) => {
          if (!o) setActivePracticeSet(null);
        }}
      >
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{activePracticeSet?.title}</DialogTitle>
            <DialogDescription>
              Fresh numerical/problem variations matching your PYQ question
              pattern — each question is immediately followed by its solution.
            </DialogDescription>
          </DialogHeader>

          {activePracticeSet && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap rounded-xl border border-glass-border bg-muted/35 p-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <Select
                    value={String(practiceCount)}
                    onValueChange={(v) => setPracticeCount(Number(v))}
                  >
                    <SelectTrigger className="h-8 w-28 text-xs bg-black/25 border-white/10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="3">3 Problems</SelectItem>
                      <SelectItem value="4">4 Problems</SelectItem>
                      <SelectItem value="6">6 Problems</SelectItem>
                      <SelectItem value="8">8 Problems</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select
                    value={practiceDifficulty}
                    onValueChange={(v) =>
                      setPracticeDifficulty(v as "SAME" | "HARDER")
                    }
                  >
                    <SelectTrigger className="h-8 w-32 text-xs bg-black/25 border-white/10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="SAME">Exam Level</SelectItem>
                      <SelectItem value="HARDER">Harder / Twist</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => {
                      const allShown = activePracticeSet.questions.every(
                        (_, i) => practiceSolutionsOpen[i],
                      );
                      if (allShown) {
                        setPracticeSolutionsOpen({});
                      } else {
                        const next: Record<number, boolean> = {};
                        activePracticeSet.questions.forEach((_, i) => {
                          next[i] = true;
                        });
                        setPracticeSolutionsOpen(next);
                      }
                    }}
                  >
                    {activePracticeSet.questions.every(
                      (_, i) => practiceSolutionsOpen[i],
                    ) ? (
                      <>
                        <EyeOff className="h-3.5 w-3.5" /> Hide All Solutions
                      </>
                    ) : (
                      <>
                        <Eye className="h-3.5 w-3.5" /> Show All Solutions
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="glow"
                    className="h-8 text-xs"
                    disabled={generatingPractice}
                    onClick={() =>
                      handleGeneratePatternPractice(activePracticeSourceIds)
                    }
                  >
                    {generatingPractice ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Generating ({aiElapsed}s)
                      </>
                    ) : (
                      <>
                        <RefreshCw className="h-3.5 w-3.5" /> New Values
                      </>
                    )}
                  </Button>
                </div>
              </div>

              <div className="space-y-4">
                {activePracticeSet.questions.map((q, idx) => {
                  const shown = Boolean(practiceSolutionsOpen[idx]);
                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-glass-border/70 bg-muted/30 p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 space-y-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-semibold text-primary">
                              Q{q.number}
                            </span>
                            {q.archetypeTitle && (
                              <span className="text-[11px] text-accent">
                                {q.archetypeTitle}
                              </span>
                            )}
                          </div>
                          <MarkdownRenderer content={q.question} />
                        </div>
                        <Badge variant="outline" className="shrink-0 tabular-nums">
                          {q.marks} Marks
                        </Badge>
                      </div>

                      <div className="flex justify-end">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs text-accent"
                          onClick={() =>
                            setPracticeSolutionsOpen((prev) => ({
                              ...prev,
                              [idx]: !shown,
                            }))
                          }
                        >
                          {shown ? (
                            <>
                              <EyeOff className="h-3.5 w-3.5" /> Hide Solution
                            </>
                          ) : (
                            <>
                              <Eye className="h-3.5 w-3.5" /> Show Solution
                            </>
                          )}
                        </Button>
                      </div>

                      {shown && (
                        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3.5 space-y-2">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                            Step-by-Step Solution (Q{q.number})
                          </p>
                          <MarkdownRenderer content={q.solution} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
