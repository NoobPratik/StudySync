import { NextResponse } from "next/server";
import { getApiUser } from "@/lib/session";
import { collectDueUserReminders } from "@/lib/notifications";

export async function GET() {
  const user = await getApiUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const reminders = await collectDueUserReminders(user.id);
  return NextResponse.json({ reminders });
}
