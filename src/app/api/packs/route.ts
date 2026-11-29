import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";
import { createSharedSemesterPack } from "@/lib/terms";

export async function GET() {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const packs = await prisma.sharedSemesterPack.findMany({
    where: { ownerId: user.id },
    include: {
      term: {
        select: {
          id: true,
          name: true,
          cycle: true,
          semester: true,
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
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ packs });
}

const createPackSchema = z.object({
  termId: z.string().min(1),
  title: z.string().min(1, "Pack title is required").max(120),
  description: z.string().max(600).optional().nullable(),
  includeSyllabus: z.boolean().default(true),
  includeNotes: z.boolean().default(true),
  includeFlashcards: z.boolean().default(true),
  includePapers: z.boolean().default(true),
});

export async function POST(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const parsed = createPackSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid pack details" },
        { status: 400 },
      );
    }

    const pack = await createSharedSemesterPack(user.id, parsed.data);
    return NextResponse.json({ pack }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to create semester pack",
      },
      { status: 400 },
    );
  }
}

const togglePackSchema = z.object({
  id: z.string().min(1),
  isActive: z.boolean(),
});

export async function PATCH(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = togglePackSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const existing = await prisma.sharedSemesterPack.findFirst({
    where: { id: parsed.data.id, ownerId: user.id },
  });
  if (!existing) {
    return NextResponse.json({ error: "Pack not found" }, { status: 404 });
  }

  const pack = await prisma.sharedSemesterPack.update({
    where: { id: existing.id },
    data: { isActive: parsed.data.isActive },
  });

  return NextResponse.json({ pack });
}

export async function DELETE(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const id = new URL(request.url).searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }

  await prisma.sharedSemesterPack.deleteMany({
    where: { id, ownerId: user.id },
  });

  return NextResponse.json({ success: true });
}
