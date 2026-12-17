"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Trophy,
  Flame,
  Clock,
  CheckCircle2,
  CalendarDays,
  Medal,
  Crown,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { SegmentedControl } from "@/components/ui/studio-controls";
import { OnlineOptInGate } from "@/components/online-opt-in-gate";
import { AnimatedNumber, SpotlightCard } from "@/components/ui/spatial-primitives";
import { cn } from "@/lib/utils";

interface LeaderboardEntry {
  rank: number;
  userId: string;
  isMe: boolean;
  displayName: string;
  branch: string | null;
  year: string | null;
  semester: string | null;
  focusMinutes: number;
  focusSessionsCount: number;
  topicsCompleted: number;
  syllabusPercent: number;
  deadlinesCompleted: number;
  activeDays: number;
  streak: number;
  score: number;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("");
}

export default function LeaderboardPage() {
  const [loading, setLoading] = useState(true);
  const [onlineEnabled, setOnlineEnabled] = useState(false);
  const [showOnLeaderboard, setShowOnLeaderboard] = useState(true);
  const [windowRange, setWindowRange] = useState<"7d" | "30d" | "all">("30d");
  const [scope, setScope] = useState<"all" | "cohort">("all");
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [myEntry, setMyEntry] = useState<LeaderboardEntry | null>(null);

  const loadLeaderboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/online/leaderboard?window=${windowRange}&scope=${scope}`,
      );
      if (!res.ok) throw new Error();
      const d = await res.json();
      setOnlineEnabled(Boolean(d.onlineEnabled));
      setShowOnLeaderboard(Boolean(d.showOnLeaderboard));
      setEntries(d.entries || []);
      setMyEntry(d.myEntry || null);
    } catch {
      toast.error("Failed to load consistency leaderboard");
    } finally {
      setLoading(false);
    }
  }, [windowRange, scope]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadLeaderboard();
    }, 0);
    return () => clearTimeout(t);
  }, [loadLeaderboard]);

  const topThree = entries.slice(0, 3);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Trophy}
        eyebrow="Consistency & Streaks"
        accentColor="amber"
        title={
          <>
            Consistency <span className="gradient-text">Leaderboard</span>
          </>
        }
        description="Track daily streaks, Pomodoro focus sessions, and syllabus progress across opted-in students."
      />

      {!loading && (!onlineEnabled || !showOnLeaderboard) ? (
        <OnlineOptInGate
          featureName="Consistency Leaderboard"
          reason={!onlineEnabled ? "disabled" : "subfeature_off"}
          description="Enable Online Mode & Leaderboard Rank in Settings to benchmark your daily study streaks, focus time, and syllabus mastery against peers."
          highlights={[
            "Rewards daily showing-up streaks over cramming",
            "Combines focus sessions, syllabus topics & deadlines",
            "Filter by 7 days, 30 days, all-time, or branch cohort",
            "Private by default — visible only after opt-in",
          ]}
        />
      ) : (
        <>
          {/* Unified Filter Controls */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <SegmentedControl
              value={windowRange}
              onChange={setWindowRange}
              options={[
                { value: "7d", label: "Last 7 Days" },
                { value: "30d", label: "Last 30 Days" },
                { value: "all", label: "All Time" },
              ]}
            />
            <SegmentedControl
              value={scope}
              onChange={setScope}
              options={[
                { value: "all", label: "All Students" },
                { value: "cohort", label: "My Branch" },
              ]}
            />
          </div>

          {/* Personal Standing Spotlight */}
          {myEntry && (
            <div className="studio-shell gradient-border">
              <div className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                <div className="flex items-center gap-4 min-w-0">
                  <div className="h-12 w-12 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-300 font-bold text-base shrink-0 tabular-nums">
                    #{myEntry.rank}
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-base font-bold text-foreground truncate">
                        {myEntry.displayName}
                      </h2>
                      <Badge variant="default" className="text-[10px]">
                        Your Standing
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Score = (Active Days × 20) + (Streak × 15) + (Focus Hrs ×
                      10) + (Topics × 8) + (Deadlines × 6)
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 shrink-0">
                  <div className="rounded-xl border border-glass-border bg-white/[0.03] px-3.5 py-2 text-center">
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Streak
                    </p>
                    <p className="text-sm font-bold text-amber-300 tabular-nums mt-0.5">
                      {myEntry.streak} days
                    </p>
                  </div>
                  <div className="rounded-xl border border-glass-border bg-white/[0.03] px-3.5 py-2 text-center">
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Focus
                    </p>
                    <p className="text-sm font-bold text-foreground tabular-nums mt-0.5">
                      {myEntry.focusMinutes}m
                    </p>
                  </div>
                  <div className="rounded-xl border border-glass-border bg-white/[0.03] px-3.5 py-2 text-center">
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Syllabus
                    </p>
                    <p className="text-sm font-bold text-emerald-300 tabular-nums mt-0.5">
                      {myEntry.syllabusPercent}%
                    </p>
                  </div>
                  <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-center">
                    <p className="text-[10px] uppercase tracking-wider text-amber-200/80">
                      Points
                    </p>
                    <p className="text-sm font-bold text-amber-300 tabular-nums mt-0.5">
                      {myEntry.score} pts
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Top 3 Podium Cards */}
          {!loading && topThree.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {topThree.map((entry) => {
                const isFirst = entry.rank === 1;
                const isSecond = entry.rank === 2;
                return (
                  <SpotlightCard
                    key={entry.userId}
                    tilt
                    className={cn(
                      "p-5 space-y-4 relative",
                      isFirst
                        ? "border-amber-400/55 bg-gradient-to-b from-amber-500/[0.12] to-transparent"
                        : isSecond
                          ? "border-slate-300/40 bg-gradient-to-b from-slate-300/[0.08] to-transparent"
                          : "border-orange-400/40 bg-gradient-to-b from-orange-500/[0.08] to-transparent",
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={cn(
                            "h-10 w-10 rounded-full border flex items-center justify-center text-xs font-bold shrink-0",
                            isFirst
                              ? "bg-amber-500/20 border-amber-400/50 text-amber-300"
                              : isSecond
                                ? "bg-slate-300/15 border-slate-300/40 text-slate-200"
                                : "bg-orange-500/15 border-orange-400/40 text-orange-300",
                          )}
                        >
                          {initials(entry.displayName)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="text-sm font-bold text-foreground truncate">
                              {entry.displayName}
                            </p>
                            {entry.isMe && (
                              <Badge variant="default" className="text-[10px]">
                                You
                              </Badge>
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {[
                              entry.branch,
                              entry.year ? `${entry.year} Yr` : null,
                            ]
                              .filter(Boolean)
                              .join(" • ") || "StudySync Learner"}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 rounded-lg border border-glass-border bg-white/[0.04] px-2.5 py-1 text-xs font-bold shrink-0">
                        {isFirst ? (
                          <Crown className="h-3.5 w-3.5 text-amber-300" />
                        ) : (
                          <Medal
                            className={cn(
                              "h-3.5 w-3.5",
                              isSecond ? "text-slate-200" : "text-orange-300",
                            )}
                          />
                        )}
                        <span className="tabular-nums">#{entry.rank}</span>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-muted-foreground">
                          Syllabus Mastery
                        </span>
                        <span className="tabular-nums font-semibold text-foreground">
                          {entry.syllabusPercent}%
                        </span>
                      </div>
                      <Progress value={entry.syllabusPercent} />
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-glass-border/50 text-xs">
                      <span className="flex items-center gap-1 text-amber-300 font-medium tabular-nums">
                        <Flame className="h-3.5 w-3.5" />
                        {entry.streak}d streak
                      </span>
                      <span className="text-muted-foreground tabular-nums">
                        {entry.focusMinutes}m focus
                      </span>
                      <span className="font-bold text-foreground tabular-nums">
                        <AnimatedNumber value={entry.score} suffix=" pts" />
                      </span>
                    </div>
                  </SpotlightCard>
                );
              })}
            </div>
          )}

          {/* Full Standings Table */}
          <div className="studio-shell">
            <div className="px-5 py-4 border-b border-glass-border/60 bg-muted/20 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">
                Full Consistency Rankings ({entries.length})
              </h2>
              <span className="text-xs text-muted-foreground">
                Updated live from completed sessions &amp; topics
              </span>
            </div>

            {loading ? (
              <div className="p-5 space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="h-14 rounded-xl shimmer" />
                ))}
              </div>
            ) : entries.length === 0 ? (
              <p className="text-xs text-muted-foreground py-10 text-center">
                No opted-in students appear in this scope yet.
              </p>
            ) : (
              <div className="divide-y divide-glass-border/50">
                {entries.map((entry) => (
                  <div
                    key={entry.userId}
                    className={cn(
                      "px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 transition-colors",
                      entry.isMe
                        ? "bg-primary/[0.07]"
                        : "hover:bg-white/[0.02]",
                    )}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <span className="w-7 text-xs font-bold text-muted-foreground tabular-nums shrink-0">
                        #{entry.rank}
                      </span>
                      <div className="h-8 w-8 rounded-full bg-primary/15 border border-primary/35 flex items-center justify-center text-[11px] font-bold text-accent shrink-0">
                        {initials(entry.displayName)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-foreground truncate">
                            {entry.displayName}
                          </span>
                          {entry.isMe && (
                            <Badge variant="default" className="text-[10px]">
                              You
                            </Badge>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {[
                            entry.branch,
                            entry.year ? `${entry.year} Yr` : null,
                            entry.semester ? `Sem ${entry.semester}` : null,
                          ]
                            .filter(Boolean)
                            .join(" • ") || "Student"}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-4 flex-wrap text-xs tabular-nums">
                      <span className="flex items-center gap-1.5 text-muted-foreground">
                        <CalendarDays className="h-3.5 w-3.5 text-sky-400" />
                        {entry.activeDays}d active
                      </span>
                      <span className="flex items-center gap-1.5 text-amber-300">
                        <Flame className="h-3.5 w-3.5" />
                        {entry.streak}d streak
                      </span>
                      <span className="flex items-center gap-1.5 text-muted-foreground">
                        <Clock className="h-3.5 w-3.5 text-primary" />
                        {entry.focusMinutes}m ({entry.focusSessionsCount})
                      </span>
                      <span className="flex items-center gap-1.5 text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {entry.topicsCompleted} topics ({entry.syllabusPercent}%)
                      </span>
                      <Badge variant="outline" className="font-bold min-w-[72px] justify-center">
                        {entry.score} pts
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
