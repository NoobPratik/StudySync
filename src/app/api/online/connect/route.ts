import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";
import {
  computePeerMatch,
  hydrateOnlineProfile,
  safeAvailabilitySlots,
  safeJsonStringArray,
} from "@/lib/online";

const sendRequestSchema = z.object({
  receiverId: z.string().min(1),
  teachSubject: z.string().min(1).max(80),
  learnSubject: z.string().min(1).max(80),
  proposedSlot: z.string().max(80).optional().nullable(),
  message: z.string().max(400).optional().nullable(),
});

const decideSchema = z.object({
  requestId: z.string().min(1),
  action: z.enum(["ACCEPT", "DECLINE", "CANCEL"]),
});

export async function GET() {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [myOnlineRecord, myAcademic] = await Promise.all([
    prisma.onlineProfile.findUnique({ where: { userId: user.id } }),
    prisma.profile.findUnique({
      where: { userId: user.id },
      select: { branch: true, semester: true, year: true, institution: true },
    }),
  ]);

  const myOnline = hydrateOnlineProfile(myOnlineRecord, user.name, user.id);

  if (!myOnline.onlineEnabled || !myOnline.allowP2PMatch) {
    return NextResponse.json({
      onlineEnabled: myOnline.onlineEnabled,
      allowP2PMatch: myOnline.allowP2PMatch,
      myOnline,
      matches: [],
      incomingRequests: [],
      sentRequests: [],
      sessions: [],
    });
  }

  const [candidates, incomingRequests, sentRequests, sessions] =
    await Promise.all([
      prisma.onlineProfile.findMany({
        where: {
          onlineEnabled: true,
          allowP2PMatch: true,
          userId: { not: user.id },
        },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              image: true,
              profile: {
                select: {
                  branch: true,
                  semester: true,
                  year: true,
                  institution: true,
                },
              },
            },
          },
        },
      }),
      prisma.peerMatchRequest.findMany({
        where: { receiverId: user.id, status: "PENDING" },
        include: {
          sender: {
            select: {
              id: true,
              name: true,
              image: true,
              profile: { select: { branch: true, year: true } },
              onlineProfile: { select: { displayName: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.peerMatchRequest.findMany({
        where: { senderId: user.id },
        include: {
          receiver: {
            select: {
              id: true,
              name: true,
              onlineProfile: { select: { displayName: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
      prisma.peerSession.findMany({
        where: { OR: [{ hostId: user.id }, { guestId: user.id }] },
        include: {
          host: {
            select: {
              id: true,
              name: true,
              onlineProfile: { select: { displayName: true } },
            },
          },
          guest: {
            select: {
              id: true,
              name: true,
              onlineProfile: { select: { displayName: true } },
            },
          },
          _count: { select: { messages: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: 25,
      }),
    ]);

  const matches = candidates
    .map((c) => {
      const peerStrong = safeJsonStringArray(c.strongSubjects);
      const peerWeak = safeJsonStringArray(c.weakSubjects);
      const peerSlots = safeAvailabilitySlots(c.availabilitySlots);
      const peerLangs = safeJsonStringArray(c.preferredLanguages);

      const compat = computePeerMatch(
        {
          strongSubjects: myOnline.strongSubjects,
          weakSubjects: myOnline.weakSubjects,
          availabilitySlots: myOnline.availabilitySlots,
          preferredLanguages: myOnline.preferredLanguages,
          branch: myAcademic?.branch,
          semester: myAcademic?.semester,
        },
        {
          strongSubjects: peerStrong,
          weakSubjects: peerWeak,
          availabilitySlots: peerSlots,
          preferredLanguages: peerLangs,
          branch: c.user.profile?.branch,
          semester: c.user.profile?.semester,
        },
      );

      return {
        userId: c.userId,
        displayName: c.displayName?.trim() || c.user.name,
        image: c.user.image,
        branch: c.user.profile?.branch || null,
        year: c.user.profile?.year || null,
        semester: c.user.profile?.semester || null,
        institution: c.user.profile?.institution || null,
        bio: c.bio || "",
        strongSubjects: peerStrong,
        weakSubjects: peerWeak,
        availabilitySlots: peerSlots,
        preferredLanguages: peerLangs,
        compatibility: compat,
      };
    })
    .sort((a, b) => b.compatibility.score - a.compatibility.score);

  return NextResponse.json({
    onlineEnabled: true,
    allowP2PMatch: true,
    myOnline,
    matches,
    incomingRequests: incomingRequests.map((r) => ({
      id: r.id,
      senderId: r.senderId,
      senderName: r.sender.onlineProfile?.displayName || r.sender.name,
      senderBranch: r.sender.profile?.branch || null,
      senderYear: r.sender.profile?.year || null,
      teachSubject: r.teachSubject,
      learnSubject: r.learnSubject,
      proposedSlot: r.proposedSlot,
      message: r.message,
      createdAt: r.createdAt,
    })),
    sentRequests: sentRequests.map((r) => ({
      id: r.id,
      receiverId: r.receiverId,
      receiverName: r.receiver.onlineProfile?.displayName || r.receiver.name,
      teachSubject: r.teachSubject,
      learnSubject: r.learnSubject,
      proposedSlot: r.proposedSlot,
      status: r.status,
      sessionId: r.sessionId,
      createdAt: r.createdAt,
    })),
    sessions: sessions.map((s) => {
      const partner = s.hostId === user.id ? s.guest : s.host;
      return {
        id: s.id,
        title: s.title,
        teachTopicA: s.teachTopicA,
        teachTopicB: s.teachTopicB,
        scheduledSlot: s.scheduledSlot,
        status: s.status,
        messageCount: s._count.messages,
        partnerId: partner.id,
        partnerName: partner.onlineProfile?.displayName || partner.name,
        updatedAt: s.updatedAt,
      };
    }),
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
  if (!myOnline?.onlineEnabled || !myOnline.allowP2PMatch) {
    return NextResponse.json(
      { error: "Enable Online Features & Connect P2P in Settings first." },
      { status: 403 },
    );
  }

  try {
    const body = await request.json();
    const parsed = sendRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid request" },
        { status: 400 },
      );
    }

    const d = parsed.data;
    if (d.receiverId === user.id) {
      return NextResponse.json(
        { error: "Cannot connect with yourself" },
        { status: 400 },
      );
    }

    const peerOnline = await prisma.onlineProfile.findUnique({
      where: { userId: d.receiverId },
    });
    if (!peerOnline?.onlineEnabled || !peerOnline.allowP2PMatch) {
      return NextResponse.json(
        { error: "This peer is not accepting P2P requests" },
        { status: 403 },
      );
    }

    const req = await prisma.peerMatchRequest.create({
      data: {
        senderId: user.id,
        receiverId: d.receiverId,
        teachSubject: d.teachSubject.trim(),
        learnSubject: d.learnSubject.trim(),
        proposedSlot: d.proposedSlot?.trim() || null,
        message: d.message?.trim() || null,
      },
    });

    return NextResponse.json({ request: req }, { status: 201 });
  } catch (err) {
    console.error("Peer request failed:", err);
    return NextResponse.json(
      { error: "Failed to send request" },
      { status: 500 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const parsed = decideSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request payload" },
        { status: 400 },
      );
    }

    const d = parsed.data;
    const req = await prisma.peerMatchRequest.findUnique({
      where: { id: d.requestId },
    });
    if (!req) {
      return NextResponse.json({ error: "Request not found" }, { status: 404 });
    }

    if (d.action === "CANCEL") {
      if (req.senderId !== user.id) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const updated = await prisma.peerMatchRequest.update({
        where: { id: req.id },
        data: { status: "CANCELLED" },
      });
      return NextResponse.json({ request: updated });
    }

    if (req.receiverId !== user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (d.action === "DECLINE") {
      const updated = await prisma.peerMatchRequest.update({
        where: { id: req.id },
        data: { status: "DECLINED" },
      });
      return NextResponse.json({ request: updated });
    }

    // ACCEPT -> Create shared PeerSession room
    const session = await prisma.peerSession.create({
      data: {
        hostId: req.receiverId,
        guestId: req.senderId,
        title: `${req.learnSubject} ↔ ${req.teachSubject}`,
        teachTopicA: req.learnSubject,
        teachTopicB: req.teachSubject,
        scheduledSlot: req.proposedSlot,
        sharedNotes: `# P2P Study Exchange: ${req.learnSubject} ↔ ${req.teachSubject}\n\n- **Session Slot:** ${req.proposedSlot || "Flexible"}\n- **Agenda:**\n  1. Concept walkthrough\n  2. Practice problems on whiteboard\n  3. Quick summary & takeaways\n`,
      },
    });

    const updated = await prisma.peerMatchRequest.update({
      where: { id: req.id },
      data: { status: "ACCEPTED", sessionId: session.id },
    });

    return NextResponse.json({ request: updated, session });
  } catch (err) {
    console.error("Peer request decision failed:", err);
    return NextResponse.json(
      { error: "Failed to process decision" },
      { status: 500 },
    );
  }
}
