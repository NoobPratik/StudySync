import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";

function computeConsecutiveStreak(daySet: Set<string>): number {
  if (daySet.size === 0) return 0;
  let streak = 0;
  const cursor = new Date();
  // Allow streak to start today or yesterday so daytime users keep yesterday's streak
  const todayKey = cursor.toISOString().slice(0, 10);
  if (!daySet.has(todayKey)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (true) {
    const key = cursor.toISOString().slice(0, 10);
    if (!daySet.has(key)) break;
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export async function GET(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [myOnline, myProfile] = await Promise.all([
    prisma.onlineProfile.findUnique({ where: { userId: user.id } }),
    prisma.profile.findUnique({
      where: { userId: user.id },
      select: { branch: true, semester: true },
    }),
  ]);

  if (!myOnline?.onlineEnabled || !myOnline.showOnLeaderboard) {
    return NextResponse.json({
      onlineEnabled: Boolean(myOnline?.onlineEnabled),
      showOnLeaderboard: Boolean(myOnline?.showOnLeaderboard ?? true),
      entries: [],
      myEntry: null,
    });
  }

  const sp = request.nextUrl.searchParams;
  const windowParam = sp.get("window") || "30d";
  const scopeParam = sp.get("scope") || "all";

  const now = new Date();
  const since =
    windowParam === "7d"
      ? new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
      : windowParam === "30d"
        ? new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
        : null;

  const participants = await prisma.onlineProfile.findMany({
    where: {
      onlineEnabled: true,
      showOnLeaderboard: true,
    },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          image: true,
          profile: {
            select: { branch: true, year: true, semester: true, institution: true },
          },
          pomodoroSessions: {
            where: {
              sessionType: "FOCUS",
              ...(since ? { completedAt: { gte: since } } : {}),
            },
            select: { duration: true, completedAt: true },
          },
          subjects: {
            include: {
              modules: {
                include: {
                  topics: {
                    select: { isCompleted: true, completedAt: true },
                  },
                },
              },
            },
          },
          deadlines: {
            where: {
              status: "COMPLETED",
              ...(since ? { updatedAt: { gte: since } } : {}),
            },
            select: { id: true },
          },
        },
      },
    },
  });

  const scoped = participants.filter((p) => {
    if (scopeParam !== "cohort") return true;
    if (p.userId === user.id) return true;
    if (
      myProfile?.branch &&
      p.user.profile?.branch &&
      myProfile.branch.toLowerCase() !== p.user.profile.branch.toLowerCase()
    ) {
      return false;
    }
    return true;
  });

  const entries = scoped
    .map((p) => {
      const focusMinutes = Math.round(
        p.user.pomodoroSessions.reduce((acc, s) => acc + s.duration, 0) / 60,
      );
      const focusSessionsCount = p.user.pomodoroSessions.length;

      let totalTopics = 0;
      let totalCompletedTopicsAll = 0;
      let windowTopicsCompleted = 0;
      const activeDaySet = new Set<string>();

      for (const s of p.user.pomodoroSessions) {
        activeDaySet.add(s.completedAt.toISOString().slice(0, 10));
      }

      for (const sub of p.user.subjects) {
        for (const mod of sub.modules) {
          for (const t of mod.topics) {
            totalTopics++;
            if (t.isCompleted) {
              totalCompletedTopicsAll++;
              if (t.completedAt) {
                if (!since || t.completedAt >= since) {
                  windowTopicsCompleted++;
                }
                activeDaySet.add(t.completedAt.toISOString().slice(0, 10));
              } else if (!since) {
                windowTopicsCompleted++;
              }
            }
          }
        }
      }

      const syllabusPercent =
        totalTopics > 0
          ? Math.round((totalCompletedTopicsAll / totalTopics) * 100)
          : 0;
      const activeDays = activeDaySet.size;
      const streak = computeConsecutiveStreak(activeDaySet);
      const deadlinesCompleted = p.user.deadlines.length;
      const focusHours = focusMinutes / 60;

      const score = Math.round(
        activeDays * 20 +
          streak * 15 +
          focusHours * 10 +
          windowTopicsCompleted * 8 +
          deadlinesCompleted * 6,
      );

      return {
        userId: p.userId,
        isMe: p.userId === user.id,
        displayName: p.displayName?.trim() || p.user.name,
        branch: p.user.profile?.branch || null,
        year: p.user.profile?.year || null,
        semester: p.user.profile?.semester || null,
        focusMinutes,
        focusSessionsCount,
        topicsCompleted: windowTopicsCompleted,
        syllabusPercent,
        deadlinesCompleted,
        activeDays,
        streak,
        score,
      };
    })
    .sort((a, b) => b.score - a.score)
    .map((entry, idx) => ({
      rank: idx + 1,
      ...entry,
    }));

  return NextResponse.json({
    onlineEnabled: true,
    showOnLeaderboard: true,
    window: windowParam,
    entries,
    myEntry: entries.find((e) => e.isMe) || null,
  });
}
