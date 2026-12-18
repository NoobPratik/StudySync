"use client";

import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import Link from "next/link";
import {
  FileCheck2,
  Sparkles,
  Plus,
  Trash2,
  Upload,
  Loader2,
  Clock,
  Eye,
  EyeOff,
  CheckCircle2,
  Square,
  Copy,
  Check,
  Trophy,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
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
import { safeReadJsonResponse } from "@/lib/sse-client";
import { postWithStreamOrRelay } from "@/lib/stream-or-relay-client";
import { useElapsedSeconds } from "@/hooks/use-elapsed-timer";
import { useAiStatus } from "@/hooks/use-ai-status";
import { formatDuration } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { useBackgroundAi } from "@/components/background-extraction-provider";
import { PyqUploadDialog } from "./pyq-upload-dialog";
import type {
  MockExam,
  ParsedExamContent,
  SamplePaper,
  Subject,
} from "./types";

export function MockExamsStudio() {
  const { aiEnabled, loaded: aiStatusLoaded } = useAiStatus();
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [samplePapers, setSamplePapers] = useState<SamplePaper[]>([]);
  const [mockExams, setMockExams] = useState<MockExam[]>([]);
  const [loading, setLoading] = useState(true);

  const [pyqOpen, setPyqOpen] = useState(false);

  // Mock Exam generator form
  const exAbortRef = useRef<AbortController | null>(null);
  const [exSubjectId, setExSubjectId] = useState("");
  const [exModuleId, setExModuleId] = useState("ALL");
  const [exSampleId, setExSampleId] = useState("NONE");
  const [exMarks, setExMarks] = useState(50);
  const [exDuration, setExDuration] = useState(90);
  const [exInstructions, setExInstructions] = useState("");
  const [generatingExam, setGeneratingExam] = useState(false);

  // Active Mock Exam Runner
  const [activeExam, setActiveExam] = useState<MockExam | null>(null);
  const [revealedAnswers, setRevealedAnswers] = useState<
    Record<string, boolean>
  >({});
  const [examSecondsLeft, setExamSecondsLeft] = useState(0);
  const [examRunning, setExamRunning] = useState(false);
  const [scoreInput, setScoreInput] = useState("");
  const [copiedPaper, setCopiedPaper] = useState(false);
  const autoOpenedExamRef = useRef(false);

  const aiElapsed = useElapsedSeconds(generatingExam);
  const { startAiTask, stopAiTask } = useBackgroundAi();

  const openExamRunner = useCallback((exam: MockExam) => {
    setActiveExam(exam);
    setRevealedAnswers({});
    setExamSecondsLeft(exam.durationMinutes * 60);
    setExamRunning(false);
    setScoreInput(exam.score !== null ? String(exam.score) : "");
    setCopiedPaper(false);
  }, []);

  const loadData = useCallback(async () => {
    try {
      const [sRes, pRes, eRes] = await Promise.all([
        fetch("/api/subjects"),
        fetch("/api/sample-papers"),
        fetch("/api/mock-exams"),
      ]);
      if (sRes.ok) {
        const subs: Subject[] =
          (await safeReadJsonResponse<{ subjects?: Subject[] }>(sRes)).subjects || [];
        setSubjects(subs);
        if (subs.length > 0) {
          setExSubjectId((prev) => prev || subs[0].id);
        }
      }
      if (pRes.ok) {
        setSamplePapers(
          (await safeReadJsonResponse<{ samplePapers?: SamplePaper[] }>(pRes))
            .samplePapers || [],
        );
      }
      if (eRes.ok) {
        const exams: MockExam[] =
          (await safeReadJsonResponse<{ mockExams?: MockExam[] }>(eRes)).mockExams || [];
        setMockExams(exams);
        if (!autoOpenedExamRef.current && typeof window !== "undefined") {
          const attemptId = new URLSearchParams(window.location.search).get(
            "attempt",
          );
          if (attemptId) {
            const match = exams.find((m) => m.id === attemptId);
            if (match) {
              autoOpenedExamRef.current = true;
              openExamRunner(match);
            }
          }
        }
      }
    } catch {
      toast.error("Failed to load mock exams studio");
    } finally {
      setLoading(false);
    }
  }, [openExamRunner]);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/subjects"),
      fetch("/api/sample-papers"),
      fetch("/api/mock-exams"),
    ])
      .then(async ([sRes, pRes, eRes]) => {
        if (!active) return;
        if (sRes.ok) {
          const subs: Subject[] =
            (await safeReadJsonResponse<{ subjects?: Subject[] }>(sRes)).subjects || [];
          if (active) {
            setSubjects(subs);
            if (subs.length > 0) {
              setExSubjectId((prev) => prev || subs[0].id);
            }
          }
        }
        if (pRes.ok && active) {
          setSamplePapers(
            (await safeReadJsonResponse<{ samplePapers?: SamplePaper[] }>(pRes))
              .samplePapers || [],
          );
        }
        if (eRes.ok && active) {
          const exams: MockExam[] =
            (await safeReadJsonResponse<{ mockExams?: MockExam[] }>(eRes)).mockExams || [];
          setMockExams(exams);
          if (!autoOpenedExamRef.current && typeof window !== "undefined") {
            const attemptId = new URLSearchParams(window.location.search).get(
              "attempt",
            );
            if (attemptId) {
              const match = exams.find((m) => m.id === attemptId);
              if (match) {
                autoOpenedExamRef.current = true;
                openExamRunner(match);
              }
            }
          }
        }
      })
      .catch(() => {
        if (active) toast.error("Failed to load mock exams studio");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [openExamRunner]);

  useEffect(() => {
    if (!examRunning) return;
    const id = setInterval(() => {
      setExamSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(id);
          setExamRunning(false);
          toast.info("Mock exam time finished!");
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [examRunning]);

  useEffect(() => {
    const onAiComplete = (evt: Event) => {
      const detail = (evt as CustomEvent<{ feature?: string }>).detail;
      if (detail?.feature === "mock_exam_generate") {
        loadData();
      }
    };
    window.addEventListener("ai-task-completed", onAiComplete);
    return () => window.removeEventListener("ai-task-completed", onAiComplete);
  }, [loadData]);

  async function deleteSamplePaper(id: string) {
    await fetch(`/api/sample-papers?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    toast.success("Sample paper deleted");
    loadData();
  }

  async function handleGenerateExam(e: React.FormEvent) {
    e.preventDefault();
    if (!exSubjectId) {
      toast.error("Select a Subject first");
      return;
    }
    const subName =
      subjects.find((s) => s.id === exSubjectId)?.name || "Subject";
    setGeneratingExam(true);
    try {
      await startAiTask({
        id: "mock-exam-gen",
        feature: "mock_exam_generate",
        title: "PYQ Mock Exam Setter",
        subtitle: `Crafting ${exMarks}-mark paper for ${subName}...`,
        actionLabel: "Open Paper",
        actionHref: "/practice/mock-exams",
        run: async (signal) => {
          const json = await postWithStreamOrRelay<{ mockExam: MockExam }>({
            url: "/api/mock-exams",
            signal,
            body: {
              subjectId: exSubjectId,
              moduleId: exModuleId === "ALL" ? null : exModuleId,
              samplePaperId: exSampleId === "NONE" ? null : exSampleId,
              totalMarks: Number(exMarks) || 50,
              durationMinutes: Number(exDuration) || 90,
              focusInstructions: exInstructions.trim() || undefined,
            },
          });
          return json.mockExam as MockExam;
        },
        onComplete: (exam) => {
          toast.success("Mock Exam generated!");
          openExamRunner(exam);
          loadData();
        },
        onOpenResult: (exam) => {
          openExamRunner(exam);
        },
      });
    } finally {
      setGeneratingExam(false);
    }
  }

  function stopExamGeneration() {
    stopAiTask("mock-exam-gen");
    exAbortRef.current?.abort();
  }

  async function saveExamScore() {
    if (!activeExam) return;
    const score = Number(scoreInput);
    if (isNaN(score) || score < 0) return;
    const res = await fetch("/api/mock-exams", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: activeExam.id, score }),
    });
    if (res.ok) {
      toast.success("Score recorded!");
      loadData();
    }
  }

  async function deleteMockExam(id: string) {
    await fetch(`/api/mock-exams?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    toast.success("Mock exam deleted");
    loadData();
  }

  const avgPct = useMemo(() => {
    const scored = mockExams.filter((m) => m.score !== null && m.totalMarks > 0);
    if (scored.length === 0) return null;
    return Math.round(
      scored.reduce(
        (acc, m) => acc + ((m.score || 0) / m.totalMarks) * 100,
        0,
      ) / scored.length,
    );
  }, [mockExams]);

  const selectedExSubject = subjects.find((s) => s.id === exSubjectId);
  const matchingSamplePapers = samplePapers.filter(
    (p) => !p.subjectId || p.subjectId === exSubjectId,
  );

  let activeParsedExam: ParsedExamContent | null = null;
  if (activeExam) {
    try {
      activeParsedExam = JSON.parse(activeExam.examContent);
    } catch {
      activeParsedExam = null;
    }
  }

  const allQuestionsRevealed =
    Boolean(activeParsedExam) &&
    activeParsedExam!.sections.every((sec, sIdx) =>
      sec.questions.every((_, qIdx) =>
        Boolean(revealedAnswers[`${sIdx}-${qIdx}`]),
      ),
    );

  function toggleAllExamAnswers() {
    if (!activeParsedExam) return;
    if (allQuestionsRevealed) {
      setRevealedAnswers({});
      return;
    }
    const next: Record<string, boolean> = {};
    activeParsedExam.sections.forEach((sec, sIdx) => {
      sec.questions.forEach((_, qIdx) => {
        next[`${sIdx}-${qIdx}`] = true;
      });
    });
    setRevealedAnswers(next);
  }

  async function copyExamPaper() {
    if (!activeExam || !activeParsedExam) return;
    const lines: string[] = [
      `# ${activeExam.title}`,
      `${activeExam.totalMarks} Marks | ${activeExam.durationMinutes} Minutes`,
      "",
    ];
    for (const [sIdx, sec] of activeParsedExam.sections.entries()) {
      lines.push(`## ${sec.title}`);
      if (sec.instructions) lines.push(sec.instructions);
      lines.push("");
      for (const [qIdx, q] of sec.questions.entries()) {
        lines.push(`**Q${q.number}** (${q.marks} Marks): ${q.question}`);
        if (allQuestionsRevealed || revealedAnswers[`${sIdx}-${qIdx}`]) {
          lines.push(`> Model Answer: ${q.modelAnswer}`);
        }
        lines.push("");
      }
    }
    await navigator.clipboard.writeText(lines.join("\n"));
    setCopiedPaper(true);
    toast.success("Exam paper copied to clipboard");
    setTimeout(() => setCopiedPaper(false), 2000);
  }

  if (aiStatusLoaded && !aiEnabled) {
    return (
      <div className="studio-shell max-w-xl mx-auto mt-10 p-8 text-center space-y-3">
        <FileCheck2 className="h-9 w-9 text-muted-foreground mx-auto" />
        <h2 className="text-lg font-semibold">Mock Exams Studio Is Disabled</h2>
        <p className="text-sm text-muted-foreground">
          AI mock exam generation is turned off in Settings.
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
        icon={FileCheck2}
        eyebrow="Timed Assessment"
        accentColor="amber"
        title={
          <>
            Mock <span className="gradient-text">Exams</span>
          </>
        }
        description="Craft university-style timed papers calibrated to your PYQ sections, mark weights, and uploaded notes."
        secondaryAction={
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="font-mono tabular-nums text-xs">
              {mockExams.length} papers
            </Badge>
            <Badge
              variant="outline"
              className="font-mono tabular-nums text-xs gap-1"
            >
              <Trophy className="h-3 w-3 text-secondary" />
              {avgPct !== null ? `${avgPct}% avg` : "No scores yet"}
            </Badge>
          </div>
        }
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
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left 7 Cols: Mock Exam Setter */}
        <div className="studio-shell lg:col-span-7 p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold">
              PYQ-Calibrated Paper Generator
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Matches university question structure, section split, and mark
              weights.
            </p>
          </div>

          <form onSubmit={handleGenerateExam} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Subject</Label>
                <Select
                  value={exSubjectId}
                  onValueChange={(v) => {
                    setExSubjectId(v);
                    setExModuleId("ALL");
                    setExSampleId("NONE");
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

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Module Scope
                </Label>
                <Select value={exModuleId} onValueChange={setExModuleId}>
                  <SelectTrigger className="h-9 bg-black/25 border-white/10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All Modules</SelectItem>
                    {(selectedExSubject?.modules || []).map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  PYQ Template
                </Label>
                <Select value={exSampleId} onValueChange={setExSampleId}>
                  <SelectTrigger className="h-9 bg-black/25 border-white/10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">Standard Pattern</SelectItem>
                    {matchingSamplePapers.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Total Marks
                </Label>
                <Input
                  type="number"
                  min={10}
                  max={200}
                  value={exMarks}
                  onChange={(e) => setExMarks(Number(e.target.value))}
                  className="h-9 bg-black/25 border-white/10 tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">
                  Duration (min)
                </Label>
                <Input
                  type="number"
                  min={15}
                  max={240}
                  value={exDuration}
                  onChange={(e) => setExDuration(Number(e.target.value))}
                  className="h-9 bg-black/25 border-white/10 tabular-nums"
                />
              </div>
              <div className="space-y-1.5 col-span-2 sm:col-span-1">
                <Label className="text-xs text-muted-foreground">
                  Focus (optional)
                </Label>
                <Input
                  placeholder="e.g. Numericals & proofs"
                  value={exInstructions}
                  onChange={(e) => setExInstructions(e.target.value)}
                  className="h-9 bg-black/25 border-white/10"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <Button
                type="submit"
                variant="glow"
                size="sm"
                className="h-9"
                disabled={generatingExam}
              >
                {generatingExam ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Crafting Paper ({aiElapsed}s)
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" /> Generate Mock Paper
                  </>
                )}
              </Button>
              {generatingExam && (
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  className="h-9"
                  onClick={stopExamGeneration}
                >
                  <Square className="h-3.5 w-3.5" /> Stop
                </Button>
              )}
            </div>
          </form>
        </div>

        {/* Right 5 Cols: Saved PYQ Reference Vault */}
        <div className="studio-shell lg:col-span-5 overflow-hidden">
          <div className="px-4 py-3 border-b border-white/[0.06] bg-white/[0.02] flex items-center justify-between">
            <span className="text-xs font-semibold">Saved PYQ Papers</span>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 text-xs text-primary"
              onClick={() => setPyqOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </Button>
          </div>

          {samplePapers.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground leading-relaxed">
              Upload previous year question papers (PDF/DOCX/TXT) so the mock
              setter replicates exact section marks.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06] max-h-[260px] overflow-y-auto">
              {samplePapers.map((p) => (
                <div
                  key={p.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-white/[0.02]"
                >
                  <div className="min-w-0">
                    <p className="font-medium truncate text-foreground">
                      {p.title}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {p.subject?.name || "General"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteSamplePaper(p.id)}
                    className="text-muted-foreground hover:text-rose-400 cursor-pointer shrink-0 p-1"
                    aria-label="Delete PYQ paper"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Generated Mock Exam Archive Table */}
      <section className="studio-shell overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/[0.06] bg-white/[0.02] flex items-center justify-between">
          <h2 className="text-sm font-semibold">Generated Mock Exams</h2>
          <span className="text-xs font-mono tabular-nums text-muted-foreground">
            {mockExams.length} papers
          </span>
        </div>

        {loading ? (
          <div className="p-4 space-y-2.5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 rounded-xl shimmer" />
            ))}
          </div>
        ) : mockExams.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm text-muted-foreground">
              No mock papers generated yet.
            </p>
            <p className="text-xs text-muted-foreground">
              Use the paper generator above to practice with timed
              university-style questions.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {mockExams.map((exam) => (
              <div
                key={exam.id}
                className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-foreground truncate">
                    {exam.title}
                  </p>
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-0.5 flex-wrap">
                    <span>{exam.subject?.name || "General"}</span>
                    <span>·</span>
                    <span className="font-mono tabular-nums">
                      {exam.totalMarks} marks · {exam.durationMinutes}m
                    </span>
                    {exam.samplePaper && (
                      <>
                        <span>·</span>
                        <span className="text-accent truncate">
                          PYQ: {exam.samplePaper.title}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  {exam.score !== null && (
                    <Badge
                      variant="success"
                      className="font-mono tabular-nums text-[11px]"
                    >
                      {exam.score}/{exam.totalMarks}
                    </Badge>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => openExamRunner(exam)}
                  >
                    Attempt Paper
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 text-muted-foreground hover:text-rose-400"
                    onClick={() => deleteMockExam(exam.id)}
                    title="Delete mock exam"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <PyqUploadDialog
        open={pyqOpen}
        onOpenChange={setPyqOpen}
        subjects={subjects}
        defaultSubjectId={exSubjectId || "NONE"}
        onSaved={async (samplePaperId) => {
          await loadData();
          if (samplePaperId) setExSampleId(samplePaperId);
        }}
      />

      {/* Mock Exam Paper Viewer / Runner */}
      <Dialog
        open={Boolean(activeExam)}
        onOpenChange={(o) => {
          if (!o) {
            setActiveExam(null);
            setExamRunning(false);
          }
        }}
      >
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{activeExam?.title}</DialogTitle>
            <DialogDescription>
              {activeExam?.totalMarks} Marks • {activeExam?.durationMinutes}{" "}
              Minutes
              {activeParsedExam?.patternNotes
                ? ` — ${activeParsedExam.patternNotes}`
                : ""}
            </DialogDescription>
          </DialogHeader>

          {activeExam && activeParsedExam && (
            <div className="space-y-5">
              <div className="flex flex-col gap-3 rounded-xl border border-glass-border bg-muted/35 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-primary" />
                    <span className="font-mono font-bold tabular-nums text-base">
                      {formatDuration(examSecondsLeft)}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs"
                      onClick={() => setExamRunning(!examRunning)}
                    >
                      {examRunning ? "Pause" : "Start Timer"}
                    </Button>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs"
                      onClick={toggleAllExamAnswers}
                    >
                      {allQuestionsRevealed ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" /> Hide All Keys
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" /> Reveal All Keys
                        </>
                      )}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs"
                      onClick={copyExamPaper}
                    >
                      {copiedPaper ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedPaper ? "Copied" : "Copy Paper"}
                    </Button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-glass-border/50 flex-wrap">
                  <span className="text-xs text-muted-foreground">
                    Self-grade your attempt after revealing the marking scheme:
                  </span>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      placeholder={`Score / ${activeExam.totalMarks}`}
                      value={scoreInput}
                      onChange={(e) => setScoreInput(e.target.value)}
                      className="w-28 h-8 text-xs tabular-nums"
                    />
                    <Button
                      size="sm"
                      variant="glow"
                      className="h-8 text-xs"
                      onClick={saveExamScore}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Save Score
                    </Button>
                  </div>
                </div>
              </div>

              <div className="space-y-6">
                {activeParsedExam.sections.map((sec, sIdx) => (
                  <div key={sIdx} className="space-y-3">
                    <div className="border-b border-glass-border pb-2">
                      <h3 className="font-semibold text-base text-accent">
                        {sec.title}
                      </h3>
                      {sec.instructions && (
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {sec.instructions}
                        </p>
                      )}
                    </div>

                    <div className="space-y-3">
                      {sec.questions.map((q, qIdx) => {
                        const key = `${sIdx}-${qIdx}`;
                        const shown = Boolean(revealedAnswers[key]);
                        return (
                          <div
                            key={key}
                            className="rounded-xl border border-glass-border/70 bg-muted/30 p-4 space-y-3"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex-1 space-y-1 min-w-0">
                                <span className="text-xs font-semibold text-primary">
                                  Q{q.number}
                                </span>
                                <MarkdownRenderer content={q.question} />
                              </div>
                              <Badge
                                variant="outline"
                                className="shrink-0 tabular-nums"
                              >
                                {q.marks} Marks
                              </Badge>
                            </div>

                            <div className="flex justify-end">
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 text-xs text-accent"
                                onClick={() =>
                                  setRevealedAnswers((p) => ({
                                    ...p,
                                    [key]: !shown,
                                  }))
                                }
                              >
                                {shown ? (
                                  <>
                                    <EyeOff className="h-3.5 w-3.5" /> Hide
                                    Answer Key
                                  </>
                                ) : (
                                  <>
                                    <Eye className="h-3.5 w-3.5" /> Reveal Model
                                    Answer
                                  </>
                                )}
                              </Button>
                            </div>

                            {shown && (
                              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3.5 space-y-2">
                                <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                                  Model Answer
                                </p>
                                <MarkdownRenderer content={q.modelAnswer} />
                                {q.markingScheme && (
                                  <p className="text-xs text-muted-foreground pt-1 border-t border-emerald-500/20">
                                    Marking Scheme: {q.markingScheme}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
