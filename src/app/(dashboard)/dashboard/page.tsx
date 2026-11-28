"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  Target,
  Clock,
  Calendar as CalendarIcon,
  FileText,
  Plus,
  ArrowRight,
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
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { AiLogsButton } from "@/components/ui/ai-logs-dialog";
import { useAiStatus } from "@/hooks/use-ai-status";
import {
  cn,
  formatDate,
  formatDateTime,
  formatFileSize,
  formatRelativeTime,
  getDeadlineColor,
  getPriorityColor,
} from "@/lib/utils";
import { useSession } from "@/lib/auth-client";
import { getBrowserTimeZone } from "@/lib/timezone";
import { StudyHeroEmblem } from "@/components/ui/study-emblem";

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
  nextStudyTarget?: {
    subjectId: string;
    subjectName: string;
    subjectColor: string;
    moduleId: string;
    moduleName: string;
    topicId: string;
    topicName: string;
  } | null;
  profile: {
    program: string | null;
    branch: string | null;
    semester: string | null;
    semesterEndDate: string | null;
  } | null;
}

function RadialProgress({
  value,
  size = 86,
  strokeWidth = 7,
  color = "#7C3AED",
  label,
}: {
  value: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
  label?: string;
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
          stroke="rgba(124, 58, 237, 0.14)"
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
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-sm font-bold text-foreground leading-none">
          {clamped}%
        </span>
        {label && (
          <span className="text-[9px] uppercase tracking-wider text-muted-foreground mt-0.5">
            {label}
          </span>
        )}
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { data: session } = useSession();
  const { aiEnabled } = useAiStatus();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState<number>(0);
  const [newTodoTitle, setNewTodoTitle] = useState("");
  const [addingTodo, setAddingTodo] = useState(false);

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
  const nextTopic = data?.nextStudyTarget;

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
        label: `Study: ${nextTopic.topicName.slice(0, 28)}${nextTopic.topicName.length > 28 ? "…" : ""}`,
        href: `/chat?study=1&subjectId=${encodeURIComponent(nextTopic.subjectId)}&moduleId=${encodeURIComponent(nextTopic.moduleId)}&topicId=${encodeURIComponent(nextTopic.topicId)}`,
      };
    }
    if ((stats?.pendingDeadlines ?? 0) > 0) {
      return {
        label: aiEnabled ? "Open Assignment Solver" : "View Deadlines",
        href: "/deadlines",
      };
    }
    return aiEnabled
      ? { label: "Launch AI Tutor", href: "/chat" }
      : { label: "Open Syllabus Progress", href: "/progress" };
  }, [aiEnabled, nextTopic, stats]);

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="h-12 w-72 rounded-xl shimmer" />
        <div className="h-44 rounded-2xl shimmer" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 h-72 rounded-2xl shimmer" />
          <div className="lg:col-span-5 h-72 rounded-2xl shimmer" />
        </div>
      </div>
    );
  }

  const deadlinesCard = (
    <div key="deadlines" className="studio-shell flex flex-col">
      <div className="px-5 py-3.5 border-b border-glass-border/60 bg-muted/20 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Target className="h-4 w-4 text-fuchsia-400 shrink-0" />
          <h3 className="font-semibold text-sm truncate">Upcoming Deadlines</h3>
          <Badge variant="outline" className="text-[10px]">
            {stats?.pendingDeadlines ?? 0}
          </Badge>
        </div>
        <Button variant="ghost" size="sm" className="h-7 text-xs" asChild>
          <Link href="/deadlines">
            Manage <ArrowRight className="h-3 w-3" />
          </Link>
        </Button>
      </div>

      <div className="p-4 sm:p-5">
        {data?.upcomingDeadlines.length === 0 ? (
          <div className="rounded-xl border border-dashed border-glass-border/70 p-6 flex flex-col items-center justify-center text-center space-y-2.5">
            <Target className="h-7 w-7 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              No pending deadlines right now.
            </p>
            <Button size="sm" variant="outline" asChild>
              <Link href="/deadlines">
                <Plus className="h-3.5 w-3.5" /> Add Deadline
              </Link>
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            {data?.upcomingDeadlines.map((d) => (
              <div
                key={d.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-glass-border/70 bg-muted/35 p-3 hover:border-primary/40 transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    onClick={() => toggleDeadlineDone(d.id, d.status)}
                    className="text-muted-foreground hover:text-primary transition-colors cursor-pointer shrink-0"
                    title="Mark as completed"
                  >
                    {d.status === "COMPLETED" ? (
                      <CheckCircle2 className="h-4.5 w-4.5 text-emerald-400" />
                    ) : (
                      <Circle className="h-4.5 w-4.5" />
                    )}
                  </button>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">
                      {d.title}
                    </p>
                    <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-0.5 flex-wrap">
                      <span>{d.deadlineType.replace("_", " ")}</span>
                      {d.subject && (
                        <>
                          <span>•</span>
                          <span className="inline-flex items-center gap-1">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: d.subject.color }}
                            />
                            {d.subject.code || d.subject.name}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Badge className={getPriorityColor(d.priority)}>
                    {d.priority}
                  </Badge>
                  <span
                    className={`text-xs font-medium ${getDeadlineColor(d.dueAt)}`}
                  >
                    {formatRelativeTime(d.dueAt)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const scheduleCard = (
    <div key="schedule" className="studio-shell flex flex-col">
      <div className="px-5 py-3.5 border-b border-glass-border/60 bg-muted/20 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <CalendarIcon className="h-4 w-4 text-indigo-400 shrink-0" />
          <h3 className="font-semibold text-sm truncate">
            {data?.todayEvents.length ? "Today's Schedule" : "Upcoming Classes"}
          </h3>
          {scheduleEvents.length > 0 && (
            <Badge variant="outline" className="text-[10px]">
              {scheduleEvents.length}
            </Badge>
          )}
        </div>
        <Button variant="ghost" size="sm" className="h-7 text-xs" asChild>
          <Link href="/calendar">
            Timetable <ArrowRight className="h-3 w-3" />
          </Link>
        </Button>
      </div>

      <div className="p-4 sm:p-5">
        {scheduleEvents.length === 0 ? (
          <div className="rounded-xl border border-dashed border-glass-border/70 p-6 flex flex-col items-center justify-center text-center space-y-2.5">
            <CalendarClock className="h-7 w-7 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              No upcoming lectures or exams.
            </p>
            <Button size="sm" variant="outline" asChild>
              <Link href="/calendar">Open Calendar</Link>
            </Button>
          </div>
        ) : (
          <div className="relative pl-4 space-y-2 before:content-[''] before:absolute before:left-[5px] before:top-2 before:bottom-2 before:w-px before:bg-gradient-to-b before:from-primary/60 before:via-glass-border before:to-transparent max-h-[340px] overflow-y-auto pr-1">
            {scheduleEvents.map((ev) => {
              const startMs = new Date(ev.startAt).getTime();
              const endMs = new Date(ev.endAt).getTime();
              const isLiveNow =
                nowMs > 0 && !ev.allDay && startMs <= nowMs && endMs > nowMs;
              return (
                <div
                  key={ev.occurrenceId || ev.id}
                  className={cn(
                    "relative flex items-start justify-between gap-3 rounded-xl border bg-muted/35 p-3 transition-colors",
                    isLiveNow
                      ? "border-primary/60 bg-primary/10"
                      : "border-glass-border/70",
                  )}
                >
                  <span
                    className={cn(
                      "absolute -left-[15px] top-3.5 h-2.5 w-2.5 rounded-full ring-4 ring-background",
                      isLiveNow && "animate-pulse",
                    )}
                    style={{ backgroundColor: ev.color || "#7C3AED" }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="text-sm font-medium text-foreground truncate">
                        {ev.title}
                      </p>
                      {isLiveNow && (
                        <Badge className="text-[9px] px-1.5 py-0 bg-primary text-white">
                          LIVE
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-2.5 text-[11px] text-muted-foreground mt-0.5 flex-wrap">
                      <span>
                        {ev.allDay
                          ? `${formatDate(ev.startAt)} • All day`
                          : formatDateTime(ev.startAt)}
                      </span>
                      {ev.location && (
                        <span className="inline-flex items-center gap-1 text-accent">
                          <MapPin className="h-3 w-3" />
                          {ev.location}
                        </span>
                      )}
                    </div>
                  </div>
                  <Badge variant="outline" className="text-[10px] shrink-0">
                    {ev.eventType}
                  </Badge>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  const todosCard = (
    <div key="todos" className="studio-shell flex flex-col">
      <div className="px-5 py-3.5 border-b border-glass-border/60 bg-muted/20 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <CheckSquare className="h-4 w-4 text-emerald-400 shrink-0" />
          <h3 className="font-semibold text-sm truncate">Quick Tasks</h3>
          <Badge variant="outline" className="text-[10px]">
            {stats?.pendingTodosCount ?? 0}
          </Badge>
        </div>
        <Button variant="ghost" size="sm" className="h-7 text-xs" asChild>
          <Link href="/utils">
            Utilities <ArrowRight className="h-3 w-3" />
          </Link>
        </Button>
      </div>

      <div className="p-4 sm:p-5 space-y-3">
        <form onSubmit={handleQuickAddTodo} className="flex items-center gap-2">
          <Input
            value={newTodoTitle}
            onChange={(e) => setNewTodoTitle(e.target.value)}
            placeholder="Add a quick study task..."
            className="h-8 text-xs"
          />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            className="h-8 px-2.5 shrink-0"
            disabled={addingTodo || !newTodoTitle.trim()}
          >
            <Plus className="h-3.5 w-3.5" />
          </Button>
        </form>

        {!data?.todos || data.todos.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-3">
            No pending tasks — add one above or use Utilities.
          </p>
        ) : (
          <div className="space-y-1.5">
            {data.todos.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between gap-2.5 rounded-lg border border-glass-border/60 bg-muted/30 px-3 py-2 hover:border-primary/35 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => toggleTodoDone(t.id, t.isCompleted)}
                  className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer flex-1"
                >
                  <Circle className="h-4 w-4 text-muted-foreground hover:text-primary shrink-0" />
                  <span className="text-xs font-medium text-foreground truncate">
                    {t.title}
                  </span>
                </button>
                <Badge variant="outline" className="text-[9px] shrink-0">
                  {t.category}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const practiceCard = aiEnabled ? (
    <div key="practice" className="studio-shell flex flex-col">
      <div className="px-5 py-3.5 border-b border-glass-border/60 bg-muted/20 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Brain className="h-4 w-4 text-amber-400 shrink-0" />
          <h3 className="font-semibold text-sm truncate">Practice &amp; Retention</h3>
        </div>
        <Button variant="ghost" size="sm" className="h-7 text-xs" asChild>
          <Link href="/practice">
            Practice <ArrowRight className="h-3 w-3" />
          </Link>
        </Button>
      </div>

      <div className="p-4 sm:p-5 space-y-3">
        <div className="grid grid-cols-2 gap-2.5">
          <Link
            href="/practice"
            className="rounded-xl border border-glass-border/70 bg-muted/35 p-3 hover:border-primary/40 transition-colors"
          >
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Cards Due
            </p>
            <p className="text-lg font-bold text-foreground mt-0.5">
              {stats?.dueFlashcardsCount ?? 0}
            </p>
            <p className="text-[11px] text-accent">
              {data?.flashcardDecks?.length ?? 0} deck(s)
            </p>
          </Link>
          <Link
            href="/practice?tab=exams"
            className="rounded-xl border border-glass-border/70 bg-muted/35 p-3 hover:border-primary/40 transition-colors"
          >
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Mock Exams
            </p>
            <p className="text-lg font-bold text-foreground mt-0.5">
              {stats?.mockExamsCount ?? 0}
            </p>
            <p className="text-[11px] text-muted-foreground truncate">
              {data?.recentMockExams?.[0]?.score !== null &&
              data?.recentMockExams?.[0]
                ? `Last: ${data.recentMockExams[0].score}/${data.recentMockExams[0].totalMarks}`
                : "PYQ practice"}
            </p>
          </Link>
        </div>

        {data?.flashcardDecks && data.flashcardDecks.length > 0 && (
          <div className="space-y-1.5">
            {data.flashcardDecks.slice(0, 2).map((deck) => (
              <Link
                key={deck.id}
                href="/practice"
                className="flex items-center justify-between gap-2 rounded-lg border border-glass-border/60 bg-muted/25 px-3 py-2 text-xs hover:border-primary/35 transition-colors"
              >
                <span className="font-medium text-foreground truncate">
                  {deck.title}
                </span>
                <span className="text-[11px] text-muted-foreground shrink-0">
                  {deck._count.cards} cards
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  ) : null;

  const subjectsCard = (
    <div key="subjects" className="studio-shell flex flex-col">
      <div className="px-5 py-3.5 border-b border-glass-border/60 bg-muted/20 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="h-4 w-4 text-emerald-400 shrink-0" />
          <h3 className="font-semibold text-sm truncate">Subject Mastery</h3>
        </div>
        <Button variant="ghost" size="sm" className="h-7 text-xs" asChild>
          <Link href="/progress">
            Syllabus <ArrowRight className="h-3 w-3" />
          </Link>
        </Button>
      </div>

      <div className="p-4 sm:p-5">
        {data?.subjectProgress.length === 0 ? (
          <div className="rounded-xl border border-dashed border-glass-border/70 p-6 flex flex-col items-center justify-center text-center space-y-2.5">
            <p className="text-sm text-muted-foreground">No subjects tracked yet.</p>
            <Button size="sm" variant="outline" asChild>
              <Link href="/progress">Add Subjects</Link>
            </Button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {data?.subjectProgress.map((sub) => (
              <Link
                key={sub.id}
                href="/progress"
                className="block rounded-xl border border-glass-border/70 bg-muted/30 p-3 hover:border-primary/40 transition-colors space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: sub.color }}
                    />
                    <span className="text-xs font-semibold text-foreground truncate">
                      {sub.name}
                    </span>
                  </div>
                  <span className="text-xs font-mono text-foreground shrink-0">
                    {sub.percentage}%
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <Progress value={sub.percentage} className="h-1.5 flex-1" />
                  <span className="text-[10px] text-muted-foreground shrink-0">
                    {sub.completedTopics}/{sub.totalTopics}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const notesAndChatsCard = (
    <div key="notes" className="studio-shell flex flex-col">
      <div className="px-5 py-3.5 border-b border-glass-border/60 bg-muted/20 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="h-4 w-4 text-violet-400 shrink-0" />
          <h3 className="font-semibold text-sm truncate">
            {aiEnabled ? "Course Files & Tutor" : "Recent Course Files"}
          </h3>
        </div>
        <Button variant="ghost" size="sm" className="h-7 text-xs" asChild>
          <Link href="/notes">
            Vault <ArrowRight className="h-3 w-3" />
          </Link>
        </Button>
      </div>

      <div className="p-4 sm:p-5 space-y-3">
        {data?.recentNotes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-glass-border/70 p-5 text-center space-y-2">
            <p className="text-xs text-muted-foreground">
              No lecture PDFs uploaded yet.
            </p>
            <Button size="sm" variant="outline" asChild>
              <Link href="/notes">Upload Notes</Link>
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            {data?.recentNotes.map((note) => (
              <div
                key={note.id}
                className="flex items-center justify-between gap-2.5 rounded-xl border border-glass-border/70 bg-muted/30 p-2.5 hover:border-primary/35 transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="h-8 w-8 rounded-lg flex items-center justify-center shrink-0 border border-glass-border/60"
                    style={{
                      backgroundColor: note.subject?.color
                        ? `${note.subject.color}20`
                        : "rgba(124, 58, 237, 0.15)",
                    }}
                  >
                    <FileText
                      className="h-3.5 w-3.5"
                      style={{ color: note.subject?.color || "#A78BFA" }}
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium truncate">{note.title}</p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {formatFileSize(note.fileSize)} •{" "}
                      {note.subject?.name || "Uncategorized"}
                    </p>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 shrink-0"
                  asChild
                >
                  <a href={`/api/notes/${note.id}/download`} title="Download">
                    <Download className="h-3.5 w-3.5" />
                  </a>
                </Button>
              </div>
            ))}
          </div>
        )}

        {aiEnabled && data?.recentChats && data.recentChats.length > 0 && (
          <div className="pt-2 border-t border-glass-border/50 space-y-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <MessageSquare className="h-3 w-3 text-primary" />
              Recent AI Tutor Sessions
            </p>
            {data.recentChats.slice(0, 2).map((chat) => (
              <Link
                key={chat.id}
                href={`/chat?threadId=${encodeURIComponent(chat.id)}`}
                className="flex items-center justify-between gap-2 rounded-lg border border-glass-border/50 bg-background/40 px-2.5 py-1.5 text-xs hover:border-primary/40 transition-colors"
              >
                <span className="truncate font-medium text-foreground">
                  {chat.topic?.name || chat.title}
                </span>
                <span className="text-[10px] text-muted-foreground shrink-0">
                  Resume →
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col sm:flex-row sm:items-end justify-between gap-4"
      >
        <div>
          <StudyHeroEmblem
            icon={GraduationCap}
            eyebrow="Academic Workspace"
            accentColor="violet"
          />
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-bold text-foreground">
              Welcome back, <span className="gradient-text">{firstName}</span>
            </h1>
            {data?.profile?.program && (
              <Badge variant="default" className="text-xs">
                {[
                  data.profile.program,
                  data.profile.branch,
                  data.profile.semester ? `Sem ${data.profile.semester}` : null,
                ]
                  .filter(Boolean)
                  .join(" • ")}
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            {new Intl.DateTimeFormat("en-IN", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            }).format(new Date())}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <AiLogsButton size="sm" variant="outline" className="h-9" />
          <Button variant="outline" size="sm" className="h-9" asChild>
            <Link href="/deadlines">
              <Plus className="h-3.5 w-3.5" />
              Deadlines
            </Link>
          </Button>
          {aiEnabled && (
            <Button variant="glow" size="sm" className="h-9" asChild>
              <Link href="/chat">
                <BookOpen className="h-3.5 w-3.5" />
                AI Tutor
              </Link>
            </Button>
          )}
        </div>
      </motion.div>

      {/* Top Overview Studio Shell */}
      <div className="studio-shell gradient-border">
        <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          <div className="lg:col-span-7 space-y-3">
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                {nextTopic ? `Next Syllabus Milestone • ${nextTopic.subjectName}` : "Study Overview"}
              </p>
              <h2 className="text-xl sm:text-2xl font-bold text-foreground leading-snug">
                {nextTopic
                  ? nextTopic.topicName
                  : (stats?.pendingDeadlines ?? 0) > 0
                    ? `${stats?.pendingDeadlines} Pending Deadline${stats?.pendingDeadlines === 1 ? "" : "s"} to Track`
                    : "Stay on Top of Your Semester"}
              </h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                {nextTopic
                  ? aiEnabled
                    ? `${nextTopic.moduleName} — pick up cleanly from your syllabus notes or launch a guided explanation.`
                    : `${nextTopic.moduleName} — continue checking off topics in Progress.`
                  : "Manage deadlines, course syllabus, timetables, and study notes from one place."}
              </p>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap pt-0.5">
              <Button variant="glow" size="sm" asChild>
                <Link href={heroPrimaryCta.href}>
                  <Sparkles className="h-3.5 w-3.5" />
                  {heroPrimaryCta.label}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link href="/pomodoro">
                  <Clock className="h-3.5 w-3.5 text-primary" /> Focus Timer
                </Link>
              </Button>
              {aiEnabled ? (
                <Button variant="outline" size="sm" asChild>
                  <Link href="/practice">
                    <Brain className="h-3.5 w-3.5 text-amber-400" /> Practice Studio
                  </Link>
                </Button>
              ) : (
                <Button variant="outline" size="sm" asChild>
                  <Link href="/notes">
                    <FileText className="h-3.5 w-3.5 text-violet-400" /> Notes Vault
                  </Link>
                </Button>
              )}
            </div>
          </div>

          {/* Right: Syllabus Ring + 4 Compact Stat Tiles */}
          <div className="lg:col-span-5 flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-4 rounded-2xl border border-glass-border/70 bg-muted/25 p-4">
            <RadialProgress
              value={stats?.overallProgress ?? 0}
              size={92}
              strokeWidth={8}
              color="#8B5CF6"
              label="Syllabus"
            />
            <div className="grid grid-cols-2 gap-2 flex-1 w-full">
              <Link
                href="/deadlines"
                className="rounded-xl border border-glass-border/60 bg-background/40 p-2.5 hover:border-primary/40 transition-colors"
              >
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Deadlines
                </p>
                <p className="text-lg font-bold text-foreground mt-0.5">
                  {stats?.pendingDeadlines ?? 0}
                </p>
              </Link>
              <Link
                href="/calendar"
                className="rounded-xl border border-glass-border/60 bg-background/40 p-2.5 hover:border-primary/40 transition-colors"
              >
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Classes Today
                </p>
                <p className="text-lg font-bold text-foreground mt-0.5">
                  {stats?.todayEventsCount ?? 0}
                </p>
              </Link>
              <Link
                href="/pomodoro"
                className="rounded-xl border border-glass-border/60 bg-background/40 p-2.5 hover:border-primary/40 transition-colors"
              >
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Focus (7d)
                </p>
                <p className="text-lg font-bold text-foreground mt-0.5">
                  {stats?.weeklyFocusMinutes ?? 0}m
                </p>
              </Link>
              {aiEnabled ? (
                <Link
                  href="/practice"
                  className="rounded-xl border border-glass-border/60 bg-background/40 p-2.5 hover:border-primary/40 transition-colors"
                >
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Cards Due
                  </p>
                  <p className="text-lg font-bold text-foreground mt-0.5">
                    {stats?.dueFlashcardsCount ?? 0}
                  </p>
                </Link>
              ) : (
                <Link
                  href="/notes"
                  className="rounded-xl border border-glass-border/60 bg-background/40 p-2.5 hover:border-primary/40 transition-colors"
                >
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Course Notes
                  </p>
                  <p className="text-lg font-bold text-foreground mt-0.5">
                    {stats?.notesCount ?? 0}
                  </p>
                </Link>
              )}
            </div>
          </div>
        </div>

        {/* Sleek Full-Width Semester Pacing Footer Bar */}
        <div className="border-t border-glass-border/60 bg-muted/20 px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">
              Semester Pacing:
            </span>
            <span>
              <strong className="text-foreground">
                {stats?.completedTopics ?? 0}/{stats?.totalTopics ?? 0}
              </strong>{" "}
              topics covered
            </span>
            <span>•</span>
            {stats?.daysLeft !== null && stats?.daysLeft !== undefined ? (
              <span>
                <strong className="text-accent">
                  {stats.topicsPerDay} topics/day
                </strong>{" "}
                needed ({stats.daysLeft}d to target)
              </span>
            ) : (
              <span>
                {stats?.remainingTopics ?? 0} remaining —{" "}
                <Link
                  href="/profile"
                  className="text-accent underline underline-offset-4"
                >
                  set target exam date
                </Link>
              </span>
            )}
            <span>•</span>
            <span>
              Today&apos;s focus:{" "}
              <strong className="text-foreground">
                {stats?.todayFocusMinutes ?? 0}m
              </strong>
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <div className="w-36 hidden sm:block">
              <Progress value={stats?.overallProgress ?? 0} className="h-2" />
            </div>
            <span className="text-xs font-mono text-muted-foreground">
              {stats?.overallProgress ?? 0}%
            </span>
            <Button variant="outline" size="sm" className="h-7 text-xs" asChild>
              <Link href="/progress">Roadmap</Link>
            </Button>
          </div>
        </div>
      </div>

      {/* Focus Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 space-y-5">
          {deadlinesCard}
          {scheduleCard}
          {todosCard}
        </div>
        <div className="lg:col-span-5 space-y-5">
          {subjectsCard}
          {practiceCard}
          {notesAndChatsCard}
        </div>
      </div>
    </div>
  );
}
