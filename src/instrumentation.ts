export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    const g = globalThis as unknown as { __studySyncNotifTimer?: NodeJS.Timeout };
    if (g.__studySyncNotifTimer) return;

    const { dispatchUpcomingReminders } = await import("./lib/notifications");
    const { logError } = await import("./lib/logger");
    g.__studySyncNotifTimer = setInterval(() => {
      dispatchUpcomingReminders().catch((err) => {
        logError("push_scheduler", "dispatch_failed", { error: err });
      });
    }, 60_000);
  }
}
