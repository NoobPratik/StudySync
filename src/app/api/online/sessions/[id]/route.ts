import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";

const strokeSchema = z.object({
  id: z.string(),
  tool: z.enum(["pen", "eraser", "line", "rect"]),
  color: z.string().max(30),
  width: z.number().min(1).max(24),
  points: z.array(z.object({ x: z.number(), y: z.number() })).min(1).max(2000),
});

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("chat"),
    content: z.string().min(1).max(1500),
  }),
  z.object({
    action: z.literal("notes"),
    sharedNotes: z.string().max(25000),
  }),
  z.object({
    action: z.literal("whiteboard_stroke"),
    stroke: strokeSchema,
  }),
  z.object({
    action: z.literal("whiteboard_undo"),
  }),
  z.object({
    action: z.literal("whiteboard_clear"),
  }),
  z.object({
    action: z.literal("signal"),
    signalType: z.enum(["offer", "answer", "ice", "hangup", "presence"]),
    payload: z.string().max(15000),
  }),
  z.object({
    action: z.literal("end"),
  }),
]);

async function loadAuthorizedSession(sessionId: string, userId: string) {
  const session = await prisma.peerSession.findUnique({
    where: { id: sessionId },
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
    },
  });
  if (!session) return null;
  if (session.hostId !== userId && session.guestId !== userId) return null;
  return session;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const session = await loadAuthorizedSession(id, user.id);
  if (!session) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  const afterSignalTs = request.nextUrl.searchParams.get("afterSignalTs");
  const afterDate = afterSignalTs ? new Date(Number(afterSignalTs)) : new Date(Date.now() - 60_000);

  const [messages, signals] = await Promise.all([
    prisma.peerSessionMessage.findMany({
      where: { sessionId: id },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            onlineProfile: { select: { displayName: true } },
          },
        },
      },
      orderBy: { createdAt: "asc" },
      take: 120,
    }),
    prisma.peerSignal.findMany({
      where: {
        sessionId: id,
        senderId: { not: user.id },
        ...(isNaN(afterDate.getTime()) ? {} : { createdAt: { gt: afterDate } }),
      },
      orderBy: { createdAt: "asc" },
      take: 50,
    }),
  ]);

  let whiteboard: unknown[] = [];
  try {
    whiteboard = JSON.parse(session.whiteboardJson || "[]");
  } catch {
    whiteboard = [];
  }

  const isHost = session.hostId === user.id;
  const partner = isHost ? session.guest : session.host;

  return NextResponse.json({
    session: {
      id: session.id,
      title: session.title,
      teachTopicA: session.teachTopicA,
      teachTopicB: session.teachTopicB,
      scheduledSlot: session.scheduledSlot,
      status: session.status,
      sharedNotes: session.sharedNotes,
      notesRev: session.notesRev,
      whiteboard,
      whiteboardRev: session.whiteboardRev,
      isHost,
      meId: user.id,
      partnerName: partner.onlineProfile?.displayName || partner.name,
      partnerId: partner.id,
    },
    messages: messages.map((m) => ({
      id: m.id,
      userId: m.userId,
      senderName: m.user.onlineProfile?.displayName || m.user.name,
      content: m.content,
      createdAt: m.createdAt,
    })),
    signals: signals.map((s) => ({
      id: s.id,
      signalType: s.signalType,
      payload: s.payload,
      ts: s.createdAt.getTime(),
    })),
  });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const session = await loadAuthorizedSession(id, user.id);
  if (!session) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  try {
    const body = await request.json();
    const parsed = postSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid action" },
        { status: 400 },
      );
    }

    const d = parsed.data;

    if (d.action === "chat") {
      const msg = await prisma.peerSessionMessage.create({
        data: { sessionId: id, userId: user.id, content: d.content.trim() },
      });
      await prisma.peerSession.update({
        where: { id },
        data: { updatedAt: new Date() },
      });
      return NextResponse.json({ message: msg }, { status: 201 });
    }

    if (d.action === "notes") {
      const updated = await prisma.peerSession.update({
        where: { id },
        data: {
          sharedNotes: d.sharedNotes,
          notesRev: { increment: 1 },
        },
        select: { notesRev: true },
      });
      return NextResponse.json({ notesRev: updated.notesRev });
    }

    if (d.action === "whiteboard_stroke") {
      let strokes: unknown[] = [];
      try {
        strokes = JSON.parse(session.whiteboardJson || "[]");
      } catch {
        strokes = [];
      }
      strokes.push(d.stroke);
      if (strokes.length > 400) strokes = strokes.slice(-400);
      const updated = await prisma.peerSession.update({
        where: { id },
        data: {
          whiteboardJson: JSON.stringify(strokes),
          whiteboardRev: { increment: 1 },
        },
        select: { whiteboardRev: true },
      });
      return NextResponse.json({ whiteboardRev: updated.whiteboardRev });
    }

    if (d.action === "whiteboard_undo") {
      let strokes: unknown[] = [];
      try {
        strokes = JSON.parse(session.whiteboardJson || "[]");
      } catch {
        strokes = [];
      }
      strokes.pop();
      const updated = await prisma.peerSession.update({
        where: { id },
        data: {
          whiteboardJson: JSON.stringify(strokes),
          whiteboardRev: { increment: 1 },
        },
        select: { whiteboardRev: true },
      });
      return NextResponse.json({ whiteboardRev: updated.whiteboardRev });
    }

    if (d.action === "whiteboard_clear") {
      const updated = await prisma.peerSession.update({
        where: { id },
        data: {
          whiteboardJson: "[]",
          whiteboardRev: { increment: 1 },
        },
        select: { whiteboardRev: true },
      });
      return NextResponse.json({ whiteboardRev: updated.whiteboardRev });
    }

    if (d.action === "signal") {
      // Keep signaling table tidy by removing stale signals >5 min old
      await prisma.peerSignal.deleteMany({
        where: {
          sessionId: id,
          createdAt: { lt: new Date(Date.now() - 5 * 60_000) },
        },
      });
      const sig = await prisma.peerSignal.create({
        data: {
          sessionId: id,
          senderId: user.id,
          signalType: d.signalType,
          payload: d.payload,
        },
      });
      return NextResponse.json({ signal: { id: sig.id, ts: sig.createdAt.getTime() } });
    }

    if (d.action === "end") {
      await prisma.peerSession.update({
        where: { id },
        data: { status: "ENDED" },
      });
      return NextResponse.json({ status: "ENDED" });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err) {
    console.error("Peer session action error:", err);
    return NextResponse.json(
      { error: "Failed to process room action" },
      { status: 500 },
    );
  }
}
