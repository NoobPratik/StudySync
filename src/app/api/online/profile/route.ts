import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";
import { hydrateOnlineProfile } from "@/lib/online";
import { ensureActiveTerm } from "@/lib/terms";

const slotSchema = z.object({
  day: z.string().min(2).max(12),
  start: z.string().regex(/^\d{1,2}:\d{2}$/),
  end: z.string().regex(/^\d{1,2}:\d{2}$/),
});

const patchSchema = z.object({
  onlineEnabled: z.boolean().optional(),
  showOnLeaderboard: z.boolean().optional(),
  allowP2PMatch: z.boolean().optional(),
  allowLfg: z.boolean().optional(),
  displayName: z.string().max(80).optional().nullable(),
  gender: z.string().max(30).optional().nullable(),
  preferredLanguages: z.array(z.string().max(40)).max(20).optional(),
  spokenLanguages: z.array(z.string().max(40)).max(20).optional(),
  codingLanguages: z.array(z.string().max(40)).max(20).optional(),
  skills: z.array(z.string().max(50)).max(25).optional(),
  strongSubjects: z.array(z.string().max(80)).max(20).optional(),
  weakSubjects: z.array(z.string().max(80)).max(20).optional(),
  availabilitySlots: z.array(slotSchema).max(21).optional(),
  timezone: z.string().max(60).optional(),
  bio: z.string().max(400).optional().nullable(),
  contactHandle: z.string().max(100).optional().nullable(),
});

export async function GET() {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const activeTerm = await ensureActiveTerm(user.id);
  const [record, subjects, academicProfile] = await Promise.all([
    prisma.onlineProfile.findUnique({ where: { userId: user.id } }),
    prisma.subject.findMany({
      where: { userId: user.id, termId: activeTerm.id },
      select: { id: true, name: true, code: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.profile.findUnique({
      where: { userId: user.id },
      select: { branch: true, year: true, semester: true, institution: true },
    }),
  ]);

  return NextResponse.json({
    onlineProfile: hydrateOnlineProfile(record, user.name, user.id),
    suggestedSubjects: subjects.map((s) =>
      s.code ? `${s.code} — ${s.name}` : s.name,
    ),
    academicProfile,
  });
}

export async function PATCH(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid payload" },
        { status: 400 },
      );
    }

    const d = parsed.data;
    const cleanArr = (arr?: string[]) =>
      arr ? JSON.stringify(arr.map((x) => x.trim()).filter(Boolean)) : undefined;

    const updateData: Record<string, unknown> = {};
    if (d.onlineEnabled !== undefined) updateData.onlineEnabled = d.onlineEnabled;
    if (d.showOnLeaderboard !== undefined)
      updateData.showOnLeaderboard = d.showOnLeaderboard;
    if (d.allowP2PMatch !== undefined) updateData.allowP2PMatch = d.allowP2PMatch;
    if (d.allowLfg !== undefined) updateData.allowLfg = d.allowLfg;
    if (d.displayName !== undefined)
      updateData.displayName = d.displayName?.trim() || null;
    if (d.gender !== undefined) updateData.gender = d.gender?.trim() || null;
    if (d.preferredLanguages !== undefined)
      updateData.preferredLanguages = cleanArr(d.preferredLanguages);
    if (d.spokenLanguages !== undefined)
      updateData.spokenLanguages = cleanArr(d.spokenLanguages);
    if (d.codingLanguages !== undefined)
      updateData.codingLanguages = cleanArr(d.codingLanguages);
    if (d.skills !== undefined) updateData.skills = cleanArr(d.skills);
    if (d.strongSubjects !== undefined)
      updateData.strongSubjects = cleanArr(d.strongSubjects);
    if (d.weakSubjects !== undefined)
      updateData.weakSubjects = cleanArr(d.weakSubjects);
    if (d.availabilitySlots !== undefined)
      updateData.availabilitySlots = JSON.stringify(d.availabilitySlots);
    if (d.timezone !== undefined) updateData.timezone = d.timezone.trim();
    if (d.bio !== undefined) updateData.bio = d.bio?.trim() || null;
    if (d.contactHandle !== undefined)
      updateData.contactHandle = d.contactHandle?.trim() || null;

    const saved = await prisma.onlineProfile.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        onlineEnabled: Boolean(d.onlineEnabled),
        showOnLeaderboard: d.showOnLeaderboard ?? true,
        allowP2PMatch: d.allowP2PMatch ?? true,
        allowLfg: d.allowLfg ?? true,
        displayName: d.displayName?.trim() || null,
        gender: d.gender?.trim() || null,
        preferredLanguages: cleanArr(d.preferredLanguages) ?? "[]",
        spokenLanguages: cleanArr(d.spokenLanguages) ?? "[]",
        codingLanguages: cleanArr(d.codingLanguages) ?? "[]",
        skills: cleanArr(d.skills) ?? "[]",
        strongSubjects: cleanArr(d.strongSubjects) ?? "[]",
        weakSubjects: cleanArr(d.weakSubjects) ?? "[]",
        availabilitySlots: d.availabilitySlots
          ? JSON.stringify(d.availabilitySlots)
          : "[]",
        timezone: d.timezone?.trim() || "Asia/Kolkata",
        bio: d.bio?.trim() || null,
        contactHandle: d.contactHandle?.trim() || null,
      },
      update: updateData,
    });

    return NextResponse.json({
      onlineProfile: hydrateOnlineProfile(saved, user.name, user.id),
    });
  } catch (err) {
    console.error("Online profile update failed:", err);
    return NextResponse.json(
      { error: "Failed to save online settings" },
      { status: 500 },
    );
  }
}
