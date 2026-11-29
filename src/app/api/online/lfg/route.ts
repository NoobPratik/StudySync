import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";
import { hydrateOnlineProfile, safeJsonStringArray } from "@/lib/online";

const createLfgSchema = z.object({
  title: z.string().min(2, "Title must be at least 2 characters").max(120),
  category: z.enum(["HACKATHON", "PROJECT", "STUDY_GROUP"]).default("HACKATHON"),
  description: z.string().max(1500).optional().default(""),
  eventOrCourse: z.string().max(120).optional().nullable(),
  targetGender: z.enum(["ANY", "FEMALE", "MALE", "COED"]).default("ANY"),
  targetYear: z.string().max(30).default("ANY"),
  spokenLanguages: z.array(z.string().max(40)).max(15).default([]),
  codingLanguages: z.array(z.string().max(40)).max(15).default([]),
  preferredLanguages: z.array(z.string().max(40)).max(15).default([]),
  neededRoles: z.array(z.string().max(50)).max(12).default([]),
  institutionOnly: z.boolean().default(false),
  maxMembers: z.number().int().min(2).max(12).default(4),
  eventDate: z.string().optional().nullable(),
});

export async function GET(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [myOnline, myProfile] = await Promise.all([
    prisma.onlineProfile.findUnique({ where: { userId: user.id } }),
    prisma.profile.findUnique({
      where: { userId: user.id },
      select: { institution: true, branch: true, year: true },
    }),
  ]);

  const hydratedMe = hydrateOnlineProfile(myOnline, user.name, user.id);
  if (!hydratedMe.onlineEnabled || !hydratedMe.allowLfg) {
    return NextResponse.json({
      onlineEnabled: hydratedMe.onlineEnabled,
      allowLfg: hydratedMe.allowLfg,
      posts: [],
    });
  }

  const sp = request.nextUrl.searchParams;
  const category = sp.get("category") || "ALL";
  const targetGender = sp.get("gender") || "ALL";
  const targetYear = sp.get("year") || "ALL";
  const languageFilter = (sp.get("language") || "").trim().toLowerCase();
  const q = (sp.get("q") || "").trim().toLowerCase();
  const hideFull = sp.get("hideFull") === "1";

  const rawPosts = await prisma.lfgPost.findMany({
    where: {
      ...(category !== "ALL" ? { category } : {}),
      ...(targetGender !== "ALL" ? { targetGender } : {}),
      ...(targetYear !== "ALL" ? { targetYear } : {}),
      ...(hideFull ? { status: "OPEN" } : { status: { not: "CLOSED" } }),
    },
    include: {
      creator: {
        select: {
          id: true,
          name: true,
          image: true,
          profile: {
            select: { branch: true, year: true, semester: true, institution: true },
          },
          onlineProfile: true,
        },
      },
      memberships: {
        include: {
          user: {
            select: {
              id: true,
              name: true,
              image: true,
              profile: { select: { branch: true, year: true } },
              onlineProfile: { select: { displayName: true, skills: true } },
            },
          },
        },
        orderBy: { createdAt: "asc" },
      },
      _count: { select: { messages: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 60,
  });

  const filtered = rawPosts
    .filter((p) => {
      // Respect creator's privacy toggles
      const co = p.creator.onlineProfile;
      if (!co?.onlineEnabled || !co?.allowLfg) return false;

      if (
        p.institutionOnly &&
        p.creatorId !== user.id &&
        myProfile?.institution &&
        p.creator.profile?.institution &&
        myProfile.institution.toLowerCase() !==
          p.creator.profile.institution.toLowerCase()
      ) {
        return false;
      }

      const spokenLangs = safeJsonStringArray(p.spokenLanguages);
      const codingLangs = safeJsonStringArray(p.codingLanguages);
      const langs =
        spokenLangs.length > 0 || codingLangs.length > 0
          ? Array.from(new Set([...spokenLangs, ...codingLangs]))
          : safeJsonStringArray(p.preferredLanguages);
      const roles = safeJsonStringArray(p.neededRoles);
      if (
        languageFilter &&
        !langs.some((l) => l.toLowerCase().includes(languageFilter))
      ) {
        return false;
      }
      if (q) {
        const hay = [
          p.title,
          p.description,
          p.eventOrCourse || "",
          ...langs,
          ...roles,
          co.displayName || p.creator.name,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((p) => {
      const acceptedCount =
        1 + p.memberships.filter((m) => m.status === "ACCEPTED").length;
      const myMembership = p.memberships.find((m) => m.userId === user.id);
      const spokenLangs = safeJsonStringArray(p.spokenLanguages);
      const codingLangs = safeJsonStringArray(p.codingLanguages);
      return {
        id: p.id,
        creatorId: p.creatorId,
        isOwner: p.creatorId === user.id,
        title: p.title,
        category: p.category,
        description: p.description,
        eventOrCourse: p.eventOrCourse,
        targetGender: p.targetGender,
        targetYear: p.targetYear,
        spokenLanguages: spokenLangs,
        codingLanguages: codingLangs,
        preferredLanguages:
          spokenLangs.length > 0 || codingLangs.length > 0
            ? Array.from(new Set([...spokenLangs, ...codingLangs]))
            : safeJsonStringArray(p.preferredLanguages),
        neededRoles: safeJsonStringArray(p.neededRoles),
        institutionOnly: p.institutionOnly,
        maxMembers: p.maxMembers,
        acceptedCount,
        status: p.status,
        eventDate: p.eventDate,
        createdAt: p.createdAt,
        messageCount: p._count.messages,
        myMembership: myMembership
          ? {
              id: myMembership.id,
              status: myMembership.status,
              role: myMembership.role,
            }
          : null,
        creator: {
          id: p.creator.id,
          displayName: p.creator.onlineProfile?.displayName || p.creator.name,
          image: p.creator.image,
          branch: p.creator.profile?.branch || null,
          year: p.creator.profile?.year || null,
          institution: p.creator.profile?.institution || null,
          gender: p.creator.onlineProfile?.gender || null,
          contactHandle: p.creator.onlineProfile?.contactHandle || null,
        },
        memberships: p.memberships.map((m) => ({
          id: m.id,
          userId: m.userId,
          displayName: m.user.onlineProfile?.displayName || m.user.name,
          branch: m.user.profile?.branch || null,
          year: m.user.profile?.year || null,
          role: m.role,
          pitch: m.pitch,
          status: m.status,
          skills: safeJsonStringArray(m.user.onlineProfile?.skills),
        })),
      };
    });

  return NextResponse.json({
    onlineEnabled: true,
    allowLfg: true,
    posts: filtered,
  });
}

export async function POST(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const myOnline = await prisma.onlineProfile.findUnique({
    where: { userId: user.id },
  });
  if (!myOnline?.onlineEnabled || !myOnline.allowLfg) {
    return NextResponse.json(
      { error: "Enable Online Features & Team Finder in Settings first." },
      { status: 403 },
    );
  }

  try {
    const body = await request.json();
    const parsed = createLfgSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid listing" },
        { status: 400 },
      );
    }
    const d = parsed.data;
    const eventDate =
      d.eventDate && d.eventDate.trim() ? new Date(d.eventDate) : null;

    const cleanSpoken = d.spokenLanguages.map((x) => x.trim()).filter(Boolean);
    const cleanCoding = d.codingLanguages.map((x) => x.trim()).filter(Boolean);
    const cleanCombined = Array.from(
      new Set([
        ...cleanSpoken,
        ...cleanCoding,
        ...d.preferredLanguages.map((x) => x.trim()).filter(Boolean),
      ]),
    );

    const created = await prisma.lfgPost.create({
      data: {
        creatorId: user.id,
        title: d.title.trim(),
        category: d.category,
        description: (d.description || "").trim(),
        eventOrCourse: d.eventOrCourse?.trim() || null,
        targetGender: d.targetGender,
        targetYear: d.targetYear.trim() || "ANY",
        spokenLanguages: JSON.stringify(cleanSpoken),
        codingLanguages: JSON.stringify(cleanCoding),
        preferredLanguages: JSON.stringify(cleanCombined),
        neededRoles: JSON.stringify(
          d.neededRoles.map((x) => x.trim()).filter(Boolean),
        ),
        institutionOnly: d.institutionOnly,
        maxMembers: d.maxMembers,
        eventDate:
          eventDate && !isNaN(eventDate.getTime()) ? eventDate : null,
      },
    });

    return NextResponse.json({ post: created }, { status: 201 });
  } catch (err) {
    console.error("Failed to create LFG post:", err);
    return NextResponse.json(
      { error: "Failed to create team post" },
      { status: 500 },
    );
  }
}
