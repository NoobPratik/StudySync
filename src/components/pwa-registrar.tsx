"use client";

import { useEffect } from "react";

const SEEN_STORAGE_KEY = "studysync_seen_local_notifs_v1";

function loadSeenNotifs(): Record<string, number> {
  try {
    const raw = localStorage.getItem(SEEN_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    const cutoff = Date.now() - 48 * 3600 * 1000;
    const pruned: Record<string, number> = {};
    for (const [k, ts] of Object.entries(parsed)) {
      if (typeof ts === "number" && ts >= cutoff) pruned[k] = ts;
    }
    return pruned;
  } catch {
    return {};
  }
}

function saveSeenNotifs(map: Record<string, number>) {
  try {
    localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota errors
  }
}

export async function showDesktopNotification(payload: {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  if (Notification.permission !== "granted") return false;

  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration("/");
      if (reg && typeof reg.showNotification === "function") {
        await reg.showNotification(payload.title, {
          body: payload.body,
          icon: "/icons/icon-192.png",
          badge: "/icons/icon-192.png",
          tag: payload.tag || "studysync-local",
          data: { url: payload.url || "/dashboard" },
        });
        return true;
      }
    }
  } catch {
    // Fall back to window Notification API
  }

  try {
    const n = new Notification(payload.title, {
      body: payload.body,
      icon: "/icons/icon-192.png",
      tag: payload.tag || "studysync-local",
    });
    if (payload.url) {
      n.onclick = () => {
        window.focus();
        window.location.href = payload.url!;
      };
    }
    return true;
  } catch {
    return false;
  }
}

export function PwaRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    let cancelled = false;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .catch(() => {});
    }

    const checkLocalReminders = async () => {
      if (cancelled) return;
      if (!("Notification" in window) || Notification.permission !== "granted") {
        return;
      }

      // Skip local polling if Web Push is actively subscribed on this browser
      try {
        if ("serviceWorker" in navigator && "PushManager" in window) {
          const reg = await navigator.serviceWorker.getRegistration("/");
          const existingSub = await reg?.pushManager?.getSubscription();
          if (existingSub) return;
        }
      } catch {
        // Proceed with local fallback check
      }

      if (localStorage.getItem("studysync_local_notifs") !== "1") {
        return;
      }

      try {
        const res = await fetch("/api/notifications/due");
        if (!res.ok) return;
        const json = (await res.json()) as {
          reminders?: Array<{
            dedupKey: string;
            payload: { title: string; body: string; url?: string; tag?: string };
          }>;
        };
        const reminders = json.reminders || [];
        if (reminders.length === 0) return;

        const seen = loadSeenNotifs();
        let changed = false;
        for (const item of reminders) {
          if (seen[item.dedupKey]) continue;
          const shown = await showDesktopNotification(item.payload);
          if (shown) {
            seen[item.dedupKey] = Date.now();
            changed = true;
          }
        }
        if (changed) saveSeenNotifs(seen);
      } catch {
        // Ignore transient offline/auth failures
      }
    };

    const timer = setInterval(checkLocalReminders, 60_000);
    void checkLocalReminders();

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  return null;
}
