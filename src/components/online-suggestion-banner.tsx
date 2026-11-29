"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Users, X, ArrowRight, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";

interface OnlineSuggestionBannerProps {
  contextLabel?: string;
}

export function OnlineSuggestionBanner({
  contextLabel = "team up for hackathons, swap strong/weak subjects in P2P rooms, or join the consistency leaderboard",
}: OnlineSuggestionBannerProps) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let active = true;
    try {
      if (localStorage.getItem("studysync_dismiss_online_hint") === "1") {
        return;
      }
    } catch {
      // ignore storage failure
    }

    fetch("/api/online/profile")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d?.onlineProfile) return;
        if (!d.onlineProfile.onlineEnabled) {
          setVisible(true);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  if (!visible) return null;

  const dismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem("studysync_dismiss_online_hint", "1");
    } catch {
      // ignore
    }
  };

  return (
    <div className="rounded-2xl border border-primary/25 bg-gradient-to-r from-primary/[0.08] via-[#12122A]/85 to-secondary/[0.06] px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <div className="h-9 w-9 rounded-xl bg-primary/15 border border-primary/30 flex items-center justify-center text-primary shrink-0">
          <Users className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-foreground flex items-center gap-1.5">
            <span>Optional Enhanced Experience: Multiplayer Mode</span>
            <Lock className="h-3 w-3 text-emerald-400 shrink-0" />
          </p>
          <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
            Currently private. Opt in via Settings anytime to {contextLabel}.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <Button size="sm" variant="outline" className="h-8 text-xs" asChild>
          <Link href="/settings#online-privacy">
            Open Privacy Settings <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Button>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss online suggestion"
          className="h-8 w-8 rounded-lg border border-transparent hover:border-glass-border hover:bg-white/[0.05] flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
