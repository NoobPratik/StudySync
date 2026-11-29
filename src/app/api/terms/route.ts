import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";
import {
  getUserTermsWithStats,
  startNewAcademicTerm,
  switchActiveTerm,
} from "@/lib/terms";

export async function GET() {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const terms = await getUserTermsWithStats(user.id);
  const activeTerm = terms.find((t) => t.isActive) || terms[0] || null;

  return NextResponse.json({ terms, activeTerm });
}

const termActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("start_new"),
    name: z.string().min(1, "Semester name is required").max(80),
    cycle: z.string().max(60).optional().nullable(),
    semester: z.string().max(40).optional().nullable(),
    semesterEndDate: z.string().optional().nullable(),
  }),
  z.object({
    action: z.literal("switch"),
    termId: z.string().min(1),
  }),
  z.object({
    action: z.literal("rename"),
    termId: z.string().min(1),
    name: z.string().min(1).max(80),
    cycle: z.string().max(60).optional().nullable(),
    semester: z.string().max(40).optional().nullable(),
  }),
  z.object({
    action: z.literal("delete"),
    termId: z.string().min(1),
  }),
]);

export async function POST(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const parsed = termActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid term request" },
        { status: 400 },
      );
    }

    const d = parsed.data;

    if (d.action === "start_new") {
      const endDate =
        d.semesterEndDate && d.semesterEndDate.trim()
          ? new Date(d.semesterEndDate)
          : null;
      const created = await startNewAcademicTerm(user.id, {
        name: d.name,
        cycle: d.cycle,
        semester: d.semester,
        semesterEndDate:
          endDate && !isNaN(endDate.getTime()) ? endDate : null,
      });
      const terms = await getUserTermsWithStats(user.id);
      return NextResponse.json({ term: created, terms }, { status: 201 });
    }

    if (d.action === "switch") {
      const activated = await switchActiveTerm(user.id, d.termId);
      const terms = await getUserTermsWithStats(user.id);
      return NextResponse.json({ activeTerm: activated, terms });
    }

    if (d.action === "rename") {
      const existing = await prisma.academicTerm.findFirst({
        where: { id: d.termId, userId: user.id },
      });
      if (!existing) {
        return NextResponse.json({ error: "Semester not found" }, { status: 404 });
      }
      await prisma.academicTerm.update({
        where: { id: existing.id },
        data: {
          name: d.name.trim(),
          ...(d.cycle !== undefined ? { cycle: d.cycle?.trim() || null } : {}),
          ...(d.semester !== undefined
            ? { semester: d.semester?.trim() || null }
            : {}),
        },
      });
      const terms = await getUserTermsWithStats(user.id);
      return NextResponse.json({ terms });
    }

    if (d.action === "delete") {
      const existing = await prisma.academicTerm.findFirst({
        where: { id: d.termId, userId: user.id },
      });
      if (!existing) {
        return NextResponse.json({ error: "Semester not found" }, { status: 404 });
      }
      if (existing.isActive) {
        return NextResponse.json(
          { error: "Switch to another semester before deleting the active one." },
          { status: 400 },
        );
      }
      await prisma.academicTerm.delete({ where: { id: existing.id } });
      const terms = await getUserTermsWithStats(user.id);
      return NextResponse.json({ terms });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to update semester",
      },
      { status: 400 },
    );
  }
}
