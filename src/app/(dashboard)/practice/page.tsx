"use client";

import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import Link from "next/link";
import {
  Layers,
  FileCheck2,
  Sparkles,
  Plus,
  Trash2,
  RotateCw,
  Upload,
  Loader2,
  Clock,
  Eye,
  EyeOff,
  CheckCircle2,
  Square,
  Copy,
  Check,
  ChevronLeft,
  ChevronRight,
  Play,
  Trophy,
  Flame,
  ScanSearch,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SegmentedControl } from "@/components/ui/studio-controls";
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
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { useElapsedSeconds } from "@/hooks/use-elapsed-timer";
import { useAiStatus } from "@/hooks/use-ai-status";
import { cn, formatDate, formatDuration } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { AnimatedNumber, SpotlightCard } from "@/components/ui/spatial-primitives";
import { useBackgroundAi } from "@/components/background-extraction-provider";

interface Subject {
  id: string;
  name: string;
  code: string | null;
  color: string;
  modules?: Array<{ id: string; name: string }>;
}

interface Flashcard {
  id: string;
  front: string;
  back: string;
  topicTag: string | null;
  intervalDays: number;
  repetitions: number;
  nextReviewAt: string;
}

interface FlashcardDeck {
  id: string;
  title: string;
  source: string | null;
  subjectId: string | null;
  subject: Subject | null;
  cards: Flashcard[];
  createdAt: string;
}

interface SamplePaper {
  id: string;
  title: string;
  fileName: string;
  subjectId: string | null;
  subject: Subject | null;
  _count?: { archetypes: number };
  createdAt: string;
}

interface QuestionArchetype {
  id: string;
  subjectId: string;
  moduleId: string | null;
  title: string;
  topicTags: string;
  questionStyle: string;
  cognitiveAction: string;
  templateStructure: string;
  examplePrompt: string;
  typicalMarks: number;
  frequency: number;
  subject?: Subject | null;
  module?: { id: string; name: string } | null;
  samplePaper?: { id: string; title: string } | null;
}

interface PatternPracticeQuestion {
  number: string;
  archetypeTitle: string;
  question: string;
  marks: number;
  solution: string;
}

interface PatternPracticeSet {
  title: string;
  questions: PatternPracticeQuestion[];
  model?: string;
}

interface MockQuestion {
  number: string;
  question: string;
  marks: number;
  type?: string;
  modelAnswer: string;
  markingScheme?: string;
}

interface MockSection {
  title: string;
  instructions?: string;
  questions: MockQuestion[];
}

interface ParsedExamContent {
  title?: string;
  patternNotes?: string;
  sections: MockSection[];
}

interface MockExam {
  id: string;
  title: string;
  durationMinutes: number;
  totalMarks: number;
  examContent: string;
  score: number | null;
  completedAt: string | null;
  subject: Subject | null;
  samplePaper: { id: string; title: string } | null;
  createdAt: string;
}

export default function PracticePage() {
  const { aiEnabled, loaded: aiStatusLoaded } = useAiStatus();
  const [activeTab, setActiveTab] = useState<"flashcards" | "patterns" | "mock-exams">("flashcards");
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [decks, setDecks] = useState<FlashcardDeck[]>([]);
  const [samplePapers, setSamplePapers] = useState<SamplePaper[]>([]);
  const [mockExams, setMockExams] = useState<MockExam[]>([]);
  const [archetypes, setArchetypes] = useState<QuestionArchetype[]>([]);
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

  // PYQ upload modal
  const pyqFileRef = useRef<HTMLInputElement>(null);
  const [pyqOpen, setPyqOpen] = useState(false);
  const [pyqTitle, setPyqTitle] = useState("");
  const [pyqSubjectId, setPyqSubjectId] = useState("NONE");
  const [pyqFile, setPyqFile] = useState<File | null>(null);
  const [pyqText, setPyqText] = useState("");
  const [savingPyq, setSavingPyq] = useState(false);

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

  // Question Patterns (Archetype Extractor & Variation Practice)
  const [patSubjectId, setPatSubjectId] = useState("");
  const [patModuleFilter, setPatModuleFilter] = useState("ALL");
  const [patStyleFilter, setPatStyleFilter] = useState("ALL");
  const [selectedArchetypeIds, setSelectedArchetypeIds] = useState<string[]>([]);
  const [extractingPatterns, setExtractingPatterns] = useState(false);
  const [generatingPractice, setGeneratingPractice] = useState(false);
  const [practiceCount, setPracticeCount] = useState(4);
  const [practiceDifficulty, setPracticeDifficulty] = useState<"SAME" | "HARDER">("SAME");
  const [activePracticeSet, setActivePracticeSet] = useState<PatternPracticeSet | null>(null);
  const [activePracticeSourceIds, setActivePracticeSourceIds] = useState<string[]>([]);
  const [practiceSolutionsOpen, setPracticeSolutionsOpen] = useState<Record<number, boolean>>({});

  const aiElapsed = useElapsedSeconds(generatingDeck || generatingExam || extractingPatterns || generatingPractice);

  const loadAll = useCallback(async () => {
    try {
      const [sRes, dRes, pRes, eRes, aRes] = await Promise.all([
        fetch("/api/subjects"),
        fetch("/api/flashcards"),
        fetch("/api/sample-papers"),
        fetch("/api/mock-exams"),
        fetch("/api/sample-papers/archetypes"),
      ]);
      setNowMs(Date.now());
      if (sRes.ok) {
        const sj = await sRes.json();
        const subs: Subject[] = sj.subjects || [];
        setSubjects(subs);
        if (subs.length > 0) {
          setFcSubjectId((prev) => prev || subs[0].id);
          setExSubjectId((prev) => prev || subs[0].id);
          setPatSubjectId((prev) => prev || subs[0].id);
        }
      }
      if (dRes.ok) setDecks((await dRes.json()).decks || []);
      if (pRes.ok) setSamplePapers((await pRes.json()).samplePapers || []);
      if (eRes.ok) setMockExams((await eRes.json()).mockExams || []);
      if (aRes.ok) setArchetypes((await aRes.json()).archetypes || []);
    } catch {
      toast.error("Failed to load practice studio");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const requestedTab =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("tab")
        : null;
    if (requestedTab === "exams") {
      setTimeout(() => {
        if (active) setActiveTab("mock-exams");
      }, 0);
    } else if (requestedTab === "patterns") {
      setTimeout(() => {
        if (active) setActiveTab("patterns");
      }, 0);
    }

    Promise.all([
      fetch("/api/subjects"),
      fetch("/api/flashcards"),
      fetch("/api/sample-papers"),
      fetch("/api/mock-exams"),
      fetch("/api/sample-papers/archetypes"),
    ])
      .then(async ([sRes, dRes, pRes, eRes, aRes]) => {
        if (!active) return;
        setNowMs(Date.now());
        if (sRes.ok) {
          const subs: Subject[] = (await sRes.json()).subjects || [];
          if (active) {
            setSubjects(subs);
            if (subs.length > 0) {
              setFcSubjectId(subs[0].id);
              setExSubjectId(subs[0].id);
              setPatSubjectId(subs[0].id);
            }
          }
        }
        if (dRes.ok && active) setDecks((await dRes.json()).decks || []);
        if (pRes.ok && active)
          setSamplePapers((await pRes.json()).samplePapers || []);
        if (eRes.ok && active)
          setMockExams((await eRes.json()).mockExams || []);
        if (aRes.ok && active)
          setArchetypes((await aRes.json()).archetypes || []);
      })
      .catch(() => {
        if (active) toast.error("Failed to load practice studio");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Countdown timer for active Mock Exam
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

  const { startAiTask, stopAiTask } = useBackgroundAi();

  useEffect(() => {
    const onAiComplete = (evt: Event) => {
      const detail = (evt as CustomEvent<{ feature?: string }>).detail;
      if (
        detail?.feature === "flashcards_generate" ||
        detail?.feature === "mock_exam_generate"
      ) {
        loadAll();
      }
    };
    window.addEventListener("ai-task-completed", onAiComplete);
    return () => window.removeEventListener("ai-task-completed", onAiComplete);
  }, [loadAll]);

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
        actionHref: "/practice",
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
          const json = await res.json();
          if (!res.ok) throw new Error(json.error || "Failed to generate deck");
          return json.deck as FlashcardDeck;
        },
        onComplete: (deck) => {
          toast.success(`Created "${deck.title}" (${deck.cards.length} cards)`);
          loadAll();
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
        const { card } = await res.json();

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
          loadAll();
        }
      } catch {
        toast.error("Could not save card rating");
      }
    },
    [studyDeck, studyIdx, loadAll],
  );

  // Keyboard shortcuts inside flashcard study modal
  useEffect(() => {
    if (!studyDeck) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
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
    loadAll();
  }

  async function saveSamplePaper(e: React.FormEvent) {
    e.preventDefault();
    if (!pyqFile && !pyqText.trim()) {
      toast.error("Upload a PYQ file or paste sample paper text");
      return;
    }
    setSavingPyq(true);
    try {
      const fd = new FormData();
      fd.append("title", pyqTitle.trim());
      fd.append("subjectId", pyqSubjectId);
      if (pyqFile) fd.append("file", pyqFile);
      else fd.append("text", pyqText);

      const res = await fetch("/api/sample-papers", {
        method: "POST",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Upload failed");
      toast.success("Sample / PYQ Paper saved!");
      setPyqOpen(false);
      setPyqTitle("");
      setPyqFile(null);
      setPyqText("");
      await loadAll();
      if (json.samplePaper?.id) {
        setExSampleId(json.samplePaper.id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save PYQ");
    } finally {
      setSavingPyq(false);
    }
  }

  async function deleteSamplePaper(id: string) {
    await fetch(`/api/sample-papers?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    toast.success("Sample paper deleted");
    loadAll();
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
        actionHref: "/practice",
        run: async (signal) => {
          const res = await fetch("/api/mock-exams", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal,
            body: JSON.stringify({
              subjectId: exSubjectId,
              moduleId: exModuleId === "ALL" ? null : exModuleId,
              samplePaperId: exSampleId === "NONE" ? null : exSampleId,
              totalMarks: Number(exMarks) || 50,
              durationMinutes: Number(exDuration) || 90,
              focusInstructions: exInstructions.trim() || undefined,
            }),
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.error || "Generation failed");
          return json.mockExam as MockExam;
        },
        onComplete: (exam) => {
          toast.success("Mock Exam generated!");
          openExamRunner(exam);
          loadAll();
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

  function openExamRunner(exam: MockExam) {
    setActiveExam(exam);
    setRevealedAnswers({});
    setExamSecondsLeft(exam.durationMinutes * 60);
    setExamRunning(false);
    setScoreInput(exam.score !== null ? String(exam.score) : "");
    setCopiedPaper(false);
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
      loadAll();
    }
  }

  async function deleteMockExam(id: string) {
    await fetch(`/api/mock-exams?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    toast.success("Mock exam deleted");
    loadAll();
  }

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
        actionHref: "/practice?tab=patterns",
        run: async (signal) => {
          const res = await fetch("/api/sample-papers/archetypes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal,
            body: JSON.stringify({
              action: "extract",
              subjectId: patSubjectId,
              replaceExisting,
            }),
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.error || "Pattern extraction failed");
          return json as {
            createdCount: number;
            mergedCount: number;
            papersAnalyzed: number;
          };
        },
        onComplete: (res) => {
          toast.success(
            `Extracted ${res.createdCount} unique question type(s) (${res.mergedCount} repeated occurrences grouped) across ${res.papersAnalyzed} paper(s)!`,
          );
          loadAll();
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
      const res = await fetch("/api/sample-papers/archetypes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "practice",
          subjectId: patSubjectId,
          archetypeIds: targetIds,
          count: practiceCount,
          difficulty: diff,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not generate practice problems");
      setActivePracticeSet(json.practiceSet);
      // Show solutions collapsed by default or inline ready per question
      setPracticeSolutionsOpen({});
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to generate practice variations",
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
    loadAll();
  }

  const retentionMetrics = useMemo(() => {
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
    return { totalCards, dueCards, avgPct };
  }, [decks, mockExams, nowMs]);

  const selectedFcSubject = subjects.find((s) => s.id === fcSubjectId);
  const selectedExSubject = subjects.find((s) => s.id === exSubjectId);
  const selectedPatSubject = subjects.find((s) => s.id === patSubjectId);
  const matchingSamplePapers = samplePapers.filter(
    (p) => !p.subjectId || p.subjectId === exSubjectId,
  );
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
        if (patModuleFilter !== "ALL" && a.moduleId !== patModuleFilter) return false;
        if (patStyleFilter !== "ALL" && a.questionStyle !== patStyleFilter) return false;
        return true;
      }),
    [subjectArchetypes, patModuleFilter, patStyleFilter],
  );
  const patStyleBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    let total = 0;
    for (const a of subjectArchetypes) {
      counts.set(a.questionStyle, (counts.get(a.questionStyle) || 0) + a.frequency);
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
      sec.questions.every((_, qIdx) => Boolean(revealedAnswers[`${sIdx}-${qIdx}`])),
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
        <Layers className="h-9 w-9 text-muted-foreground mx-auto" />
        <h2 className="text-lg font-semibold">Practice Studio Is Disabled</h2>
        <p className="text-sm text-muted-foreground">
          AI flashcard and mock exam generation are turned off in Settings.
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
        eyebrow="Active Recall & Assessment"
        accentColor="emerald"
        title={
          <>
            Practice <span className="gradient-text">Studio</span>
          </>
        }
        description="Spaced-repetition decks and PYQ-calibrated mock papers built directly from your uploaded syllabus and notes."
        primaryAction={
          <SegmentedControl
            value={activeTab}
            onChange={(v) =>
              setActiveTab(v as "flashcards" | "patterns" | "mock-exams")
            }
            options={[
              { value: "flashcards", label: `Flashcards (${decks.length})` },
              { value: "patterns", label: `Patterns (${archetypes.length})` },
              { value: "mock-exams", label: `Mock Exams (${mockExams.length})` },
            ]}
          />
        }
      />

      {/* Retention Telemetry Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <SpotlightCard tilt className="px-4 py-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Total Cards
              </p>
              <p className="font-display text-xl font-bold tabular-nums mt-0.5">
                <AnimatedNumber value={retentionMetrics.totalCards} />
              </p>
            </div>
            <Layers className="h-4 w-4 text-primary" />
          </div>
        </SpotlightCard>

        <SpotlightCard tilt className="px-4 py-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Cards Due
              </p>
              <p className="font-display text-xl font-bold tabular-nums text-warning mt-0.5">
                <AnimatedNumber value={retentionMetrics.dueCards} />
              </p>
            </div>
            <Flame className="h-4 w-4 text-warning" />
          </div>
        </SpotlightCard>

        <SpotlightCard tilt className="px-4 py-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Mock Papers
              </p>
              <p className="font-display text-xl font-bold tabular-nums mt-0.5">
                <AnimatedNumber value={mockExams.length} />
              </p>
            </div>
            <FileCheck2 className="h-4 w-4 text-success" />
          </div>
        </SpotlightCard>

        <SpotlightCard tilt className="px-4 py-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Avg Mock Score
              </p>
              <p className="font-display text-xl font-bold tabular-nums mt-0.5">
                {retentionMetrics.avgPct !== null ? `${retentionMetrics.avgPct}%` : "—"}
              </p>
            </div>
            <Trophy className="h-4 w-4 text-secondary" />
          </div>
        </SpotlightCard>
      </div>

      {/* ─── FLASHCARDS STUDIO ─────────────────────────────────────────────── */}
      {activeTab === "flashcards" ? (
        <div className="space-y-5">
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
                    <SelectItem value="ALL">All Modules (Prioritize Remaining)</SelectItem>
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
                  Select a subject above to generate active-recall flashcards grounded in your lecture PDFs.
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
        </div>
      ) : activeTab === "patterns" ? (
        /* ─── QUESTION PATTERNS & VARIATION PRACTICE ────────────────────── */
        <div className="space-y-5">
          <div className="studio-shell p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <ScanSearch className="h-4 w-4 text-primary" />
                  PYQ Question Pattern Extractor &amp; Practice Generator
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Deduplicates repeated PYQ question types (e.g. 3 LU Decomposition problems → 1 pattern) and generates unlimited fresh problems with new values. Also teaches Mock Exams your exact solving style.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-xs shrink-0"
                onClick={() => {
                  setPyqSubjectId(patSubjectId || "NONE");
                  setPyqOpen(true);
                }}
              >
                <Upload className="h-3.5 w-3.5 text-primary" /> Upload PYQ
              </Button>
            </div>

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
                <Label className="text-xs text-muted-foreground">Module Filter</Label>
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
                <Label className="text-xs text-muted-foreground">Style Filter</Label>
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
                    <Badge key={item.style} variant="outline" className="text-[10px] font-mono">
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
                <Badge className="tabular-nums">{selectedArchetypeIds.length} selected</Badge>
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
                  onValueChange={(v) => setPracticeDifficulty(v as "SAME" | "HARDER")}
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

          {filteredArchetypes.length === 0 ? (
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
                  : "Click \"Extract Patterns\" above to deduplicate your sample paper(s) into reusable question archetypes."}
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
                      isSelected ? "border-primary/60 bg-primary/[0.06]" : "border-glass-border",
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
                            <Badge variant="outline" className="text-[10px] font-mono border-primary/40 text-primary">
                              {arch.questionStyle}
                            </Badge>
                            <Badge variant="outline" className="text-[10px] font-mono">
                              Appeared {arch.frequency}×
                            </Badge>
                            <Badge variant="outline" className="text-[10px] font-mono">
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
        </div>
      ) : (
        /* ─── MOCK EXAMS STUDIO ─────────────────────────────────────────── */
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left 7 Cols: Mock Exam Setter */}
            <div className="studio-shell lg:col-span-7 p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold">
                    PYQ-Calibrated Paper Generator
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Matches university question structure, section split, and mark weights.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs shrink-0"
                  onClick={() => {
                    setPyqSubjectId(exSubjectId || "NONE");
                    setPyqOpen(true);
                  }}
                >
                  <Upload className="h-3.5 w-3.5 text-primary" /> Upload PYQ
                </Button>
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
                    <Label className="text-xs text-muted-foreground">Module Scope</Label>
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
                    <Label className="text-xs text-muted-foreground">PYQ Template</Label>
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
                    <Label className="text-xs text-muted-foreground">Total Marks</Label>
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
                    <Label className="text-xs text-muted-foreground">Duration (min)</Label>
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
                    <Label className="text-xs text-muted-foreground">Focus (optional)</Label>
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
                  onClick={() => {
                    setPyqSubjectId(exSubjectId || "NONE");
                    setPyqOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Add
                </Button>
              </div>

              {samplePapers.length === 0 ? (
                <div className="p-6 text-center text-xs text-muted-foreground leading-relaxed">
                  Upload previous year question papers (PDF/DOCX/TXT) so the mock setter replicates exact section marks.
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

            {mockExams.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm text-muted-foreground">No mock papers generated yet.</p>
                <p className="text-xs text-muted-foreground">
                  Use the paper generator above to practice with timed university-style questions.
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
                        <Badge variant="success" className="font-mono tabular-nums text-[11px]">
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
        </div>
      )}

      {/* ─── FLASHCARD STUDY RUNNER MODAL ──────────────────────────────────── */}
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
                        <Badge variant="outline" className="border-primary/40 text-primary">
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
                        <RotateCw className="h-3 w-3" /> Click card or press Space to reveal answer
                      </p>
                    </div>

                    <div className="absolute inset-0 backface-hidden rotate-y-180 rounded-2xl border border-success/50 bg-card/98 p-5 sm:p-6 flex flex-col justify-between shadow-[0_20px_50px_-16px_rgba(0,0,0,0.6),inset_0_1px_0_var(--ss-specular)]">
                      <div className="flex items-center justify-between text-xs text-muted-foreground gap-2 shrink-0">
                        <Badge variant="success">Answer &amp; Key Formula</Badge>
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
                        <RotateCw className="h-3 w-3" /> Rate recall below (or press 1–4)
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
                    <RotateCw className="h-4 w-4" /> Flip Card &amp; Check Answer
                  </Button>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ─── UPLOAD PYQ PAPER MODAL ──────────────────────────────────────── */}
      <Dialog open={pyqOpen} onOpenChange={setPyqOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Upload Sample / PYQ Question Paper</DialogTitle>
            <DialogDescription>
              AI uses this paper&apos;s sections, mark distribution, and style to
              craft realistic mock exams.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveSamplePaper} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Title</Label>
              <Input
                placeholder="e.g., Dec 2025 End-Sem Paper"
                value={pyqTitle}
                onChange={(e) => setPyqTitle(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Subject</Label>
              <Select value={pyqSubjectId} onValueChange={setPyqSubjectId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">All / General</SelectItem>
                  {subjects.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => pyqFileRef.current?.click()}
              >
                <Upload className="h-4 w-4" />
                {pyqFile ? pyqFile.name : "Choose PDF / DOCX / TXT"}
              </Button>
              <input
                ref={pyqFileRef}
                type="file"
                accept=".pdf,.docx,.pptx,.txt,.md"
                className="hidden"
                onChange={(e) => setPyqFile(e.target.files?.[0] || null)}
              />
            </div>

            {!pyqFile && (
              <div className="space-y-1.5">
                <Label>Or paste sample paper text</Label>
                <Textarea
                  rows={5}
                  placeholder="Part A (5x2=10M): 1. Define... Part B (4x10=40M): ..."
                  value={pyqText}
                  onChange={(e) => setPyqText(e.target.value)}
                />
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setPyqOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="glow" disabled={savingPyq}>
                {savingPyq ? "Saving..." : "Save PYQ Paper"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ─── MOCK EXAM PAPER VIEWER / RUNNER ─────────────────────────────── */}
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
                    <Button size="sm" variant="glow" className="h-8 text-xs" onClick={saveExamScore}>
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
                              <Badge variant="outline" className="shrink-0 tabular-nums">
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
                                    <Eye className="h-3.5 w-3.5" /> Reveal
                                    Model Answer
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

      {/* ─── PATTERN VARIATION PRACTICE RUNNER MODAL ───────────────────────── */}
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
              Fresh numerical/problem variations matching your PYQ question pattern — each question is immediately followed by its solution.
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
