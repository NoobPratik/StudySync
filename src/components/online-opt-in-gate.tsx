"use client";

import Link from "next/link";
import { Lock, Settings, ShieldCheck, Sparkles, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface OnlineOptInGateProps {
  featureName: string;
  description: string;
  highlights?: string[];
  reason?: "disabled" | "subfeature_off";
}

export function OnlineOptInGate({
  featureName,
  description,
  highlights = [],
  reason = "disabled",
}: OnlineOptInGateProps) {
  return (
    <div className="studio-shell gradient-border max-w-3xl">
      <div className="p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="h-12 w-12 rounded-2xl bg-primary/15 border border-primary/35 flex items-center justify-center text-primary shrink-0 shadow-[0_0_24px_rgba(124,58,237,0.2)]">
            <Lock className="h-5 w-5" />
          </div>
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-lg sm:text-xl font-bold text-foreground tracking-tight">
                {featureName}
              </h2>
              <Badge variant="outline" className="text-[11px] border-primary/35 text-accent bg-primary/10">
                Private by Default
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {reason === "subfeature_off"
                ? "Online Mode is enabled, but visibility for this specific module is turned off in Settings."
                : "Your notes, study progress, and identity stay invisible until you manually opt in."}
            </p>
          </div>
        </div>

        <p className="text-sm text-muted-foreground leading-relaxed">
          {description}
        </p>

        {highlights.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {highlights.map((h) => (
              <div
                key={h}
                className="flex items-center gap-2.5 rounded-xl border border-glass-border bg-white/[0.03] px-3.5 py-2.5 text-xs text-foreground"
              >
                <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
                <span>{h}</span>
              </div>
            ))}
          </div>
        )}

        <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-glass-border/60">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>Zero tracking — toggle off anytime in Settings.</span>
          </div>
          <Button variant="glow" asChild>
            <Link href="/settings#online-privacy">
              <Settings className="h-4 w-4" />
              Enable in Settings
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
