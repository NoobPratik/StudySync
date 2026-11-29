"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Users,
  Lock,
  Globe,
  Save,
  Loader2,
  Trophy,
  Handshake,
  Sparkles,
  ArrowUpRight,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StudioSwitch } from "@/components/ui/studio-controls";
import { cn } from "@/lib/utils";

const GENDER_OPTIONS = [
  { value: "UNSET", label: "Prefer not to share" },
  { value: "Female", label: "Female" },
  { value: "Male", label: "Male" },
  { value: "Non-binary", label: "Non-binary" },
];

export function OnlinePrivacySettingsCard() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [onlineEnabled, setOnlineEnabled] = useState(false);
  const [showOnLeaderboard, setShowOnLeaderboard] = useState(true);
  const [allowP2PMatch, setAllowP2PMatch] = useState(true);
  const [allowLfg, setAllowLfg] = useState(true);

  const [displayName, setDisplayName] = useState("");
  const [gender, setGender] = useState("UNSET");

  useEffect(() => {
    let active = true;
    fetch("/api/online/profile")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d?.onlineProfile) return;
        const p = d.onlineProfile;
        setOnlineEnabled(Boolean(p.onlineEnabled));
        setShowOnLeaderboard(Boolean(p.showOnLeaderboard));
        setAllowP2PMatch(Boolean(p.allowP2PMatch));
        setAllowLfg(Boolean(p.allowLfg));
        setDisplayName(p.displayName || "");
        setGender(p.gender || "UNSET");
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function savePrivacy(overrideOnline?: boolean) {
    setSaving(true);
    const nextOnline =
      overrideOnline !== undefined ? overrideOnline : onlineEnabled;
    try {
      const res = await fetch("/api/online/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          onlineEnabled: nextOnline,
          showOnLeaderboard,
          allowP2PMatch,
          allowLfg,
          displayName: displayName.trim() || null,
          gender: gender === "UNSET" ? null : gender,
        }),
      });
      if (!res.ok) throw new Error();
      setOnlineEnabled(nextOnline);
      window.dispatchEvent(new Event("online-profile-updated"));
      toast.success(
        nextOnline
          ? "Online & multiplayer features enabled"
          : "Switched back to Private Mode",
      );
    } catch {
      toast.error("Failed to save privacy settings");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div id="online-privacy" className="studio-shell scroll-mt-20">
      <div className="px-6 py-4 border-b border-glass-border/60 bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2.5 flex-wrap">
            <Users className="h-4 w-4 text-primary shrink-0" />
            <h2 className="text-base font-semibold text-foreground">
              Online &amp; Multiplayer Privacy
            </h2>
            <Badge
              variant={onlineEnabled ? "success" : "outline"}
              className="text-[11px] gap-1"
            >
              {onlineEnabled ? (
                <>
                  <Globe className="h-3 w-3" /> Opted In
                </>
              ) : (
                <>
                  <Lock className="h-3 w-3" /> Private by Default
                </>
              )}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Control whether your profile and consistency metrics are visible to peers across StudySync.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="text-xs font-medium text-muted-foreground">
            {onlineEnabled ? "Online Enabled" : "Private Vault"}
          </span>
          <StudioSwitch
            checked={onlineEnabled}
            disabled={loading || saving}
            ariaLabel="Toggle Online and Multiplayer Features"
            onCheckedChange={(val) => savePrivacy(val)}
          />
        </div>
      </div>

      {loading ? (
        <div className="p-6 text-xs text-muted-foreground flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
          Loading privacy settings...
        </div>
      ) : (
        <div className="divide-y divide-glass-border/50">
          {/* Row 1: Visibility Toggles */}
          <div className="p-6 space-y-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Feature Access &amp; Visibility
            </p>
            <div className="space-y-2.5">
              {[
                {
                  label: "Team Finder (LFG)",
                  hint: "Allow posting and applying to hackathon, project & study groups.",
                  checked: allowLfg,
                  onChange: setAllowLfg,
                  icon: Sparkles,
                  iconColor: "text-primary",
                  href: "/lfg",
                },
                {
                  label: "Connect P2P Matching",
                  hint: "Appear in Connect P2P matches (configure subjects & schedule directly on Connect P2P).",
                  checked: allowP2PMatch,
                  onChange: setAllowP2PMatch,
                  icon: Handshake,
                  iconColor: "text-emerald-400",
                  href: "/connect",
                },
                {
                  label: "Consistency Leaderboard",
                  hint: "Show your focus minutes, streak & syllabus percentage in rankings.",
                  checked: showOnLeaderboard,
                  onChange: setShowOnLeaderboard,
                  icon: Trophy,
                  iconColor: "text-amber-400",
                  href: "/leaderboard",
                },
              ].map((row) => {
                const Icon = row.icon;
                return (
                  <div
                    key={row.label}
                    onClick={() => row.onChange(!row.checked)}
                    className={cn(
                      "rounded-xl border px-4 py-3 flex items-center justify-between gap-4 cursor-pointer transition-colors",
                      row.checked
                        ? "border-primary/35 bg-primary/[0.05]"
                        : "border-glass-border bg-white/[0.02]",
                    )}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-semibold text-foreground flex items-center gap-2">
                        <Icon className={cn("h-3.5 w-3.5 shrink-0", row.iconColor)} />
                        <span>{row.label}</span>
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {row.hint}
                      </p>
                    </div>
                    <div
                      className="flex items-center gap-3 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {onlineEnabled && (
                        <Link
                          href={row.href}
                          className="hidden sm:inline-flex items-center gap-1 text-[11px] text-accent hover:underline"
                        >
                          Open <ArrowUpRight className="h-3 w-3" />
                        </Link>
                      )}
                      <StudioSwitch
                        checked={row.checked}
                        onCheckedChange={row.onChange}
                        ariaLabel={row.label}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Row 2: Basic Public Identity */}
          <div className="p-6 space-y-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Public Identity
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="ol-display" className="text-xs">
                  Display Name
                </Label>
                <Input
                  id="ol-display"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="How peers see you"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">
                  Gender (Optional — for team criteria filters)
                </Label>
                <Select value={gender} onValueChange={setGender}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {GENDER_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          {/* Row 3: Save */}
          <div className="px-6 py-4 bg-muted/15 flex items-center justify-between gap-3 flex-wrap">
            <Button
              type="button"
              variant="glow"
              size="sm"
              disabled={saving}
              onClick={() => savePrivacy()}
            >
              {saving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving...
                </>
              ) : (
                <>
                  <Save className="h-3.5 w-3.5" /> Save Privacy Settings
                </>
              )}
            </Button>
            {onlineEnabled && (
              <Button size="sm" variant="outline" asChild>
                <Link href="/connect">
                  Configure P2P Subjects on Connect <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
