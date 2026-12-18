import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";
import { expandCalendarEvents } from "@/lib/calendar-recurrence";
import { getZonedDayBounds, resolveTimeZone } from "@/lib/timezone";
import { ensureActiveTerm } from "@/lib/terms";

const DEFAULT_CARD_ORDER = [
  "deadlines",
  "schedule",
  "pacing",
  "subjects",
  "notes",
];

type StudyActivityReason =
  | "chat"
  | "topic"
  | "pomodoro"
  | "flashcards"
  | "mock_exam"
  | "archetypes"
  | "notes"
  | "syllabus";

const ACTIVITY_PRIORITY: Record<StudyActivityReason, number> = {
  chat: 7,
  topic: 6,
  pomodoro: 5,
  flashcards: 4,
  mock_exam: 3,
  archetypes: 2,
  notes: 1,
  syllabus: 0,
};

interface StudyActivityEvent {
  subjectId: string;
  moduleId?: string | null;
  topicId?: string | null;
  completedTopicOrder?: number | null;
  at: Date;
  reason: StudyActivityReason;
}

interface SubjectWithSyllabus {
  id: string;
  name: string;
  code: string | null;
  color: string;
  modules: Array<{
    id: string;
    name: string;
    order: number;
    topics: Array<{
      id: string;
      name: string;
      order: number;
      isCompleted: boolean;
      completedAt: Date | null;
    }>;
  }>;
}

interface StudyTarget {
  subjectId: string;
  subjectName: string;
  subjectCode: string | null;
  subjectColor: string;
  moduleId: string;
  moduleName: string;
  topicId: string;
  topicName: string;
  activitySource: StudyActivityReason;
  lastStudiedAt: string | null;
  isActiveSubject: boolean;
}

function findNextTopicAcrossModules(
  modules: SubjectWithSyllabus["modules"],
  startIdx: number,
): { mod: SubjectWithSyllabus["modules"][number]; topic: SubjectWithSyllabus["modules"][number]["topics"][number] } | null {
  for (let offset = 0; offset < modules.length; offset++) {
    const mod = modules[(startIdx + offset) % modules.length];
    const nextTopic = mod.topics.find((t) => !t.isCompleted);
    if (nextTopic) {
      return { mod, topic: nextTopic };
    }
  }
  return null;
}

function resolveNextTopicForSubject(
  subject: SubjectWithSyllabus,
  sortedEvents: StudyActivityEvent[],
): { mod: SubjectWithSyllabus["modules"][number]; topic: SubjectWithSyllabus["modules"][number]["topics"][number] } | null {
  for (const event of sortedEvents) {
    if (event.topicId) {
      for (let modIdx = 0; modIdx < subject.modules.length; modIdx++) {
        const mod = subject.modules[modIdx];
        const topic = mod.topics.find((t) => t.id === event.topicId);
        if (!topic) continue;

        if (!topic.isCompleted) {
          return { mod, topic };
        }
        const afterTopic =
          mod.topics.find((t) => !t.isCompleted && t.order > topic.order) ??
          mod.topics.find((t) => !t.isCompleted);
        if (afterTopic) {
          return { mod, topic: afterTopic };
        }
        return findNextTopicAcrossModules(subject.modules, modIdx + 1);
      }
    }

    if (event.moduleId) {
      const modIdx = subject.modules.findIndex((m) => m.id === event.moduleId);
      if (modIdx !== -1) {
        const mod = subject.modules[modIdx];
        const nextInMod =
          (event.completedTopicOrder != null
            ? mod.topics.find((t) => !t.isCompleted && t.order > event.completedTopicOrder!)
            : undefined) ?? mod.topics.find((t) => !t.isCompleted);
        if (nextInMod) {
          return { mod, topic: nextInMod };
        }
        return findNextTopicAcrossModules(subject.modules, modIdx + 1);
      }
    }
  }

  return findNextTopicAcrossModules(subject.modules, 0);
}

function buildUpNextTargets(
  subjects: SubjectWithSyllabus[],
  events: StudyActivityEvent[],
): StudyTarget[] {
  const eventsBySubject = new Map<string, StudyActivityEvent[]>();
  for (const ev of events) {
    if (!ev.subjectId) continue;
    const list = eventsBySubject.get(ev.subjectId);
    if (list) list.push(ev);
    else eventsBySubject.set(ev.subjectId, [ev]);
  }

  const rankedCandidates: Array<{
    target: StudyTarget;
    latestMs: number | null;
    priority: number;
    originalIdx: number;
  }> = [];

  subjects.forEach((sub, originalIdx) => {
    const subEvents = (eventsBySubject.get(sub.id) ?? []).slice().sort((a, b) => {
      const diff = b.at.getTime() - a.at.getTime();
      if (diff !== 0) return diff;
      return ACTIVITY_PRIORITY[b.reason] - ACTIVITY_PRIORITY[a.reason];
    });

    const resolved = resolveNextTopicForSubject(sub, subEvents);
    if (!resolved) return;

    const latestEvent = subEvents[0] ?? null;
    rankedCandidates.push({
      target: {
        subjectId: sub.id,
        subjectName: sub.name,
        subjectCode: sub.code,
        subjectColor: sub.color,
        moduleId: resolved.mod.id,
        moduleName: resolved.mod.name,
        topicId: resolved.topic.id,
        topicName: resolved.topic.name,
        activitySource: latestEvent ? latestEvent.reason : "syllabus",
        lastStudiedAt: latestEvent ? latestEvent.at.toISOString() : null,
        isActiveSubject: latestEvent !== null,
      },
      latestMs: latestEvent ? latestEvent.at.getTime() : null,
      priority: latestEvent ? ACTIVITY_PRIORITY[latestEvent.reason] : 0,
      originalIdx,
    });
  });

  rankedCandidates.sort((a, b) => {
    if (a.latestMs !== null && b.latestMs === null) return -1;
    if (a.latestMs === null && b.latestMs !== null) return 1;
    if (a.latestMs !== null && b.latestMs !== null) {
      if (b.latestMs !== a.latestMs) return b.latestMs - a.latestMs;
      if (b.priority !== a.priority) return b.priority - a.priority;
    }
    return a.originalIdx - b.originalIdx;
  });

  return rankedCandidates.map((c) => c.target);
}

export async function GET(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const tz = resolveTimeZone(request.nextUrl.searchParams.get("tz"));
  const now = new Date();
  const { start: startOfToday, end: endOfToday } = getZonedDayBounds(now, tz);
  const in7Days = new Date(startOfToday.getTime() + 7 * 24 * 60 * 60 * 1000);

  const sevenDaysAgo = new Date(startOfToday.getTime() - 6 * 24 * 60 * 60 * 1000);
  const activeTerm = await ensureActiveTerm(user.id);

  const [
    upcomingDeadlines,
    pendingDeadlinesCount,
    rawEvents,
    subjects,
    notesCount,
    recentNotes,
    todayFocusSessions,
    weekFocusSessions,
    todos,
    pendingTodosCount,
    flashcardDecks,
    dueFlashcardsCount,
    mockExamsCount,
    recentMockExams,
    recentChats,
    profile,
    recentStudyThreads,
    recentPomodoroActivity,
    recentFlashcardReviews,
    recentFlashcardDeckActivity,
    recentMockExamsCreated,
    recentMockExamsCompleted,
    recentArchetypeActivity,
    recentNoteActivity,
  ] = await Promise.all([
    prisma.deadline.findMany({
      where: {
        userId: user.id,
        termId: activeTerm.id,
        status: { not: "COMPLETED" },
      },
      include: {
        subject: { select: { id: true, name: true, code: true, color: true } },
      },
      orderBy: { dueAt: "asc" },
      take: 6,
    }),
    prisma.deadline.count({
      where: {
        userId: user.id,
        termId: activeTerm.id,
        status: { not: "COMPLETED" },
      },
    }),
    prisma.calendarEvent.findMany({
      where: { userId: user.id, termId: activeTerm.id },
      orderBy: { startAt: "asc" },
    }),
    prisma.subject.findMany({
      where: { userId: user.id, termId: activeTerm.id },
      orderBy: { createdAt: "asc" },
      include: {
        modules: {
          orderBy: { order: "asc" },
          include: {
            topics: {
              orderBy: { order: "asc" },
            },
          },
        },
      },
    }),
    prisma.note.count({ where: { userId: user.id, termId: activeTerm.id } }),
    prisma.note.findMany({
      where: { userId: user.id, termId: activeTerm.id },
      select: {
        id: true,
        title: true,
        fileName: true,
        fileSize: true,
        uploadedAt: true,
        subject: { select: { id: true, name: true, code: true, color: true } },
      },
      orderBy: { uploadedAt: "desc" },
      take: 4,
    }),
    prisma.pomodoroSession.findMany({
      where: {
        userId: user.id,
        termId: activeTerm.id,
        sessionType: "FOCUS",
        completedAt: { gte: startOfToday },
      },
      select: { duration: true },
    }),
    prisma.pomodoroSession.findMany({
      where: {
        userId: user.id,
        termId: activeTerm.id,
        sessionType: "FOCUS",
        completedAt: { gte: sevenDaysAgo },
      },
      select: { duration: true },
    }),
    prisma.todoItem.findMany({
      where: { userId: user.id, isCompleted: false },
      orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
      take: 6,
      select: {
        id: true,
        title: true,
        category: true,
        isCompleted: true,
        dueDate: true,
      },
    }),
    prisma.todoItem.count({
      where: { userId: user.id, isCompleted: false },
    }),
    prisma.flashcardDeck.findMany({
      where: { userId: user.id, termId: activeTerm.id },
      orderBy: { updatedAt: "desc" },
      take: 3,
      select: {
        id: true,
        title: true,
        subject: { select: { name: true, color: true } },
        _count: { select: { cards: true } },
      },
    }),
    prisma.flashcard.count({
      where: {
        deck: { userId: user.id, termId: activeTerm.id },
        nextReviewAt: { lte: now },
      },
    }),
    prisma.mockExam.count({ where: { userId: user.id, termId: activeTerm.id } }),
    prisma.mockExam.findMany({
      where: { userId: user.id, termId: activeTerm.id },
      orderBy: { createdAt: "desc" },
      take: 2,
      select: {
        id: true,
        title: true,
        totalMarks: true,
        score: true,
        completedAt: true,
      },
    }),
    prisma.chatThread.findMany({
      where: { userId: user.id, termId: activeTerm.id },
      orderBy: { updatedAt: "desc" },
      take: 3,
      select: {
        id: true,
        title: true,
        updatedAt: true,
        subject: { select: { name: true, color: true } },
        topic: { select: { name: true } },
      },
    }),
    prisma.profile.findUnique({
      where: { userId: user.id },
      select: {
        program: true,
        branch: true,
        semester: true,
        semesterEndDate: true,
        dashboardOrder: true,
        aiBriefing: true,
      },
    }),
    prisma.chatThread.findMany({
      where: { userId: user.id, termId: activeTerm.id, subjectId: { not: null } },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: { subjectId: true, moduleId: true, topicId: true, updatedAt: true },
    }),
    prisma.pomodoroSession.findMany({
      where: {
        userId: user.id,
        termId: activeTerm.id,
        sessionType: "FOCUS",
        subjectId: { not: null },
      },
      orderBy: { completedAt: "desc" },
      take: 20,
      select: { subjectId: true, completedAt: true },
    }),
    prisma.flashcard.findMany({
      where: {
        deck: { userId: user.id, termId: activeTerm.id, subjectId: { not: null } },
        lastReviewedAt: { not: null },
      },
      orderBy: { lastReviewedAt: "desc" },
      take: 20,
      select: {
        lastReviewedAt: true,
        deck: { select: { subjectId: true } },
      },
    }),
    prisma.flashcardDeck.findMany({
      where: { userId: user.id, termId: activeTerm.id, subjectId: { not: null } },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: { subjectId: true, updatedAt: true },
    }),
    prisma.mockExam.findMany({
      where: { userId: user.id, termId: activeTerm.id, subjectId: { not: null } },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { subjectId: true, completedAt: true, createdAt: true },
    }),
    prisma.mockExam.findMany({
      where: {
        userId: user.id,
        termId: activeTerm.id,
        subjectId: { not: null },
        completedAt: { not: null },
      },
      orderBy: { completedAt: "desc" },
      take: 20,
      select: { subjectId: true, completedAt: true },
    }),
    prisma.questionArchetype.findMany({
      where: { userId: user.id, termId: activeTerm.id },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: { subjectId: true, moduleId: true, updatedAt: true },
    }),
    prisma.note.findMany({
      where: { userId: user.id, termId: activeTerm.id, subjectId: { not: null } },
      orderBy: { uploadedAt: "desc" },
      take: 20,
      select: { subjectId: true, uploadedAt: true },
    }),
  ]);

  const allTodayEvents = expandCalendarEvents(rawEvents, startOfToday, endOfToday, tz);
  // Only show today's lectures/events that haven't finished yet (or all-day notices)
  const todayEvents = allTodayEvents.filter(
    (e) => e.allDay || new Date(e.endAt) > now,
  );
  const upcomingEvents = expandCalendarEvents(rawEvents, now, in7Days, tz)
    .filter((e) => e.allDay || new Date(e.endAt) > now)
    .slice(0, 6);

  let totalTopics = 0;
  let completedTopics = 0;

  const subjectProgress = subjects.map((sub) => {
    let subTotal = 0;
    let subDone = 0;
    for (const m of sub.modules) {
      for (const t of m.topics) {
        subTotal += 1;
        if (t.isCompleted) subDone += 1;
      }
    }
    totalTopics += subTotal;
    completedTopics += subDone;
    return {
      id: sub.id,
      name: sub.name,
      code: sub.code,
      color: sub.color,
      totalTopics: subTotal,
      completedTopics: subDone,
      percentage: subTotal > 0 ? Math.round((subDone / subTotal) * 100) : 0,
    };
  });

  const todayFocusMinutes = Math.round(
    todayFocusSessions.reduce((acc, s) => acc + s.duration, 0) / 60,
  );
  const weeklyFocusMinutes = Math.round(
    weekFocusSessions.reduce((acc, s) => acc + s.duration, 0) / 60,
  );

  const remainingTopics = totalTopics - completedTopics;
  let daysLeft: number | null = null;
  let topicsPerDay: number | null = null;

  if (profile?.semesterEndDate) {
    const diffMs = new Date(profile.semesterEndDate).getTime() - now.getTime();
    daysLeft = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
    if (remainingTopics > 0) {
      topicsPerDay =
        daysLeft > 0
          ? Number((remainingTopics / daysLeft).toFixed(1))
          : remainingTopics;
    } else {
      topicsPerDay = 0;
    }
  }

  let cardOrder = DEFAULT_CARD_ORDER;
  if (profile?.dashboardOrder) {
    try {
      const parsed = JSON.parse(profile.dashboardOrder);
      if (Array.isArray(parsed) && parsed.length > 0) {
        cardOrder = parsed;
      }
    } catch {
      cardOrder = DEFAULT_CARD_ORDER;
    }
  }

  let aiBriefing: { summary: string; updatedAt: string; reason?: string } | null =
    null;
  if (profile?.aiBriefing) {
    try {
      aiBriefing = JSON.parse(profile.aiBriefing);
    } catch {
      aiBriefing = null;
    }
  }

  const studyEvents: StudyActivityEvent[] = [];

  for (const sub of subjects) {
    for (const mod of sub.modules) {
      for (const topic of mod.topics) {
        if (topic.isCompleted && topic.completedAt) {
          studyEvents.push({
            subjectId: sub.id,
            moduleId: mod.id,
            topicId: topic.id,
            completedTopicOrder: topic.order,
            at: topic.completedAt,
            reason: "topic",
          });
        }
      }
    }
  }

  for (const thread of recentStudyThreads) {
    if (thread.subjectId) {
      studyEvents.push({
        subjectId: thread.subjectId,
        moduleId: thread.moduleId,
        topicId: thread.topicId,
        at: thread.updatedAt,
        reason: "chat",
      });
    }
  }

  for (const session of recentPomodoroActivity) {
    if (session.subjectId) {
      studyEvents.push({
        subjectId: session.subjectId,
        at: session.completedAt,
        reason: "pomodoro",
      });
    }
  }

  for (const card of recentFlashcardReviews) {
    if (card.deck.subjectId && card.lastReviewedAt) {
      studyEvents.push({
        subjectId: card.deck.subjectId,
        at: card.lastReviewedAt,
        reason: "flashcards",
      });
    }
  }

  for (const deck of recentFlashcardDeckActivity) {
    if (deck.subjectId) {
      studyEvents.push({
        subjectId: deck.subjectId,
        at: deck.updatedAt,
        reason: "flashcards",
      });
    }
  }

  for (const exam of recentMockExamsCreated) {
    if (exam.subjectId) {
      studyEvents.push({
        subjectId: exam.subjectId,
        at: exam.completedAt ?? exam.createdAt,
        reason: "mock_exam",
      });
    }
  }

  for (const exam of recentMockExamsCompleted) {
    if (exam.subjectId && exam.completedAt) {
      studyEvents.push({
        subjectId: exam.subjectId,
        at: exam.completedAt,
        reason: "mock_exam",
      });
    }
  }

  for (const arch of recentArchetypeActivity) {
    studyEvents.push({
      subjectId: arch.subjectId,
      moduleId: arch.moduleId,
      at: arch.updatedAt,
      reason: "archetypes",
    });
  }

  for (const note of recentNoteActivity) {
    if (note.subjectId) {
      studyEvents.push({
        subjectId: note.subjectId,
        at: note.uploadedAt,
        reason: "notes",
      });
    }
  }

  const upNextTargets = buildUpNextTargets(subjects, studyEvents);
  const nextStudyTarget = upNextTargets[0] ?? null;

  return NextResponse.json({
    stats: {
      pendingDeadlines: pendingDeadlinesCount,
      todayEventsCount: todayEvents.length,
      todayFocusMinutes,
      todaySessionsCount: todayFocusSessions.length,
      weeklyFocusMinutes,
      weeklySessionsCount: weekFocusSessions.length,
      notesCount,
      subjectsCount: subjects.length,
      totalTopics,
      completedTopics,
      remainingTopics,
      overallProgress:
        totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0,
      daysLeft,
      topicsPerDay,
      pendingTodosCount,
      dueFlashcardsCount,
      mockExamsCount,
    },
    upcomingDeadlines,
    todayEvents,
    upcomingEvents,
    subjectProgress,
    recentNotes,
    todos,
    flashcardDecks,
    recentMockExams,
    recentChats,
    nextStudyTarget,
    upNextTargets,
    profile,
    activeTerm: {
      id: activeTerm.id,
      name: activeTerm.name,
      cycle: activeTerm.cycle,
      semester: activeTerm.semester,
      archivedAt: activeTerm.archivedAt,
    },
    cardOrder,
    aiBriefing,
  });
}

const orderSchema = z.object({
  cardOrder: z.array(z.string()).min(1).max(10).optional(),
  layoutMode: z
    .enum(["GRID", "SPLIT", "COMPACT", "BENTO_360", "EXAM_SPRINT", "DEEP_STUDY", "DAILY_AGENDA"])
    .optional(),
});

export async function PATCH(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const parsed = orderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid dashboard settings" }, { status: 400 });
  }

  const existingProfile = await prisma.profile.findUnique({
    where: { userId: user.id },
    select: { aiBriefing: true },
  });

  let nextBriefingJson: string | undefined;
  if (parsed.data.layoutMode) {
    let existingObj: Record<string, unknown> = {};
    if (existingProfile?.aiBriefing) {
      try {
        existingObj = JSON.parse(existingProfile.aiBriefing);
      } catch {
        existingObj = {};
      }
    }
    nextBriefingJson = JSON.stringify({
      ...existingObj,
      layoutMode: parsed.data.layoutMode,
      updatedAt: new Date().toISOString(),
    });
  }

  await prisma.profile.upsert({
    where: { userId: user.id },
    create: {
      userId: user.id,
      dashboardOrder: parsed.data.cardOrder
        ? JSON.stringify(parsed.data.cardOrder)
        : undefined,
      aiBriefing: nextBriefingJson,
    },
    update: {
      ...(parsed.data.cardOrder
        ? { dashboardOrder: JSON.stringify(parsed.data.cardOrder) }
        : {}),
      ...(nextBriefingJson !== undefined ? { aiBriefing: nextBriefingJson } : {}),
    },
  });

  return NextResponse.json({
    cardOrder: parsed.data.cardOrder,
    layoutMode: parsed.data.layoutMode,
  });
}
