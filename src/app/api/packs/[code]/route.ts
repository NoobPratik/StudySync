import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getApiUser } from "@/lib/session";
import { getSharedPackPreview, importSharedSemesterPack } from "@/lib/terms";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ code: string }> },
) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { code } = await context.params;
  const pack = await getSharedPackPreview(code);
  if (!pack) {
    return NextResponse.json(
      { error: "Semester pack not found or sharing is disabled" },
      { status: 404 },
    );
  }

  return NextResponse.json({ pack });
}

const importSchema = z.object({
  mode: z.enum(["new_term", "current_term"]).default("new_term"),
  termName: z.string().max(80).optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ code: string }> },
) {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { code } = await context.params;
    const body = await request.json().catch(() => ({}));
    const parsed = importSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid import options" },
        { status: 400 },
      );
    }

    const stats = await importSharedSemesterPack(user.id, code, parsed.data);
    return NextResponse.json({ imported: true, stats }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to import semester pack",
      },
      { status: 400 },
    );
  }
}
