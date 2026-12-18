"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  Target,
  Clock,
  Calendar as CalendarIcon,
  FileText,
  Plus,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Circle,
  Sparkles,
  CalendarClock,
  Download,
  BookOpen,
  Layers,
  MapPin,
  Brain,
  CheckSquare,
  MessageSquare,
  GraduationCap,
  Flame,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { OnlineSuggestionBanner } from "@/components/online-suggestion-banner";
import {
  AnimatedNumber,
  SpotlightCard,
} from "@/components/ui/spatial-primitives";
import { SemesterConstellation3D } from "@/components/dashboard/semester-constellation-3d";
import { useAiStatus } from "@/hooks/use-ai-status";
import {
  cn,
  formatDate,
  formatFileSize,
  formatRelativeTime,
  getDeadlineColor,
} from "@/lib/utils";
import { useSession } from "@/lib/auth-client";
import { getBrowserTimeZone } from "@/lib/timezone";

interface StudyTarget {
  subjectId: string;
  subjectName: string;
  subjectCode?: string | null;
  subjectColor: string;
  moduleId: string;
  moduleName: string;
  topicId: string;
  topicName: string;
  activitySource?:
    | "chat"
    | "topic"
    | "pomodoro"
    | "flashcards"
    | "mock_exam"
    | "archetypes"
    | "notes"
    | "syllabus";
  lastStudiedAt?: string | null;
  isActiveSubject?: boolean;
}

interface DashboardData {
  stats: {
    pendingDeadlines: number;
    todayEventsCount: number;
    todayFocusMinutes: number;
    todaySessionsCount: number;
    weeklyFocusMinutes: number;
    weeklySessionsCount: number;
    notesCount: number;
    subjectsCount: number;
    totalTopics: number;
    completedTopics: number;
    remainingTopics: number;
    overallProgress: number;
    daysLeft: number | null;
    topicsPerDay: number | null;
    pendingTodosCount: number;
    dueFlashcardsCount: number;
    mockExamsCount: number;
  };
  upcomingDeadlines: Array<{
    id: string;
    title: string;
    deadlineType: string;
    dueAt: string;
    priority: string;
    status: string;
    subject: { id: string; name: string; code: string | null; color: string } | null;
  }>;
  todayEvents: Array<{
    id: string;
    occurrenceId?: string;
    title: string;
    eventType: string;
    startAt: string;
    endAt: string;
    allDay: boolean;
    location: string | null;
    color: string | null;
  }>;
  upcomingEvents: Array<{
    id: string;
    occurrenceId?: string;
    title: string;
    eventType: string;
    startAt: string;
    endAt: string;
    allDay: boolean;
    location: string | null;
    color: string | null;
  }>;
  subjectProgress: Array<{
    id: string;
    name: string;
    code: string | null;
    color: string;
    totalTopics: number;
    completedTopics: number;
    percentage: number;
  }>;
  recentNotes: Array<{
    id: string;
    title: string;
    fileName: string;
    fileSize: number;
    uploadedAt: string;
    subject: { id: string; name: string; code: string | null; color: string } | null;
  }>;
  todos: Array<{
    id: string;
    title: string;
    category: string;
    isCompleted: boolean;
    dueDate: string | null;
  }>;
  flashcardDecks: Array<{
    id: string;
    title: string;
    subject: { name: string; color: string } | null;
    _count: { cards: number };
  }>;
  recentMockExams: Array<{
    id: string;
    title: string;
    totalMarks: number;
    score: number | null;
    completedAt: string | null;
  }>;
  recentChats: Array<{
    id: string;
    title: string;
    updatedAt: string;
    subject: { name: string; color: string } | null;
    topic: { name: string } | null;
  }>;
  nextStudyTarget?: StudyTarget | null;
  upNextTargets?: StudyTarget[];
  profile: {
    program: string | null;
    branch: string | null;
    semester: string | null;
    semesterEndDate: string | null;
  } | null;
  activeTerm?: {
    id: string;
    name: string;
    cycle: string | null;
    semester: string | null;
    archivedAt: string | null;
  } | null;
}

function RadialProgress({
  value,
  size = 54,
  strokeWidth = 5,
  color = "var(--ss-primary)",
}: {
  value: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--ss-border)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-700 ease-out"
        />
      </svg>
      <span className="absolute text-xs font-bold tabular-nums text-foreground">
        {clamped}%
      </span>
    </div>
  );
}

function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}

function priorityDotColor(priority: string): string {
  switch (priority) {
    case "URGENT":
      return "bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.75)]";
    case "HIGH":
      return "bg-amber-400";
    case "MEDIUM":
      return "bg-indigo-400";
    default:
      return "bg-slate-400";
  }
}

function formatActivityLabel(source?: StudyTarget["activitySource"]): string {
  switch (source) {
    case "chat":
      return "AI Tutor";
    case "topic":
      return "Syllabus Progress";
    case "pomodoro":
      return "Focus Timer";
    case "flashcards":
      return "Flashcards";
    case "mock_exam":
      return "Mock Exam";
    case "archetypes":
      return "Question Patterns";
    case "notes":
      return "Course Notes";
    default:
      return "Syllabus";
  }
}

function formatPastRelativeTime(iso: string | null | undefined, nowMs: number): string | null {
  if (!iso || nowMs <= 0) return null;
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return null;
  const diffMinutes = Math.max(0, Math.floor((nowMs - ts) / 60000));
  if (diffMinutes < 1) return "just now";
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return formatDate(iso);
}

export default function DashboardPage() {
  const { data: session } = useSession();
  const { aiEnabled } = useAiStatus();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState<number>(0);
  const [newTodoTitle, setNewTodoTitle] = useState("");
  const [addingTodo, setAddingTodo] = useState(false);
  const [selectedUpNextSubjectId, setSelectedUpNextSubjectId] = useState<string | null>(null);

  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const init = setTimeout(tick, 0);
    const timer = setInterval(tick, 30000);
    return () => {
      clearTimeout(init);
      clearInterval(timer);
    };
  }, []);

  const loadDashboard = useCallback(async () => {
    try {
      const tz = encodeURIComponent(getBrowserTimeZone());
      const res = await fetch(`/api/dashboard?tz=${tz}`);
      if (!res.ok) throw new Error("Failed to load dashboard");
      const json: DashboardData = await res.json();
      setData(json);
    } catch {
      toast.error("Could not load dashboard data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const tz = encodeURIComponent(getBrowserTimeZone());
    fetch(`/api/dashboard?tz=${tz}`)
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load dashboard");
        return res.json();
      })
      .then((json: DashboardData) => {
        if (active) setData(json);
      })
      .catch(() => {
        if (active) toast.error("Could not load dashboard data");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function toggleDeadlineDone(id: string, currentStatus: string) {
    const nextStatus = currentStatus === "COMPLETED" ? "PENDING" : "COMPLETED";
    try {
      const res = await fetch(`/api/deadlines/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) throw new Error();
      toast.success(
        nextStatus === "COMPLETED" ? "Deadline completed" : "Reopened deadline",
      );
      loadDashboard();
    } catch {
      toast.error("Failed to update deadline");
    }
  }

  async function toggleTodoDone(id: string, isCompleted: boolean) {
    try {
      const res = await fetch(`/api/todos/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isCompleted: !isCompleted }),
      });
      if (!res.ok) throw new Error();
      loadDashboard();
    } catch {
      toast.error("Failed to update task");
    }
  }

  async function handleQuickAddTodo(e: React.FormEvent) {
    e.preventDefault();
    const title = newTodoTitle.trim();
    if (!title || addingTodo) return;
    setAddingTodo(true);
    try {
      const res = await fetch("/api/todos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, category: "COLLEGE" }),
      });
      if (!res.ok) throw new Error();
      setNewTodoTitle("");
      loadDashboard();
    } catch {
      toast.error("Could not add task");
    } finally {
      setAddingTodo(false);
    }
  }

  const firstName = session?.user?.name?.split(" ")[0] || "Student";
  const stats = data?.stats;

  const upNextTargets = useMemo(() => {
    if (data?.upNextTargets && data.upNextTargets.length > 0) {
      return data.upNextTargets;
    }
    return data?.nextStudyTarget ? [data.nextStudyTarget] : [];
  }, [data]);

  const nextTopic = useMemo(() => {
    if (upNextTargets.length === 0) return null;
    if (selectedUpNextSubjectId) {
      const matched = upNextTargets.find((t) => t.subjectId === selectedUpNextSubjectId);
      if (matched) return matched;
    }
    return upNextTargets[0];
  }, [upNextTargets, selectedUpNextSubjectId]);

  const nextTopicRelativeTime = useMemo(
    () => formatPastRelativeTime(nextTopic?.lastStudiedAt, nowMs),
    [nextTopic, nowMs],
  );

  const scheduleEvents = useMemo(
    () =>
      data?.todayEvents.length
        ? data.todayEvents
        : data?.upcomingEvents || [],
    [data],
  );

  const heroPrimaryCta = useMemo(() => {
    if (aiEnabled && nextTopic) {
      return {
        label: `Continue: ${nextTopic.topicName.slice(0, 32)}${nextTopic.topicName.length > 32 ? "…" : ""}`,
        href: `/chat?study=1&subjectId=${encodeURIComponent(nextTopic.subjectId)}&moduleId=${encodeURIComponent(nextTopic.moduleId)}&topicId=${encodeURIComponent(nextTopic.topicId)}`,
      };
    }
    if ((stats?.pendingDeadlines ?? 0) > 0) {
      return {
        label: aiEnabled ? "Solve Pending Deadlines" : "Review Deadlines",
        href: "/deadlines",
      };
    }
    return aiEnabled
      ? { label: "Open AI Study Studio", href: "/chat" }
      : { label: "Explore Syllabus", href: "/progress" };
  }, [aiEnabled, nextTopic, stats]);

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="h-14 w-80 rounded-xl shimmer" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 rounded-2xl shimmer" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 h-80 rounded-2xl shimmer" />
          <div className="lg:col-span-5 h-80 rounded-2xl shimmer" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <PageHeader
        icon={GraduationCap}
        eyebrow="Command Center"
        accentColor="violet"
        title={
          <>
            Welcome back, <span className="gradient-text">{firstName}</span>
          </>
        }
        badge={
          data?.activeTerm?.name ? (
            <Badge variant="outline" className="text-[11px] bg-white/[0.03] border-white/10">
              {data.activeTerm.name}
            </Badge>
          ) : data?.profile?.semester ? (
            <Badge variant="outline" className="text-[11px] bg-white/[0.03] border-white/10">
              {data.profile.semester}
            </Badge>
          ) : undefined
        }
        description={
          stats?.daysLeft !== null && stats?.daysLeft !== undefined
            ? `${stats.daysLeft} days left in term · ${stats.remainingTopics} topics left · target ~${stats.topicsPerDay ?? 0} topics/day`
            : "Live pulse across your syllabus velocity, deadlines, classes, and study sessions."
        }
        secondaryAction={
          <Button variant="outline" size="sm" asChild className="h-9 border-white/10 bg-white/[0.02]">
            <Link href="/pomodoro">
              <Clock className="h-3.5 w-3.5 text-emerald-400" />
              Focus Timer
            </Link>
          </Button>
        }
        primaryAction={
          <Button size="sm" asChild className="h-9 shadow-lg shadow-primary/20">
            <Link href={heroPrimaryCta.href}>
              {aiEnabled ? <Sparkles className="h-3.5 w-3.5" /> : <BookOpen className="h-3.5 w-3.5" />}
              {heroPrimaryCta.label}
            </Link>
          </Button>
        }
      />

      {/* 4 Uniform Tactile KPI Bento Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Link href="/progress" className="block">
          <SpotlightCard tilt className="p-4 h-full flex items-center justify-between gap-3">
            <div className="flex items-center justify-between gap-3 w-full">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Syllabus Velocity
                </p>
                <p className="font-display text-xl font-bold tabular-nums text-foreground mt-1">
                  <AnimatedNumber value={stats?.completedTopics ?? 0} />
                  <span className="text-xs font-normal text-muted-foreground">
                    /{stats?.totalTopics ?? 0}
                  </span>
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                  {stats?.subjectsCount ?? 0} active subjects
                </p>
              </div>
              <RadialProgress value={stats?.overallProgress ?? 0} />
            </div>
          </SpotlightCard>
        </Link>

        <Link href="/deadlines" className="block">
          <SpotlightCard tilt className="p-4 h-full">
            <div className="flex flex-col justify-between h-full">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Deadline Queue
                </p>
                <Target className="h-4 w-4 text-destructive" />
              </div>
              <div>
                <p className="font-display text-2xl font-bold tabular-nums text-foreground mt-1">
                  <AnimatedNumber value={stats?.pendingDeadlines ?? 0} />
                </p>
                <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                  {data?.upcomingDeadlines?.[0]
                    ? `Next: ${formatRelativeTime(data.upcomingDeadlines[0].dueAt)}`
                    : "All clear right now"}
                </p>
              </div>
            </div>
          </SpotlightCard>
        </Link>

        <Link href="/pomodoro" className="block">
          <SpotlightCard tilt className="p-4 h-full">
            <div className="flex flex-col justify-between h-full">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  Deep Work Today
                </p>
                <Flame className="h-4 w-4 text-success" />
              </div>
              <div>
                <p className="font-display text-2xl font-bold tabular-nums text-foreground mt-1">
                  <AnimatedNumber value={stats?.todayFocusMinutes ?? 0} />
                  <span className="text-xs font-normal text-muted-foreground ml-1">min</span>
                </p>
                <p className="text-[11px] text-muted-foreground truncate mt-0.5 tabular-nums">
                  {stats?.weeklyFocusMinutes ?? 0}m · {stats?.weeklySessionsCount ?? 0} sessions this wk
                </p>
              </div>
            </div>
          </SpotlightCard>
        </Link>

        <Link href={aiEnabled ? "/practice" : "/notes"} className="block">
          <SpotlightCard tilt className="p-4 h-full">
            <div className="flex flex-col justify-between h-full">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  {aiEnabled ? "Retention Due" : "Course Vault"}
                </p>
                {aiEnabled ? (
                  <Brain className="h-4 w-4 text-warning" />
                ) : (
                  <FileText className="h-4 w-4 text-primary" />
                )}
              </div>
              <div>
                <p className="font-display text-2xl font-bold tabular-nums text-foreground mt-1">
                  <AnimatedNumber
                    value={aiEnabled ? stats?.dueFlashcardsCount ?? 0 : stats?.notesCount ?? 0}
                  />
                </p>
                <p className="text-[11px] text-muted-foreground truncate mt-0.5 tabular-nums">
                  {aiEnabled
                    ? `${data?.flashcardDecks?.length ?? 0} decks · ${stats?.mockExamsCount ?? 0} mock exams`
                    : `${stats?.pendingTodosCount ?? 0} quick tasks waiting`}
                </p>
              </div>
            </div>
          </SpotlightCard>
        </Link>
      </div>

      {/* 3D Semester Subject Constellation */}
      {data?.subjectProgress && data.subjectProgress.length > 0 && (
        <SemesterConstellation3D
          subjects={data.subjectProgress}
          overallProgress={stats?.overallProgress ?? 0}
        />
      )}

      {/* Next Study Action Spotlight (only when there is an active topic target) */}
      {nextTopic && (
        <div
          className="studio-shell relative overflow-hidden p-4 sm:px-5 flex flex-col gap-3 border-l-4"
          style={{ borderLeftColor: nextTopic.subjectColor || "#7C3AED" }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-primary/15 border border-primary/30 flex items-center justify-center shrink-0 mt-0.5">
                <Zap className="h-4 w-4 text-primary" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[11px] text-muted-foreground flex-wrap">
                  <span className="font-semibold uppercase tracking-wider text-primary">
                    {nextTopic.isActiveSubject
                      ? "Continue Studying"
                      : "Up Next in Syllabus"}
                  </span>
                  {nextTopic.isActiveSubject && nextTopic.activitySource && nextTopic.activitySource !== "syllabus" && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 border border-primary/20 px-2 py-0.5 text-[10px] font-medium text-primary">
                      Recent: {formatActivityLabel(nextTopic.activitySource)}
                      {nextTopicRelativeTime ? ` · ${nextTopicRelativeTime}` : ""}
                    </span>
                  )}
                  <span>•</span>
                  <span className="truncate text-foreground/85 font-medium">
                    {nextTopic.subjectName}
                  </span>
                  <span>/</span>
                  <span className="truncate">{nextTopic.moduleName}</span>
                </div>
                <p className="text-sm sm:text-base font-semibold text-foreground truncate mt-0.5">
                  {nextTopic.topicName}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button variant="outline" size="sm" asChild className="h-8 text-xs border-white/10">
                <Link href={`/progress?subject=${encodeURIComponent(nextTopic.subjectId)}`}>
                  Open Module
                </Link>
              </Button>
              {aiEnabled && (
                <Button size="sm" asChild className="h-8 text-xs">
                  <Link
                    href={`/chat?study=1&subjectId=${encodeURIComponent(nextTopic.subjectId)}&moduleId=${encodeURIComponent(nextTopic.moduleId)}&topicId=${encodeURIComponent(nextTopic.topicId)}`}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Study with Tutor
                  </Link>
                </Button>
              )}
            </div>
          </div>

          {upNextTargets.length > 1 && (
            <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-white/[0.06]">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground mr-1">
                Active Subjects:
              </span>
              {upNextTargets.map((target) => {
                const isSelected = target.subjectId === nextTopic.subjectId;
                return (
                  <button
                    key={target.subjectId}
                    type="button"
                    onClick={() => setSelectedUpNextSubjectId(target.subjectId)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] transition-colors cursor-pointer border",
                      isSelected
                        ? "bg-white/[0.09] border-white/20 text-foreground font-medium"
                        : "bg-white/[0.02] border-white/[0.06] text-muted-foreground hover:text-foreground hover:bg-white/[0.05]",
                    )}
                    title={`Up next: ${target.topicName}`}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: target.subjectColor || "#7C3AED" }}
                    />
                    <span className="truncate max-w-[160px]">
                      {target.subjectCode || target.subjectName}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Main 12-Col Asymmetric Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN (7 cols): High-Density Action Queues */}
        <div className="lg:col-span-7 space-y-5">
          {/* Linear-style Deadlines Table Shell */}
          <section className="studio-shell overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.06] bg-white/[0.02] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <Target className="h-4 w-4 text-fuchsia-400 shrink-0" />
                <h2 className="text-sm font-semibold tracking-tight">Upcoming Deadlines</h2>
                <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-white/[0.06] text-muted-foreground">
                  {stats?.pendingDeadlines ?? 0}
                </span>
              </div>
              <Link
                href="/deadlines"
                className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1 transition-colors"
              >
                All deadlines <ArrowRight className="h-3 w-3" />
              </Link>
            </div>

            {data?.upcomingDeadlines.length === 0 ? (
              <div className="p-8 text-center space-y-2.5">
                <Target className="h-6 w-6 text-muted-foreground/60 mx-auto" />
                <p className="text-sm text-muted-foreground">No pending deadlines right now.</p>
                <Button size="sm" variant="outline" asChild className="h-8 text-xs">
                  <Link href="/deadlines">
                    <Plus className="h-3.5 w-3.5" /> New Deadline
                  </Link>
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {data?.upcomingDeadlines.map((d) => (
                  <div
                    key={d.id}
                    className="group px-5 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.025] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleDeadlineDone(d.id, d.status)}
                        className="text-muted-foreground hover:text-emerald-400 transition-colors cursor-pointer shrink-0"
                        title="Toggle completed"
                      >
                        {d.status === "COMPLETED" ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                        ) : (
                          <Circle className="h-4 w-4" />
                        )}
                      </button>

                      <span
                        className={cn("h-2 w-2 rounded-full shrink-0", priorityDotColor(d.priority))}
                        title={`Priority: ${d.priority}`}
                      />

                      <div className="min-w-0">
                        <p className="text-[13px] font-medium text-foreground truncate">
                          {d.title}
                        </p>
                        <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-0.5">
                          <span className="uppercase tracking-wide text-[10px]">
                            {d.deadlineType.replace("_", " ")}
                          </span>
                          {d.subject && (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1 text-foreground/80">
                                <span
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{ backgroundColor: d.subject.color }}
                                />
                                {d.subject.code || d.subject.name}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={cn(
                          "text-xs font-mono tabular-nums",
                          getDeadlineColor(d.dueAt),
                        )}
                      >
                        {formatRelativeTime(d.dueAt)}
                      </span>
                      <Link
                        href="/deadlines"
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[11px] font-medium text-primary hover:underline inline-flex items-center gap-0.5 transition-opacity"
                      >
                        {aiEnabled ? "Solve" : "Open"}
                        <ArrowUpRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Subject Mastery Matrix */}
          <section className="studio-shell overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.06] bg-white/[0.02] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <Layers className="h-4 w-4 text-emerald-400 shrink-0" />
                <h2 className="text-sm font-semibold tracking-tight">Subject Progress</h2>
              </div>
              <Link
                href="/progress"
                className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1 transition-colors"
              >
                Full curriculum <ArrowRight className="h-3 w-3" />
              </Link>
            </div>

            {data?.subjectProgress.length === 0 ? (
              <div className="p-8 text-center space-y-2.5">
                <p className="text-sm text-muted-foreground">No subjects configured yet.</p>
                <Button size="sm" variant="outline" asChild className="h-8 text-xs">
                  <Link href="/progress">Add Subjects</Link>
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:gap-px bg-border/60">
                {data?.subjectProgress.map((sub) => (
                  <Link
                    key={sub.id}
                    href={`/progress?subject=${encodeURIComponent(sub.id)}`}
                    className="group bg-card/90 hover:bg-glass-hover px-5 py-3.5 transition-colors flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-3 w-1 rounded-full shrink-0"
                          style={{ backgroundColor: sub.color }}
                        />
                        <span className="text-[13px] font-medium text-foreground truncate">
                          {sub.name}
                        </span>
                      </div>
                      <span className="text-xs font-mono tabular-nums font-semibold text-foreground shrink-0">
                        {sub.percentage}%
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <div className="h-1.5 flex-1 rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${sub.percentage}%`,
                            backgroundColor: sub.color || "var(--ss-primary)",
                          }}
                        />
                      </div>
                      <span className="text-[10px] font-mono tabular-nums text-muted-foreground shrink-0">
                        {sub.completedTopics}/{sub.totalTopics}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {/* Course Vault & AI Tutor Resume Strip */}
          <section className="studio-shell overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.06] bg-white/[0.02] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileText className="h-4 w-4 text-violet-400 shrink-0" />
                <h2 className="text-sm font-semibold tracking-tight">Recent Course Files</h2>
              </div>
              <Link
                href="/notes"
                className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1 transition-colors"
              >
                Open vault <ArrowRight className="h-3 w-3" />
              </Link>
            </div>

            {data?.recentNotes.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <p className="text-xs text-muted-foreground">No lecture PDFs uploaded yet.</p>
                <Button size="sm" variant="outline" asChild className="h-8 text-xs">
                  <Link href="/notes">Upload Lecture Notes</Link>
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {data?.recentNotes.map((note) => (
                  <div
                    key={note.id}
                    className="px-5 py-2.5 flex items-center justify-between gap-3 hover:bg-white/[0.02] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: note.subject?.color || "#A78BFA" }}
                      />
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium truncate text-foreground">
                          {note.title}
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate tabular-nums">
                          {note.subject?.code || note.subject?.name || "Inbox"} · {formatFileSize(note.fileSize)}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
                      asChild
                    >
                      <a href={`/api/notes/${note.id}/download`} title="Download PDF">
                        <Download className="h-3.5 w-3.5" />
                      </a>
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* RIGHT COLUMN (5 cols): Timeline, Quick Tasks & Practice */}
        <div className="lg:col-span-5 space-y-5">
          {/* Chronological Timeline Strip */}
          <section className="studio-shell overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.06] bg-white/[0.02] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <CalendarIcon className="h-4 w-4 text-indigo-400 shrink-0" />
                <h2 className="text-sm font-semibold tracking-tight">
                  {data?.todayEvents.length ? "Today's Agenda" : "Upcoming Classes"}
                </h2>
              </div>
              <Link
                href="/calendar"
                className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1 transition-colors"
              >
                Calendar <ArrowRight className="h-3 w-3" />
              </Link>
            </div>

            {scheduleEvents.length === 0 ? (
              <div className="p-7 text-center space-y-2">
                <CalendarClock className="h-6 w-6 text-muted-foreground/60 mx-auto" />
                <p className="text-xs text-muted-foreground">No upcoming lectures or exams.</p>
                <Button size="sm" variant="outline" asChild className="h-8 text-xs">
                  <Link href="/calendar">Open Timetable</Link>
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06] max-h-[340px] overflow-y-auto">
                {scheduleEvents.map((ev) => {
                  const startMs = new Date(ev.startAt).getTime();
                  const endMs = new Date(ev.endAt).getTime();
                  const isLiveNow =
                    nowMs > 0 && !ev.allDay && startMs <= nowMs && endMs > nowMs;

                  return (
                    <div
                      key={ev.occurrenceId || ev.id}
                      className={cn(
                        "px-5 py-3 flex items-start gap-3 transition-colors",
                        isLiveNow && "bg-primary/[0.09]",
                      )}
                    >
                      <div className="w-14 shrink-0 pt-0.5 text-right">
                        <p className="text-xs font-mono tabular-nums font-medium text-foreground">
                          {ev.allDay ? "ALL DAY" : formatTimeShort(ev.startAt)}
                        </p>
                        {!ev.allDay && (
                          <p className="text-[10px] font-mono tabular-nums text-muted-foreground">
                            {formatTimeShort(ev.endAt)}
                          </p>
                        )}
                      </div>

                      <span
                        className={cn(
                          "w-1 self-stretch rounded-full shrink-0",
                          isLiveNow && "animate-pulse",
                        )}
                        style={{ backgroundColor: ev.color || "#7C3AED" }}
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="text-[13px] font-medium text-foreground truncate">
                            {ev.title}
                          </p>
                          {isLiveNow && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-primary text-white shrink-0">
                              LIVE
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-0.5 flex-wrap">
                          <span>{ev.allDay ? formatDate(ev.startAt) : ev.eventType}</span>
                          {ev.location && (
                            <span className="inline-flex items-center gap-1 text-accent">
                              <MapPin className="h-3 w-3" />
                              {ev.location}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Compact Quick Tasks */}
          <section className="studio-shell overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/[0.06] bg-white/[0.02] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <CheckSquare className="h-4 w-4 text-emerald-400 shrink-0" />
                <h2 className="text-sm font-semibold tracking-tight">Quick Tasks</h2>
                <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-white/[0.06] text-muted-foreground">
                  {stats?.pendingTodosCount ?? 0}
                </span>
              </div>
              <Link
                href="/utils"
                className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1 transition-colors"
              >
                Desk <ArrowRight className="h-3 w-3" />
              </Link>
            </div>

            <form
              onSubmit={handleQuickAddTodo}
              className="px-4 py-2.5 border-b border-white/[0.06] flex items-center gap-2 bg-black/15"
            >
              <Input
                value={newTodoTitle}
                onChange={(e) => setNewTodoTitle(e.target.value)}
                placeholder="Type a quick task and hit Enter..."
                className="h-8 text-xs border-transparent bg-transparent focus-visible:ring-0 px-1"
              />
              <Button
                type="submit"
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs text-primary shrink-0"
                disabled={addingTodo || !newTodoTitle.trim()}
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </Button>
            </form>

            {!data?.todos || data.todos.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-5">
                Inbox zero — add a quick reminder above.
              </p>
            ) : (
              <div className="divide-y divide-white/[0.05]">
                {data.todos.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => toggleTodoDone(t.id, t.isCompleted)}
                    className="w-full px-5 py-2.5 flex items-center justify-between gap-2.5 text-left hover:bg-white/[0.025] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Circle className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      <span className="text-xs font-medium text-foreground truncate">
                        {t.title}
                      </span>
                    </div>
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground shrink-0">
                      {t.category}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* AI Tutor Sessions + Flashcards */}
          {aiEnabled && (
            <section className="studio-shell overflow-hidden">
              <div className="px-5 py-3.5 border-b border-white/[0.06] bg-white/[0.02] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <MessageSquare className="h-4 w-4 text-primary shrink-0" />
                  <h2 className="text-sm font-semibold tracking-tight">Recent AI Sessions &amp; Decks</h2>
                </div>
                <Link
                  href="/practice"
                  className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1 transition-colors"
                >
                  Practice <ArrowRight className="h-3 w-3" />
                </Link>
              </div>

              <div className="divide-y divide-white/[0.06]">
                {data?.recentChats?.slice(0, 3).map((chat) => (
                  <Link
                    key={chat.id}
                    href={`/chat?threadId=${encodeURIComponent(chat.id)}`}
                    className="px-5 py-2.5 flex items-center justify-between gap-2 hover:bg-white/[0.025] transition-colors"
                  >
                    <span className="text-xs font-medium text-foreground truncate">
                      {chat.topic?.name || chat.title}
                    </span>
                    <span className="text-[11px] text-primary shrink-0 inline-flex items-center gap-0.5">
                      Resume <ArrowRight className="h-3 w-3" />
                    </span>
                  </Link>
                ))}
                {data?.flashcardDecks?.slice(0, 2).map((deck) => (
                  <Link
                    key={deck.id}
                    href="/practice"
                    className="px-5 py-2.5 flex items-center justify-between gap-2 hover:bg-white/[0.025] transition-colors"
                  >
                    <span className="text-xs text-muted-foreground truncate">
                      Deck: <span className="text-foreground font-medium">{deck.title}</span>
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-amber-300 shrink-0">
                      {deck._count.cards} cards
                    </span>
                  </Link>
                ))}
                {(!data?.recentChats || data.recentChats.length === 0) &&
                  (!data?.flashcardDecks || data.flashcardDecks.length === 0) && (
                    <div className="p-5 text-center">
                      <Button size="sm" variant="outline" asChild className="h-8 text-xs">
                        <Link href="/chat">Start an AI Study Session</Link>
                      </Button>
                    </div>
                  )}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Subtle Bottom Community Discovery Banner */}
      <OnlineSuggestionBanner contextLabel="join hackathon groups, swap subjects 1-on-1 via P2P, and track leaderboard focus" />
    </div>
  );
}
