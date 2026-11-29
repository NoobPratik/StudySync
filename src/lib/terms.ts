import "server-only";
import crypto from "crypto";
import { prisma } from "./prisma";

export async function ensureActiveTerm(userId: string) {
  const active = await prisma.academicTerm.findFirst({
    where: { userId, isActive: true },
    orderBy: { createdAt: "desc" },
  });
  if (active) return active;

  const existingTerms = await prisma.academicTerm.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 1,
  });

  if (existingTerms.length > 0) {
    return prisma.academicTerm.update({
      where: { id: existingTerms[0].id },
      data: { isActive: true },
    });
  }

  const profile = await prisma.profile.findUnique({
    where: { userId },
    select: { semester: true, semesterEndDate: true },
  });

  const semLabel = profile?.semester?.trim();
  const defaultName = semLabel
    ? semLabel.toLowerCase().includes("sem")
      ? semLabel
      : `Semester ${semLabel}`
    : "Semester 1";

  const created = await prisma.academicTerm.create({
    data: {
      userId,
      name: defaultName,
      semester: semLabel || "1st",
      semesterEndDate: profile?.semesterEndDate || null,
      isActive: true,
    },
  });

  await prisma.$transaction([
    prisma.subject.updateMany({
      where: { userId, termId: null },
      data: { termId: created.id },
    }),
    prisma.note.updateMany({
      where: { userId, termId: null },
      data: { termId: created.id },
    }),
    prisma.deadline.updateMany({
      where: { userId, termId: null },
      data: { termId: created.id },
    }),
    prisma.calendarEvent.updateMany({
      where: { userId, termId: null },
      data: { termId: created.id },
    }),
    prisma.pomodoroSession.updateMany({
      where: { userId, termId: null },
      data: { termId: created.id },
    }),
    prisma.chatThread.updateMany({
      where: { userId, termId: null },
      data: { termId: created.id },
    }),
    prisma.flashcardDeck.updateMany({
      where: { userId, termId: null },
      data: { termId: created.id },
    }),
    prisma.samplePaper.updateMany({
      where: { userId, termId: null },
      data: { termId: created.id },
    }),
    prisma.mockExam.updateMany({
      where: { userId, termId: null },
      data: { termId: created.id },
    }),
  ]);

  return created;
}

export async function getUserTermsWithStats(userId: string) {
  await ensureActiveTerm(userId);

  const terms = await prisma.academicTerm.findMany({
    where: { userId },
    include: {
      _count: {
        select: {
          subjects: true,
          notes: true,
          deadlines: true,
          calendarEvents: true,
          flashcardDecks: true,
          mockExams: true,
          pomodoroSessions: true,
        },
      },
      sharedPacks: {
        orderBy: { createdAt: "desc" },
      },
    },
    orderBy: [{ isActive: "desc" }, { createdAt: "desc" }],
  });

  return terms;
}

export async function startNewAcademicTerm(
  userId: string,
  input: {
    name: string;
    cycle?: string | null;
    semester?: string | null;
    semesterEndDate?: Date | null;
  },
) {
  await ensureActiveTerm(userId);
  const now = new Date();

  const newTerm = await prisma.$transaction(async (tx) => {
    await tx.academicTerm.updateMany({
      where: { userId, isActive: true },
      data: { isActive: false, archivedAt: now },
    });

    const created = await tx.academicTerm.create({
      data: {
        userId,
        name: input.name.trim(),
        cycle: input.cycle?.trim() || null,
        semester: input.semester?.trim() || null,
        semesterEndDate: input.semesterEndDate || null,
        isActive: true,
      },
    });

    await tx.profile.upsert({
      where: { userId },
      create: {
        userId,
        semester: input.semester?.trim() || null,
        semesterEndDate: input.semesterEndDate || null,
        aiBriefing: null,
      },
      update: {
        ...(input.semester !== undefined
          ? { semester: input.semester?.trim() || null }
          : {}),
        semesterEndDate: input.semesterEndDate || null,
        aiBriefing: null,
      },
    });

    return created;
  });

  return newTerm;
}

export async function switchActiveTerm(userId: string, termId: string) {
  const target = await prisma.academicTerm.findFirst({
    where: { id: termId, userId },
  });
  if (!target) {
    throw new Error("Semester term not found");
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.academicTerm.updateMany({
      where: { userId, isActive: true, id: { not: termId } },
      data: { isActive: false },
    });

    const activated = await tx.academicTerm.update({
      where: { id: termId },
      data: { isActive: true },
    });

    await tx.profile.upsert({
      where: { userId },
      create: {
        userId,
        semester: activated.semester || null,
        semesterEndDate: activated.semesterEndDate || null,
        aiBriefing: null,
      },
      update: {
        ...(activated.semester ? { semester: activated.semester } : {}),
        semesterEndDate: activated.semesterEndDate || null,
        aiBriefing: null,
      },
    });

    return activated;
  });

  return updated;
}

function generateShareCode(prefixHint?: string | null): string {
  const cleanPrefix = (prefixHint || "PACK")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 5) || "PACK";
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `${cleanPrefix}-${rand}`;
}

export async function createSharedSemesterPack(
  userId: string,
  input: {
    termId: string;
    title: string;
    description?: string | null;
    includeSyllabus?: boolean;
    includeNotes?: boolean;
    includeFlashcards?: boolean;
    includePapers?: boolean;
  },
) {
  const term = await prisma.academicTerm.findFirst({
    where: { id: input.termId, userId },
  });
  if (!term) {
    throw new Error("Semester term not found");
  }

  const profile = await prisma.profile.findUnique({
    where: { userId },
    select: {
      institution: true,
      program: true,
      branch: true,
      semester: true,
    },
  });

  let shareCode = generateShareCode(term.cycle || term.name);
  for (let i = 0; i < 4; i++) {
    const exists = await prisma.sharedSemesterPack.findUnique({
      where: { shareCode },
      select: { id: true },
    });
    if (!exists) break;
    shareCode = generateShareCode(term.cycle || term.name);
  }

  return prisma.sharedSemesterPack.create({
    data: {
      shareCode,
      ownerId: userId,
      termId: term.id,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      institution: profile?.institution || null,
      program: profile?.program || null,
      branch: profile?.branch || null,
      semester: term.semester || profile?.semester || null,
      cycle: term.cycle || null,
      includeSyllabus: input.includeSyllabus !== false,
      includeNotes: input.includeNotes !== false,
      includeFlashcards: input.includeFlashcards !== false,
      includePapers: input.includePapers !== false,
    },
  });
}

export async function getSharedPackPreview(shareCode: string) {
  const code = shareCode.trim().toUpperCase();
  const pack = await prisma.sharedSemesterPack.findUnique({
    where: { shareCode: code },
    include: {
      owner: { select: { id: true, name: true } },
      term: {
        select: {
          id: true,
          name: true,
          cycle: true,
          semester: true,
          subjects: {
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              name: true,
              code: true,
              color: true,
              modules: {
                orderBy: { order: "asc" },
                select: {
                  id: true,
                  name: true,
                  _count: { select: { topics: true } },
                },
              },
            },
          },
          _count: {
            select: {
              subjects: true,
              notes: true,
              flashcardDecks: true,
              samplePapers: true,
            },
          },
        },
      },
    },
  });

  if (!pack || !pack.isActive) return null;
  return pack;
}

export async function importSharedSemesterPack(
  userId: string,
  shareCode: string,
  options: {
    mode: "new_term" | "current_term";
    termName?: string;
  },
) {
  const code = shareCode.trim().toUpperCase();
  const pack = await prisma.sharedSemesterPack.findUnique({
    where: { shareCode: code },
    include: {
      term: {
        include: {
          subjects: {
            orderBy: { createdAt: "asc" },
            include: {
              modules: {
                orderBy: { order: "asc" },
                include: { topics: { orderBy: { order: "asc" } } },
              },
            },
          },
          notes: true,
          flashcardDecks: {
            include: { cards: true },
          },
          samplePapers: true,
        },
      },
    },
  });

  if (!pack || !pack.isActive) {
    throw new Error("Semester pack not found or no longer active");
  }

  let targetTermId: string;
  if (options.mode === "new_term") {
    const newTerm = await startNewAcademicTerm(userId, {
      name: options.termName?.trim() || pack.title,
      cycle: pack.cycle,
      semester: pack.semester,
    });
    targetTermId = newTerm.id;
  } else {
    const active = await ensureActiveTerm(userId);
    targetTermId = active.id;
  }

  const stats = await prisma.$transaction(async (tx) => {
    const subjectMap = new Map<string, string>();
    const noteMap = new Map<string, string>();
    let subjectsImported = 0;
    let modulesImported = 0;
    let topicsImported = 0;
    let notesImported = 0;
    let decksImported = 0;
    let cardsImported = 0;
    let papersImported = 0;

    if (pack.includeSyllabus || pack.includeNotes || pack.includeFlashcards || pack.includePapers) {
      for (const srcSub of pack.term.subjects) {
        const createdSub = await tx.subject.create({
          data: {
            userId,
            termId: targetTermId,
            name: srcSub.name,
            code: srcSub.code,
            semester: srcSub.semester || pack.semester,
            color: srcSub.color,
          },
        });
        subjectMap.set(srcSub.id, createdSub.id);
        subjectsImported++;
      }
    }

    if (pack.includeNotes) {
      for (const srcNote of pack.term.notes) {
        const mappedSubjectId = srcNote.subjectId
          ? subjectMap.get(srcNote.subjectId) ?? null
          : null;
        const createdNote = await tx.note.create({
          data: {
            userId,
            termId: targetTermId,
            subjectId: mappedSubjectId,
            title: srcNote.title,
            fileName: srcNote.fileName,
            fileType: srcNote.fileType,
            fileSize: srcNote.fileSize,
            filePath: srcNote.filePath,
            extractedText: srcNote.extractedText,
          },
        });
        noteMap.set(srcNote.id, createdNote.id);
        notesImported++;
      }
    }

    if (pack.includeSyllabus) {
      for (const srcSub of pack.term.subjects) {
        const targetSubId = subjectMap.get(srcSub.id);
        if (!targetSubId) continue;
        for (const srcMod of srcSub.modules) {
          const createdMod = await tx.module.create({
            data: {
              subjectId: targetSubId,
              name: srcMod.name,
              order: srcMod.order,
            },
          });
          modulesImported++;
          if (srcMod.topics.length > 0) {
            await tx.topic.createMany({
              data: srcMod.topics.map((t) => ({
                moduleId: createdMod.id,
                name: t.name,
                order: t.order,
                isCompleted: false,
                completedAt: null,
                sourceNoteId: t.sourceNoteId
                  ? noteMap.get(t.sourceNoteId) ?? null
                  : null,
                startPage: t.startPage,
                endPage: t.endPage,
              })),
            });
            topicsImported += srcMod.topics.length;
          }
        }
      }
    }

    if (pack.includeFlashcards) {
      for (const srcDeck of pack.term.flashcardDecks) {
        const mappedSubjectId = srcDeck.subjectId
          ? subjectMap.get(srcDeck.subjectId) ?? null
          : null;
        const createdDeck = await tx.flashcardDeck.create({
          data: {
            userId,
            termId: targetTermId,
            subjectId: mappedSubjectId,
            title: srcDeck.title,
            source: srcDeck.source,
          },
        });
        decksImported++;
        if (srcDeck.cards.length > 0) {
          await tx.flashcard.createMany({
            data: srcDeck.cards.map((c) => ({
              deckId: createdDeck.id,
              front: c.front,
              back: c.back,
              topicTag: c.topicTag,
            })),
          });
          cardsImported += srcDeck.cards.length;
        }
      }
    }

    if (pack.includePapers) {
      for (const srcPaper of pack.term.samplePapers) {
        const mappedSubjectId = srcPaper.subjectId
          ? subjectMap.get(srcPaper.subjectId) ?? null
          : null;
        await tx.samplePaper.create({
          data: {
            userId,
            termId: targetTermId,
            subjectId: mappedSubjectId,
            title: srcPaper.title,
            fileName: srcPaper.fileName,
            extractedText: srcPaper.extractedText,
          },
        });
        papersImported++;
      }
    }

    await tx.sharedSemesterPack.update({
      where: { id: pack.id },
      data: { importCount: { increment: 1 } },
    });

    return {
      targetTermId,
      subjectsImported,
      modulesImported,
      topicsImported,
      notesImported,
      decksImported,
      cardsImported,
      papersImported,
    };
  });

  return stats;
}
