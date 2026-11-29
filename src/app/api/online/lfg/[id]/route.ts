import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getApiUser } from "@/lib/session";

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("apply"),
    role: z.string().max(60).optional(),
    pitch: z.string().max(400).optional(),
  }),
  z.object({
    action: z.literal("decide"),
    membershipId: z.string().min(1),
    decision: z.enum(["ACCEPTED", "DECLINED"]),
  }),
  z.object({
    action: z.literal("status"),
    status: z.enum(["OPEN", "FULL", "CLOSED"]),
  }),
  z.object({
    action: z.literal("message"),
    content: z.string().min(1).max(1000),
  }),
]);

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const post = await prisma.lfgPost.findUnique({
    where: { id },
    include: {
      memberships: { where: { userId: user.id, status: "ACCEPTED" } },
    },
  });

  if (!post) {
    return NextResponse.json({ error: "Listing not found" }, { status: 404 });
  }

  const isMember = post.creatorId === user.id || post.memberships.length > 0;
  if (!isMember) {
    return NextResponse.json(
      { error: "Join the team to view group messages" },
      { status: 403 },
    );
  }

  const messages = await prisma.lfgMessage.findMany({
    where: { postId: id },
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
    take: 100,
  });

  return NextResponse.json({
    messages: messages.map((m) => ({
      id: m.id,
      userId: m.userId,
      senderName: m.user.onlineProfile?.displayName || m.user.name,
      content: m.content,
      createdAt: m.createdAt,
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
  const myOnline = await prisma.onlineProfile.findUnique({
    where: { userId: user.id },
  });
  if (!myOnline?.onlineEnabled || !myOnline.allowLfg) {
    return NextResponse.json(
      { error: "Enable Online Features & Team Finder in Settings first." },
      { status: 403 },
    );
  }

  const post = await prisma.lfgPost.findUnique({
    where: { id },
    include: { memberships: true },
  });
  if (!post) {
    return NextResponse.json({ error: "Listing not found" }, { status: 404 });
  }

  try {
    const body = await request.json();
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid action" },
        { status: 400 },
      );
    }

    const d = parsed.data;

    if (d.action === "apply") {
      if (post.creatorId === user.id) {
        return NextResponse.json(
          { error: "You are already the creator of this team" },
          { status: 400 },
        );
      }
      if (post.status !== "OPEN") {
        return NextResponse.json(
          { error: "This team is no longer accepting applications" },
          { status: 400 },
        );
      }

      const membership = await prisma.lfgMembership.upsert({
        where: { postId_userId: { postId: id, userId: user.id } },
        create: {
          postId: id,
          userId: user.id,
          role: d.role?.trim() || null,
          pitch: d.pitch?.trim() || null,
          status: "PENDING",
        },
        update: {
          role: d.role?.trim() || null,
          pitch: d.pitch?.trim() || null,
          status: "PENDING",
        },
      });
      return NextResponse.json({ membership });
    }

    if (d.action === "decide") {
      if (post.creatorId !== user.id) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const updated = await prisma.lfgMembership.update({
        where: { id: d.membershipId },
        data: { status: d.decision },
      });

      const acceptedTotal =
        1 +
        (await prisma.lfgMembership.count({
          where: { postId: id, status: "ACCEPTED" },
        }));
      await prisma.lfgPost.update({
        where: { id },
        data: {
          status: acceptedTotal >= post.maxMembers ? "FULL" : "OPEN",
        },
      });
      return NextResponse.json({ membership: updated });
    }

    if (d.action === "status") {
      if (post.creatorId !== user.id) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      const updatedPost = await prisma.lfgPost.update({
        where: { id },
        data: { status: d.status },
      });
      return NextResponse.json({ post: updatedPost });
    }

    if (d.action === "message") {
      const accepted = post.memberships.some(
        (m) => m.userId === user.id && m.status === "ACCEPTED",
      );
      if (post.creatorId !== user.id && !accepted) {
        return NextResponse.json(
          { error: "Only accepted team members can send messages" },
          { status: 403 },
        );
      }
      const msg = await prisma.lfgMessage.create({
        data: {
          postId: id,
          userId: user.id,
          content: d.content.trim(),
        },
      });
      return NextResponse.json({ message: msg }, { status: 201 });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err) {
    console.error("LFG action failed:", err);
    return NextResponse.json({ error: "Failed to process action" }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const post = await prisma.lfgPost.findUnique({ where: { id } });
  if (!post || post.creatorId !== user.id) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await prisma.lfgPost.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
