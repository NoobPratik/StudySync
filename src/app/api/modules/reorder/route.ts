import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";

const reorderModulesSchema = z.object({
  subjectId: z.string().min(1),
  moduleIds: z.array(z.string().min(1)).min(1),
});

export async function PATCH(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const parsed = reorderModulesSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid reorder payload" },
        { status: 400 },
      );
    }

    const { subjectId, moduleIds } = parsed.data;

    const subject = await prisma.subject.findFirst({
      where: { id: subjectId, userId: user.id },
      include: {
        modules: {
          orderBy: { order: "asc" },
          select: { id: true },
        },
      },
    });

    if (!subject) {
      return NextResponse.json({ error: "Subject not found" }, { status: 404 });
    }

    const validIds = new Set(subject.modules.map((m) => m.id));
    const seen = new Set<string>();
    const orderedIds: string[] = [];

    for (const id of moduleIds) {
      if (validIds.has(id) && !seen.has(id)) {
        seen.add(id);
        orderedIds.push(id);
      }
    }
    for (const m of subject.modules) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        orderedIds.push(m.id);
      }
    }

    await prisma.$transaction(
      orderedIds.map((id, idx) =>
        prisma.module.update({
          where: { id },
          data: { order: idx },
        }),
      ),
    );

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json(
      { error: "Failed to reorder modules" },
      { status: 500 },
    );
  }
}
