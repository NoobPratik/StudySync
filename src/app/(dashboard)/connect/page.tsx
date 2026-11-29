"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Handshake,
  Clock,
  Sparkles,
  Check,
  X,
  ArrowRight,
  Video,
  SlidersHorizontal,
  Search,
  Send,
  ArrowLeftRight,
  GraduationCap,
  Plus,
  Save,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  StudioSwitch,
  TagChipInput,
  TimeSelect,
} from "@/components/ui/studio-controls";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { OnlineOptInGate } from "@/components/online-opt-in-gate";
import type { AvailabilitySlot, HydratedOnlineProfile } from "@/lib/online";
import { cn } from "@/lib/utils";

interface MatchItem {
  userId: string;
  displayName: string;
  branch: string | null;
  year: string | null;
  semester: string | null;
  institution: string | null;
  bio: string;
  strongSubjects: string[];
  weakSubjects: string[];
  availabilitySlots: Array<{ day: string; start: string; end: string }>;
  preferredLanguages: string[];
  compatibility: {
    score: number;
    isMutualSwap: boolean;
    peerCanTeachMe: string[];
    iCanTeachPeer: string[];
    slotOverlaps: string[];
    sharedLanguages: string[];
  };
}

interface IncomingRequest {
  id: string;
  senderId: string;
  senderName: string;
  senderBranch: string | null;
  senderYear: string | null;
  teachSubject: string;
  learnSubject: string;
  proposedSlot: string | null;
  message: string | null;
}

interface SentRequest {
  id: string;
  receiverName: string;
  teachSubject: string;
  learnSubject: string;
  proposedSlot: string | null;
  status: string;
  sessionId: string | null;
}

interface SessionSummary {
  id: string;
  title: string;
  teachTopicA: string | null;
  teachTopicB: string | null;
  scheduledSlot: string | null;
  status: string;
  messageCount: number;
  partnerName: string;
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("");
}

export default function ConnectP2PPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [onlineEnabled, setOnlineEnabled] = useState(false);
  const [allowP2PMatch, setAllowP2PMatch] = useState(false);
  const [myOnline, setMyOnline] = useState<HydratedOnlineProfile | null>(null);
  const [suggestedSubjects, setSuggestedSubjects] = useState<string[]>([]);
  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [incoming, setIncoming] = useState<IncomingRequest[]>([]);
  const [sent, setSent] = useState<SentRequest[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);

  // Filters
  const [onlyMutual, setOnlyMutual] = useState(false);
  const [subjectQuery, setSubjectQuery] = useState("");

  // Own Connect P2P Setup Modal (kept off Settings!)
  const [setupOpen, setSetupOpen] = useState(false);
  const [savingSetup, setSavingSetup] = useState(false);
  const [editStrong, setEditStrong] = useState<string[]>([]);
  const [editWeak, setEditWeak] = useState<string[]>([]);
  const [editSpoken, setEditSpoken] = useState<string[]>([]);
  const [editSlots, setEditSlots] = useState<AvailabilitySlot[]>([]);
  const [editBio, setEditBio] = useState("");
  const [slotDay, setSlotDay] = useState("Sat");
  const [slotStart, setSlotStart] = useState("18:00");
  const [slotEnd, setSlotEnd] = useState("20:00");

  // Request Modal
  const [reqPeer, setReqPeer] = useState<MatchItem | null>(null);
  const [teachSub, setTeachSub] = useState("");
  const [learnSub, setLearnSub] = useState("");
  const [proposedSlot, setProposedSlot] = useState("");
  const [reqMsg, setReqMsg] = useState("");
  const [sendingReq, setSendingReq] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [connRes, profRes] = await Promise.all([
        fetch("/api/online/connect"),
        fetch("/api/online/profile"),
      ]);
      if (!connRes.ok) throw new Error();
      const d = await connRes.json();
      setOnlineEnabled(Boolean(d.onlineEnabled));
      setAllowP2PMatch(Boolean(d.allowP2PMatch));
      setMyOnline(d.myOnline || null);
      setMatches(d.matches || []);
      setIncoming(d.incomingRequests || []);
      setSent(d.sentRequests || []);
      setSessions(d.sessions || []);

      if (profRes.ok) {
        const pd = await profRes.json();
        setSuggestedSubjects(pd.suggestedSubjects || []);
      }
    } catch {
      toast.error("Failed to load P2P Connect matches");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(t);
  }, [loadData]);

  function openSetupModal() {
    setEditStrong(myOnline?.strongSubjects || []);
    setEditWeak(myOnline?.weakSubjects || []);
    setEditSpoken(myOnline?.spokenLanguages || myOnline?.preferredLanguages || []);
    setEditSlots(myOnline?.availabilitySlots || []);
    setEditBio(myOnline?.bio || "");
    setSetupOpen(true);
  }

  function addSetupSlot() {
    if (slotStart >= slotEnd) {
      toast.error("End time must be after start time");
      return;
    }
    const exists = editSlots.some(
      (s) => s.day === slotDay && s.start === slotStart && s.end === slotEnd,
    );
    if (!exists) {
      setEditSlots((prev) => [...prev, { day: slotDay, start: slotStart, end: slotEnd }]);
    }
  }

  async function saveP2PSetup(e: React.FormEvent) {
    e.preventDefault();
    setSavingSetup(true);
    try {
      const res = await fetch("/api/online/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          strongSubjects: editStrong,
          weakSubjects: editWeak,
          spokenLanguages: editSpoken,
          availabilitySlots: editSlots,
          bio: editBio.trim() || null,
        }),
      });
      if (!res.ok) throw new Error();
      toast.success("Your P2P swap profile is saved!");
      setSetupOpen(false);
      loadData();
    } catch {
      toast.error("Failed to update swap profile");
    } finally {
      setSavingSetup(false);
    }
  }

  function openRequestModal(peer: MatchItem) {
    setReqPeer(peer);
    setTeachSub(
      peer.compatibility.iCanTeachPeer[0] || myOnline?.strongSubjects[0] || "",
    );
    setLearnSub(
      peer.compatibility.peerCanTeachMe[0] || peer.strongSubjects[0] || "",
    );
    setProposedSlot(
      peer.compatibility.slotOverlaps[0] ||
        (peer.availabilitySlots[0]
          ? `${peer.availabilitySlots[0].day} ${peer.availabilitySlots[0].start}-${peer.availabilitySlots[0].end}`
          : "Flexible Weekend / Evening"),
    );
    setReqMsg("");
  }

  async function submitRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!reqPeer) return;
    setSendingReq(true);
    try {
      const res = await fetch("/api/online/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          receiverId: reqPeer.userId,
          teachSubject: teachSub.trim(),
          learnSubject: learnSub.trim(),
          proposedSlot: proposedSlot.trim() || null,
          message: reqMsg.trim() || null,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Request failed");
      toast.success(`Study exchange request sent to ${reqPeer.displayName}!`);
      setReqPeer(null);
      loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to send request");
    } finally {
      setSendingReq(false);
    }
  }

  async function decideRequest(
    requestId: string,
    action: "ACCEPT" | "DECLINE" | "CANCEL",
  ) {
    try {
      const res = await fetch("/api/online/connect", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId, action }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Action failed");
      if (action === "ACCEPT" && d.session?.id) {
        toast.success("Study room ready — launching workspace...");
        router.push(`/connect/${d.session.id}`);
        return;
      }
      toast.success("Request updated");
      loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update");
    }
  }

  const filteredMatches = matches.filter((m) => {
    if (onlyMutual && !m.compatibility.isMutualSwap) return false;
    if (subjectQuery.trim()) {
      const q = subjectQuery.trim().toLowerCase();
      const hay = [
        m.displayName,
        m.bio,
        ...m.strongSubjects,
        ...m.weakSubjects,
        ...m.preferredLanguages,
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const peerSlotOptions = reqPeer
    ? Array.from(
        new Set([
          ...reqPeer.compatibility.slotOverlaps,
          ...reqPeer.availabilitySlots.map(
            (s) => `${s.day} ${s.start}-${s.end}`,
          ),
        ]),
      )
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Handshake}
        eyebrow="Peer-to-Peer Skill Swap"
        accentColor="emerald"
        title={
          <>
            Connect <span className="gradient-text">P2P Rooms</span>
          </>
        }
        description="Swap your strong subjects for peer mentoring in live rooms with whiteboard, notes, chat, and optional video."
        primaryAction={
          onlineEnabled && allowP2PMatch ? (
            <Button variant="glow" onClick={openSetupModal}>
              <SlidersHorizontal className="h-4 w-4" /> Swap Profile &amp; Slots
            </Button>
          ) : undefined
        }
      />

      {!loading && (!onlineEnabled || !allowP2PMatch) ? (
        <OnlineOptInGate
          featureName="Connect P2P Study Exchange"
          reason={!onlineEnabled ? "disabled" : "subfeature_off"}
          description="Turn on Online Mode & P2P Matching in Settings to unlock peer-to-peer subject swaps (then set your subjects and free slots right here)."
          highlights={[
            "Mutual skill-swap scoring (Strong ⇄ Weak)",
            "Overlapping weekly availability slot matching",
            "Live room with shared whiteboard & Markdown notes",
            "Optional WebRTC Meet audio/video call",
          ]}
        />
      ) : (
        <>
          {/* Compact Swap Matrix Snapshot */}
          {myOnline && (
            <div className="studio-shell">
              <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.04] p-3.5 space-y-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                    I Can Teach
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {myOnline.strongSubjects.length > 0 ? (
                      myOnline.strongSubjects.map((s) => (
                        <Badge key={s} variant="success" className="text-[11px]">
                          {s}
                        </Badge>
                      ))
                    ) : (
                      <button
                        type="button"
                        onClick={openSetupModal}
                        className="text-xs text-emerald-300 hover:underline cursor-pointer"
                      >
                        + Add strong subjects
                      </button>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.04] p-3.5 space-y-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                    Need Help With
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {myOnline.weakSubjects.length > 0 ? (
                      myOnline.weakSubjects.map((s) => (
                        <Badge key={s} variant="warning" className="text-[11px]">
                          {s}
                        </Badge>
                      ))
                    ) : (
                      <button
                        type="button"
                        onClick={openSetupModal}
                        className="text-xs text-amber-300 hover:underline cursor-pointer"
                      >
                        + Add weak subjects
                      </button>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-glass-border bg-white/[0.02] p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-accent flex items-center gap-1.5">
                      <Clock className="h-3 w-3 text-primary" />
                      Free Slots
                    </p>
                    <button
                      type="button"
                      onClick={openSetupModal}
                      className="text-[11px] text-primary hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {myOnline.availabilitySlots.length > 0 ? (
                      myOnline.availabilitySlots.map((sl, i) => (
                        <Badge key={i} variant="outline" className="text-[11px] tabular-nums">
                          {sl.day} {sl.start}–{sl.end}
                        </Badge>
                      ))
                    ) : (
                      <button
                        type="button"
                        onClick={openSetupModal}
                        className="text-xs text-primary hover:underline cursor-pointer"
                      >
                        + Set weekly time windows
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Active Study Rooms + Requests */}
          {(sessions.length > 0 || incoming.length > 0 || sent.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="studio-shell">
                <div className="px-5 py-3.5 border-b border-glass-border/60 bg-muted/20 flex items-center justify-between">
                  <h2 className="text-sm font-semibold flex items-center gap-2">
                    <Video className="h-4 w-4 text-emerald-400" />
                    Active Study Rooms ({sessions.length})
                  </h2>
                </div>
                <div className="p-5 space-y-3">
                  {sessions.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-4 text-center">
                      Accept a request to launch your shared room.
                    </p>
                  ) : (
                    sessions.map((s) => (
                      <div
                        key={s.id}
                        className="rounded-xl border border-glass-border bg-white/[0.03] p-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold text-foreground truncate">
                              {s.partnerName}
                            </span>
                            <Badge
                              variant={s.status === "ACTIVE" ? "success" : "outline"}
                              className="text-[10px]"
                            >
                              {s.status}
                            </Badge>
                          </div>
                          <p className="text-xs text-accent truncate">{s.title}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {s.scheduledSlot || "Flexible timing"} • {s.messageCount}{" "}
                            messages
                          </p>
                        </div>
                        <Button size="sm" variant="glow" className="shrink-0" asChild>
                          <Link href={`/connect/${s.id}`}>
                            Open Room <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="studio-shell">
                <div className="px-5 py-3.5 border-b border-glass-border/60 bg-muted/20 flex items-center justify-between">
                  <h2 className="text-sm font-semibold flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-primary" />
                    Requests ({incoming.length} incoming)
                  </h2>
                </div>
                <div className="p-5 space-y-3">
                  {incoming.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-xl border border-primary/35 bg-primary/[0.07] p-3.5 flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="font-semibold text-foreground text-sm">
                          {r.senderName}
                        </p>
                        <p className="text-[11px] text-emerald-300 flex items-center gap-1.5 flex-wrap">
                          <span>Teaches: <strong>{r.teachSubject}</strong></span>
                          <ArrowLeftRight className="h-3 w-3 text-muted-foreground" />
                          <span className="text-amber-300">
                            Wants: <strong>{r.learnSubject}</strong>
                          </span>
                        </p>
                        {r.proposedSlot && (
                          <p className="text-[11px] text-muted-foreground">
                            Slot: {r.proposedSlot}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-8 w-8 border-emerald-500/40 hover:bg-emerald-500/15"
                          onClick={() => decideRequest(r.id, "ACCEPT")}
                          title="Accept & Open Room"
                        >
                          <Check className="h-4 w-4 text-emerald-400" />
                        </Button>
                        <Button
                          size="icon"
                          variant="outline"
                          className="h-8 w-8 border-rose-500/40 hover:bg-rose-500/15"
                          onClick={() => decideRequest(r.id, "DECLINE")}
                          title="Decline"
                        >
                          <X className="h-4 w-4 text-rose-400" />
                        </Button>
                      </div>
                    </div>
                  ))}

                  {sent.slice(0, 4).map((r) => (
                    <div
                      key={r.id}
                      className="rounded-xl border border-glass-border bg-white/[0.02] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="truncate text-muted-foreground">
                        To <strong className="text-foreground">{r.receiverName}</strong>{" "}
                        • {r.teachSubject} ⇄ {r.learnSubject}
                      </span>
                      <Badge
                        variant={
                          r.status === "ACCEPTED"
                            ? "success"
                            : r.status === "PENDING"
                              ? "warning"
                              : "outline"
                        }
                        className="text-[10px] shrink-0"
                      >
                        {r.status}
                      </Badge>
                    </div>
                  ))}

                  {incoming.length === 0 && sent.length === 0 && (
                    <p className="text-xs text-muted-foreground py-4 text-center">
                      No pending requests right now.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Match Search Bar */}
          <div className="studio-shell p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-3" />
              <Input
                value={subjectQuery}
                onChange={(e) => setSubjectQuery(e.target.value)}
                placeholder="Search by subject (EGGD, Maths) or peer..."
                className="pl-9 h-9 text-xs"
              />
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-2 rounded-xl border border-glass-border bg-white/[0.03] px-3 py-1.5">
                <span className="text-xs text-muted-foreground">
                  Mutual Two-Way Swaps
                </span>
                <StudioSwitch
                  checked={onlyMutual}
                  onCheckedChange={setOnlyMutual}
                  ariaLabel="Show mutual two-way swaps only"
                />
              </div>
              <Badge variant="outline" className="h-8 px-3 text-xs tabular-nums">
                {filteredMatches.length} peer{filteredMatches.length === 1 ? "" : "s"}
              </Badge>
            </div>
          </div>

          {/* Peer Matches Grid */}
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-64 rounded-2xl shimmer" />
              ))}
            </div>
          ) : filteredMatches.length === 0 ? (
            <div className="studio-shell p-10 text-center space-y-3">
              <div className="h-12 w-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto text-emerald-400">
                <GraduationCap className="h-6 w-6" />
              </div>
              <h3 className="text-base font-semibold">No matching peers yet</h3>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Click Swap Profile &amp; Slots above to add subjects you teach and want help with so complementary peers match with you.
              </p>
              <Button variant="outline" size="sm" onClick={openSetupModal}>
                <SlidersHorizontal className="h-3.5 w-3.5" /> Configure Swap Profile
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredMatches.map((peer) => (
                <div
                  key={peer.userId}
                  className="studio-shell flex flex-col justify-between hover:border-emerald-500/40 transition-colors"
                >
                  <div className="px-5 py-4 border-b border-glass-border/60 bg-muted/20 flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-9 w-9 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-xs font-bold text-emerald-300 shrink-0">
                        {initials(peer.displayName)}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-foreground truncate">
                          {peer.displayName}
                        </h3>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {[peer.branch, peer.year ? `${peer.year} Yr` : null]
                            .filter(Boolean)
                            .join(" • ") || "Opted-In Peer"}
                        </p>
                      </div>
                    </div>

                    <Badge
                      variant={
                        peer.compatibility.isMutualSwap ? "success" : "default"
                      }
                      className="text-[10px] shrink-0 tabular-nums"
                    >
                      {peer.compatibility.isMutualSwap
                        ? `Mutual • ${peer.compatibility.score}%`
                        : `${peer.compatibility.score}% Match`}
                    </Badge>
                  </div>

                  <div className="p-5 space-y-4 flex-1 flex flex-col justify-between">
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.04] p-2.5 space-y-1.5">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                            They Teach
                          </p>
                          <div className="flex flex-wrap gap-1">
                            {peer.strongSubjects.map((s) => (
                              <span
                                key={s}
                                className={cn(
                                  "rounded-md px-1.5 py-0.5 text-[10px] border",
                                  peer.compatibility.peerCanTeachMe.includes(s)
                                    ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200 font-semibold"
                                    : "bg-white/[0.04] border-glass-border text-muted-foreground",
                                )}
                              >
                                {s}
                              </span>
                            ))}
                          </div>
                        </div>

                        <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.04] p-2.5 space-y-1.5">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                            Need Help
                          </p>
                          <div className="flex flex-wrap gap-1">
                            {peer.weakSubjects.map((s) => (
                              <span
                                key={s}
                                className={cn(
                                  "rounded-md px-1.5 py-0.5 text-[10px] border",
                                  peer.compatibility.iCanTeachPeer.includes(s)
                                    ? "bg-amber-500/20 border-amber-400/50 text-amber-200 font-semibold"
                                    : "bg-white/[0.04] border-glass-border text-muted-foreground",
                                )}
                              >
                                {s}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>

                      {peer.compatibility.slotOverlaps.length > 0 && (
                        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-[11px] text-emerald-300 flex items-center gap-2">
                          <Clock className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">
                            Overlap:{" "}
                            {peer.compatibility.slotOverlaps.slice(0, 2).join(", ")}
                          </span>
                        </div>
                      )}
                    </div>

                    <Button
                      size="sm"
                      variant={
                        peer.compatibility.isMutualSwap ? "glow" : "outline"
                      }
                      className="w-full"
                      onClick={() => openRequestModal(peer)}
                    >
                      <Send className="h-3.5 w-3.5" /> Propose P2P Swap
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Own Connect P2P Setup Modal (dedicated to Connect P2P!) */}
      <Dialog open={setupOpen} onOpenChange={setSetupOpen}>
        <DialogContent className="w-[95vw] max-w-2xl bg-[#0c0c1e]/98 border-glass-border/80 p-0 overflow-hidden max-h-[90vh] flex flex-col">
          <DialogHeader className="px-6 pt-6 pb-4 border-b border-glass-border/50 bg-gradient-to-r from-emerald-500/10 via-transparent to-transparent">
            <DialogTitle className="text-base flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-emerald-400" />
              My P2P Swap Profile &amp; Availability
            </DialogTitle>
            <DialogDescription className="text-xs">
              Configure your strong &amp; weak subjects, spoken languages, and weekly free hours right here.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={saveP2PSetup} className="flex-1 flex flex-col min-h-0">
            <div className="p-6 space-y-5 overflow-y-auto flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.04] p-4 space-y-2">
                  <Label className="text-emerald-300 font-semibold text-xs">
                    Strong Subjects (I Can Teach)
                  </Label>
                  <TagChipInput
                    values={editStrong}
                    onChange={(next) => {
                      setEditStrong(next);
                      const lower = new Set(next.map((x) => x.toLowerCase()));
                      setEditWeak((prev) =>
                        prev.filter((w) => !lower.has(w.toLowerCase())),
                      );
                    }}
                    suggestions={suggestedSubjects}
                    tone="emerald"
                    placeholder="e.g. EGGD, C Programming..."
                  />
                </div>

                <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.04] p-4 space-y-2">
                  <Label className="text-amber-300 font-semibold text-xs">
                    Weak Subjects (I Need Help With)
                  </Label>
                  <TagChipInput
                    values={editWeak}
                    onChange={(next) => {
                      setEditWeak(next);
                      const lower = new Set(next.map((x) => x.toLowerCase()));
                      setEditStrong((prev) =>
                        prev.filter((s) => !lower.has(s.toLowerCase())),
                      );
                    }}
                    suggestions={suggestedSubjects}
                    tone="amber"
                    placeholder="e.g. Maths, Linear Algebra..."
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Spoken Languages</Label>
                <TagChipInput
                  values={editSpoken}
                  onChange={setEditSpoken}
                  suggestions={["English", "Hindi", "Kannada", "Tamil"]}
                  tone="default"
                  placeholder="English, Hindi..."
                />
              </div>

              <div className="rounded-xl border border-glass-border bg-white/[0.02] p-4 space-y-3">
                <Label className="text-xs font-semibold flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-primary" />
                  Weekly Available Hours
                </Label>
                {editSlots.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {editSlots.map((s, idx) => (
                      <span
                        key={`${s.day}-${s.start}-${idx}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-primary/35 bg-primary/10 px-2.5 py-1 text-xs"
                      >
                        <strong className="text-accent">{s.day}</strong>
                        <span className="tabular-nums text-muted-foreground">
                          {s.start}–{s.end}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setEditSlots((prev) =>
                              prev.filter((_, i) => i !== idx),
                            )
                          }
                          className="text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-xl border border-glass-border bg-input/60 p-1 gap-0.5">
                    {DAYS.map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setSlotDay(d)}
                        className={cn(
                          "px-2 py-1 rounded-lg text-[11px] font-medium cursor-pointer",
                          slotDay === d
                            ? "bg-primary/25 text-accent"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                  <TimeSelect
                    value={slotStart}
                    onValueChange={setSlotStart}
                    className="w-[140px]"
                  />
                  <span className="text-xs text-muted-foreground">to</span>
                  <TimeSelect
                    value={slotEnd}
                    onValueChange={setSlotEnd}
                    className="w-[140px]"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-9"
                    onClick={addSetupSlot}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add
                  </Button>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Short Bio (Optional)</Label>
                <Textarea
                  rows={2}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  placeholder="Preferred study pace, whiteboard focus, etc..."
                />
              </div>
            </div>

            <DialogFooter className="px-6 py-4 border-t border-glass-border/50 bg-muted/20">
              <Button
                type="button"
                variant="outline"
                onClick={() => setSetupOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="glow" disabled={savingSetup}>
                {savingSetup ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Saving...
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4" /> Save Swap Profile
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Propose Swap Dialog */}
      <Dialog
        open={Boolean(reqPeer)}
        onOpenChange={(open) => !open && setReqPeer(null)}
      >
        <DialogContent className="w-[95vw] max-w-md bg-[#0c0c1e]/98 border-glass-border/80 p-0 overflow-hidden">
          <DialogHeader className="px-6 pt-6 pb-4 border-b border-glass-border/50 bg-gradient-to-r from-emerald-500/10 via-transparent to-transparent">
            <DialogTitle className="text-base">
              Connect with {reqPeer?.displayName}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Propose your swap topics and time slot.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={submitRequest} className="p-6 space-y-4">
            <div className="space-y-1.5">
              <Label>Subject I Will Teach</Label>
              <Input
                required
                value={teachSub}
                onChange={(e) => setTeachSub(e.target.value)}
                placeholder="e.g. Linear Algebra"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Subject They Will Teach Me</Label>
              <Input
                required
                value={learnSub}
                onChange={(e) => setLearnSub(e.target.value)}
                placeholder="e.g. EGGD"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Proposed Session Window</Label>
              <Input
                value={proposedSlot}
                onChange={(e) => setProposedSlot(e.target.value)}
                placeholder="e.g. Sat 18:00-19:30"
              />
              {peerSlotOptions.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {peerSlotOptions.slice(0, 4).map((slotStr) => (
                    <button
                      key={slotStr}
                      type="button"
                      onClick={() => setProposedSlot(slotStr)}
                      className={cn(
                        "rounded-lg border px-2.5 py-1 text-[11px] cursor-pointer",
                        proposedSlot === slotStr
                          ? "bg-primary/20 border-primary/50 text-accent"
                          : "border-glass-border bg-white/[0.03] text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {slotStr}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Note (Optional)</Label>
              <Textarea
                rows={2}
                value={reqMsg}
                onChange={(e) => setReqMsg(e.target.value)}
                placeholder="Topics you'd like to cover..."
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setReqPeer(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="glow" disabled={sendingReq}>
                {sendingReq ? "Sending..." : "Send Connect Request"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
