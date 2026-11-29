import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";

const importSchema = z.object({
  subjectId: z.string().min(1),
  mode: z.enum(["append", "replace"]).default("append"),
  modules: z
    .array(
      z.object({
        name: z.string().min(1).max(200),
        topics: z.array(z.string().min(1).max(200)).max(100),
      }),
    )
    .min(1)
    .max(40),
});

export async function POST(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const parsed = importSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid syllabus payload" },
        { status: 400 },
      );
    }

    const { subjectId, mode, modules } = parsed.data;

    const subject = await prisma.subject.findFirst({
      where: { id: subjectId, userId: user.id },
      include: {
        modules: {
          orderBy: { order: "asc" },
          include: { topics: { orderBy: { order: "asc" } } },
        },
      },
    });

    if (!subject) {
      return NextResponse.json({ error: "Subject not found" }, { status: 404 });
    }

    let modulesCreated = 0;
    let topicsCreated = 0;

    await prisma.$transaction(async (tx) => {
      if (mode === "replace") {
        await tx.module.deleteMany({ where: { subjectId: subject.id } });
      }

      const existingModules =
        mode === "replace" ? [] : subject.modules;
      let nextModuleOrder = existingModules.length;

      for (const incomingMod of modules) {
        const cleanModName = incomingMod.name.trim();
        if (!cleanModName) continue;

        const existingMatch = existingModules.find(
          (m) => m.name.toLowerCase() === cleanModName.toLowerCase(),
        );

        if (existingMatch) {
          const existingTopicNames = new Set(
            existingMatch.topics.map((t) => t.name.toLowerCase()),
          );
          let nextTopicOrder = existingMatch.topics.length;
          for (const topicName of incomingMod.topics) {
            const cleanTopic = topicName.trim();
            if (!cleanTopic || existingTopicNames.has(cleanTopic.toLowerCase())) {
              continue;
            }
            await tx.topic.create({
              data: {
                moduleId: existingMatch.id,
                name: cleanTopic,
                order: nextTopicOrder++,
              },
            });
            existingTopicNames.add(cleanTopic.toLowerCase());
            topicsCreated++;
          }
        } else {
          const createdMod = await tx.module.create({
            data: {
              subjectId: subject.id,
              name: cleanModName,
              order: nextModuleOrder++,
            },
          });
          modulesCreated++;

          const uniqueTopics: string[] = [];
          const seen = new Set<string>();
          for (const t of incomingMod.topics) {
            const clean = t.trim();
            if (clean && !seen.has(clean.toLowerCase())) {
              seen.add(clean.toLowerCase());
              uniqueTopics.push(clean);
            }
          }

          if (uniqueTopics.length > 0) {
            await tx.topic.createMany({
              data: uniqueTopics.map((name, idx) => ({
                moduleId: createdMod.id,
                name,
                order: idx,
              })),
            });
            topicsCreated += uniqueTopics.length;
          }
        }
      }
    });

    return NextResponse.json({
      success: true,
      modulesCreated,
      topicsCreated,
    });
  } catch (err) {
    console.error("POST /api/syllabus/import error:", err);
    return NextResponse.json(
      { error: "Failed to save syllabus modules" },
      { status: 500 },
    );
  }
}
