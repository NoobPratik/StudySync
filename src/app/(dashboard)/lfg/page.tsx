"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Users,
  Plus,
  Search,
  MessageSquare,
  Check,
  X,
  Send,
  Trash2,
  Loader2,
  Calendar,
  Sparkles,
  Code2,
  BookOpen,
  UserCheck,
  Shield,
  Briefcase,
  ChevronDown,
  ChevronUp,
  Languages,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { DateInputDDMMYYYY } from "@/components/ui/date-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  SegmentedControl,
  StudioSwitch,
  TagChipInput,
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
import { cn, formatDate } from "@/lib/utils";

interface LfgMember {
  id: string;
  userId: string;
  displayName: string;
  branch: string | null;
  year: string | null;
  role: string | null;
  pitch: string | null;
  status: string;
  skills: string[];
}

interface LfgPostItem {
  id: string;
  creatorId: string;
  isOwner: boolean;
  title: string;
  category: string;
  description: string;
  eventOrCourse: string | null;
  targetGender: string;
  targetYear: string;
  spokenLanguages: string[];
  codingLanguages: string[];
  preferredLanguages: string[];
  neededRoles: string[];
  institutionOnly: boolean;
  maxMembers: number;
  acceptedCount: number;
  status: string;
  eventDate: string | null;
  createdAt: string;
  messageCount: number;
  myMembership: { id: string; status: string; role: string | null } | null;
  creator: {
    id: string;
    displayName: string;
    branch: string | null;
    year: string | null;
    institution: string | null;
    gender: string | null;
    contactHandle: string | null;
  };
  memberships: LfgMember[];
}

interface LfgMessageItem {
  id: string;
  userId: string;
  senderName: string;
  content: string;
  createdAt: string;
}

const CATEGORY_OPTIONS = [
  { value: "ALL", label: "All Teams" },
  { value: "HACKATHON", label: "Hackathons" },
  { value: "PROJECT", label: "Group Projects" },
  { value: "STUDY_GROUP", label: "Study Groups" },
] as const;

const GENDER_LABELS: Record<string, string> = {
  ANY: "Open to All",
  FEMALE: "Women / Female-Only",
  MALE: "Male",
  COED: "Balanced / Co-ed",
};

const CATEGORY_LABELS: Record<string, string> = {
  HACKATHON: "Hackathon",
  PROJECT: "Group Project",
  STUDY_GROUP: "Study Group",
};

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("");
}

export default function LfgPage() {
  const [loading, setLoading] = useState(true);
  const [onlineEnabled, setOnlineEnabled] = useState(false);
  const [allowLfg, setAllowLfg] = useState(false);
  const [posts, setPosts] = useState<LfgPostItem[]>([]);

  // Filters
  const [category, setCategory] = useState<"ALL" | "HACKATHON" | "PROJECT" | "STUDY_GROUP">("ALL");
  const [genderFilter, setGenderFilter] = useState("ALL");
  const [yearFilter, setYearFilter] = useState("ALL");
  const [langFilter, setLangFilter] = useState("");
  const [searchQ, setSearchQ] = useState("");
  const [hideFull, setHideFull] = useState(false);

  // Create Post Dialog (Minimal required, optional expandable criteria)
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [showOptionalCriteria, setShowOptionalCriteria] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState<"HACKATHON" | "PROJECT" | "STUDY_GROUP">("HACKATHON");
  const [newMaxMembers, setNewMaxMembers] = useState(4);
  const [newEventOrCourse, setNewEventOrCourse] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newGender, setNewGender] = useState("ANY");
  const [newYear, setNewYear] = useState("ANY");
  const [newSpokenLangs, setNewSpokenLangs] = useState<string[]>([]);
  const [newCodingLangs, setNewCodingLangs] = useState<string[]>([]);
  const [newRoles, setNewRoles] = useState<string[]>([]);
  const [newEventDate, setNewEventDate] = useState("");
  const [newInstOnly, setNewInstOnly] = useState(false);

  // Apply Dialog
  const [applyPost, setApplyPost] = useState<LfgPostItem | null>(null);
  const [applyRole, setApplyRole] = useState("");
  const [applyPitch, setApplyPitch] = useState("");
  const [applying, setApplying] = useState(false);

  // Group Chat Dialog
  const [chatPost, setChatPost] = useState<LfgPostItem | null>(null);
  const [chatMessages, setChatMessages] = useState<LfgMessageItem[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [sendingMsg, setSendingMsg] = useState(false);

  const loadPosts = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        category,
        gender: genderFilter,
        year: yearFilter,
        language: langFilter,
        q: searchQ,
        hideFull: hideFull ? "1" : "0",
      });
      const res = await fetch(`/api/online/lfg?${qs.toString()}`);
      if (!res.ok) throw new Error();
      const d = await res.json();
      setOnlineEnabled(Boolean(d.onlineEnabled));
      setAllowLfg(Boolean(d.allowLfg));
      setPosts(d.posts || []);
    } catch {
      toast.error("Failed to load Team Finder posts");
    } finally {
      setLoading(false);
    }
  }, [category, genderFilter, yearFilter, langFilter, searchQ, hideFull]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadPosts();
    }, 0);
    return () => clearTimeout(t);
  }, [loadPosts]);

  useEffect(() => {
    if (!chatPost) return;
    let active = true;
    const fetchChat = () => {
      fetch(`/api/online/lfg/${chatPost.id}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (active && d?.messages) setChatMessages(d.messages);
        })
        .catch(() => {});
    };
    fetchChat();
    const timer = setInterval(fetchChat, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [chatPost]);

  async function handleCreatePost(e: React.FormEvent) {
    e.preventDefault();
    if (newTitle.trim().length < 2) {
      toast.error("Enter a quick title for your group");
      return;
    }
    setCreating(true);
    try {
      const res = await fetch("/api/online/lfg", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle.trim(),
          category: newCategory,
          maxMembers: Number(newMaxMembers) || 4,
          description: newDesc.trim(),
          eventOrCourse: newEventOrCourse.trim() || null,
          targetGender: newGender,
          targetYear: newYear,
          spokenLanguages: newSpokenLangs,
          codingLanguages: newCodingLangs,
          neededRoles: newRoles,
          institutionOnly: newInstOnly,
          eventDate: newEventDate || null,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Failed to create post");
      toast.success("Team listing published!");
      setCreateOpen(false);
      setNewTitle("");
      setNewDesc("");
      setNewEventOrCourse("");
      setNewSpokenLangs([]);
      setNewCodingLangs([]);
      setNewRoles([]);
      setNewEventDate("");
      setShowOptionalCriteria(false);
      loadPosts();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create post");
    } finally {
      setCreating(false);
    }
  }

  async function handleApply(e: React.FormEvent) {
    e.preventDefault();
    if (!applyPost) return;
    setApplying(true);
    try {
      const res = await fetch(`/api/online/lfg/${applyPost.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "apply",
          role: applyRole.trim() || undefined,
          pitch: applyPitch.trim() || undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Failed to apply");
      toast.success("Application sent to team lead!");
      setApplyPost(null);
      setApplyRole("");
      setApplyPitch("");
      loadPosts();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to apply");
    } finally {
      setApplying(false);
    }
  }

  async function handleDecide(
    postId: string,
    membershipId: string,
    decision: "ACCEPTED" | "DECLINED",
  ) {
    try {
      const res = await fetch(`/api/online/lfg/${postId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "decide", membershipId, decision }),
      });
      if (!res.ok) throw new Error();
      toast.success(
        decision === "ACCEPTED" ? "Teammate accepted!" : "Request declined",
      );
      loadPosts();
    } catch {
      toast.error("Failed to update request");
    }
  }

  async function handleDelete(postId: string) {
    try {
      const res = await fetch(`/api/online/lfg/${postId}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      toast.success("Listing removed");
      loadPosts();
    } catch {
      toast.error("Failed to delete listing");
    }
  }

  async function sendChatMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!chatPost || !chatInput.trim()) return;
    setSendingMsg(true);
    try {
      const res = await fetch(`/api/online/lfg/${chatPost.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "message", content: chatInput.trim() }),
      });
      if (!res.ok) throw new Error();
      setChatInput("");
      const listRes = await fetch(`/api/online/lfg/${chatPost.id}`);
      if (listRes.ok) {
        const d = await listRes.json();
        setChatMessages(d.messages || []);
      }
    } catch {
      toast.error("Failed to send message");
    } finally {
      setSendingMsg(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Users}
        eyebrow="Community & Squads"
        accentColor="violet"
        title={
          <>
            Team <span className="gradient-text">Finder (LFG)</span>
          </>
        }
        description="Post a 5-second team request or filter hackathon squads and study groups cleanly."
        primaryAction={
          onlineEnabled && allowLfg ? (
            <Button variant="glow" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> Quick Post Team
            </Button>
          ) : undefined
        }
      />

      {!loading && (!onlineEnabled || !allowLfg) ? (
        <OnlineOptInGate
          featureName="Team Finder (LFG)"
          reason={!onlineEnabled ? "disabled" : "subfeature_off"}
          description="Enable Online Mode in Settings to browse or post hackathon squads, mini-project partners, and study groups."
          highlights={[
            "5-second quick group creation (all criteria optional)",
            "Separate Spoken Language vs Tech Stack filtering",
            "Hackathon criteria (Women-in-Tech / Year / Size)",
            "Built-in private team coordination chat",
          ]}
        />
      ) : (
        <>
          {/* Filter Bar */}
          <div className="studio-shell">
            <div className="p-4 sm:p-5 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <SegmentedControl
                  value={category}
                  onChange={setCategory}
                  options={CATEGORY_OPTIONS}
                  className="overflow-x-auto max-w-full"
                />

                <div className="flex items-center gap-3 flex-wrap">
                  <div className="flex items-center gap-2 rounded-xl border border-glass-border bg-white/[0.03] px-3 py-1.5">
                    <span className="text-xs text-muted-foreground">
                      Open Seats Only
                    </span>
                    <StudioSwitch
                      checked={hideFull}
                      onCheckedChange={setHideFull}
                      ariaLabel="Show only teams with open seats"
                    />
                  </div>
                  <Badge variant="outline" className="h-8 px-3 text-xs tabular-nums">
                    {posts.length} squad{posts.length === 1 ? "" : "s"}
                  </Badge>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 pt-2 border-t border-glass-border/50">
                <div className="lg:col-span-5 relative">
                  <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-3" />
                  <Input
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder="Search title, stack (React, C), or event..."
                    className="pl-9 h-9 text-xs"
                  />
                </div>

                <div className="lg:col-span-3">
                  <Select value={genderFilter} onValueChange={setGenderFilter}>
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue placeholder="Gender Criteria" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All Gender Criteria</SelectItem>
                      <SelectItem value="ANY">Open to All</SelectItem>
                      <SelectItem value="FEMALE">Women / Female-Only</SelectItem>
                      <SelectItem value="MALE">Male</SelectItem>
                      <SelectItem value="COED">Balanced / Co-ed</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="lg:col-span-2">
                  <Select value={yearFilter} onValueChange={setYearFilter}>
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue placeholder="Academic Year" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All Years</SelectItem>
                      <SelectItem value="ANY">Any Year</SelectItem>
                      <SelectItem value="1st">1st Year</SelectItem>
                      <SelectItem value="2nd">2nd Year</SelectItem>
                      <SelectItem value="3rd">3rd Year</SelectItem>
                      <SelectItem value="4th">4th Year</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="lg:col-span-2">
                  <Input
                    value={langFilter}
                    onChange={(e) => setLangFilter(e.target.value)}
                    placeholder="Spoken / coding lang..."
                    className="h-9 text-xs"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Squad Cards Grid */}
          {loading ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-56 rounded-2xl shimmer" />
              ))}
            </div>
          ) : posts.length === 0 ? (
            <div className="studio-shell p-10 text-center space-y-3">
              <div className="h-12 w-12 rounded-2xl bg-primary/15 border border-primary/30 flex items-center justify-center mx-auto text-primary">
                <Sparkles className="h-5 w-5" />
              </div>
              <h3 className="text-base font-semibold text-foreground">
                No teams match right now
              </h3>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Be the first to post a quick hackathon or project squad — only a title and size are needed.
              </p>
              <Button variant="glow" size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" /> Quick Post Team
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {posts.map((post) => {
                const isMember =
                  post.isOwner || post.myMembership?.status === "ACCEPTED";
                const pendingMembers = post.memberships.filter(
                  (m) => m.status === "PENDING",
                );
                const acceptedMembers = post.memberships.filter(
                  (m) => m.status === "ACCEPTED",
                );
                const seatPercent = Math.min(
                  100,
                  Math.round(
                    (post.acceptedCount / Math.max(1, post.maxMembers)) * 100,
                  ),
                );
                const seatsLeft = Math.max(
                  0,
                  post.maxMembers - post.acceptedCount,
                );

                return (
                  <div
                    key={post.id}
                    className="studio-shell flex flex-col justify-between hover:border-primary/40 transition-colors"
                  >
                    <div className="px-5 py-4 border-b border-glass-border/60 bg-muted/20 flex items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge variant="default" className="text-[10px]">
                            {CATEGORY_LABELS[post.category] || post.category}
                          </Badge>
                          <Badge
                            variant={post.status === "FULL" ? "warning" : "success"}
                            className="text-[10px]"
                          >
                            {seatsLeft > 0
                              ? `${seatsLeft} spot${seatsLeft === 1 ? "" : "s"} left`
                              : "Team Full"}
                          </Badge>
                          {post.institutionOnly && (
                            <Badge variant="outline" className="text-[10px] gap-1">
                              <Shield className="h-2.5 w-2.5 text-emerald-400" />
                              Same Campus
                            </Badge>
                          )}
                        </div>
                        <h3 className="text-base font-bold text-foreground leading-snug">
                          {post.title}
                        </h3>
                        {post.eventOrCourse && (
                          <p className="text-xs text-accent flex items-center gap-1.5">
                            <BookOpen className="h-3.5 w-3.5 text-primary shrink-0" />
                            <span>{post.eventOrCourse}</span>
                          </p>
                        )}
                      </div>

                      {post.isOwner && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                          onClick={() => handleDelete(post.id)}
                          title="Delete listing"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>

                    <div className="p-5 space-y-4 flex-1 flex flex-col justify-between">
                      <div className="space-y-3.5">
                        {post.description && (
                          <p className="text-xs text-muted-foreground leading-relaxed whitespace-pre-line">
                            {post.description}
                          </p>
                        )}

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-muted-foreground font-medium">
                              Squad Slots
                            </span>
                            <span className="tabular-nums font-semibold text-foreground">
                              {post.acceptedCount} / {post.maxMembers}
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                            <div
                              className={cn(
                                "h-full rounded-full transition-all",
                                post.status === "FULL"
                                  ? "bg-amber-400"
                                  : "bg-gradient-to-r from-primary to-secondary",
                              )}
                              style={{ width: `${seatPercent}%` }}
                            />
                          </div>
                        </div>

                        {/* Separated Spoken Languages vs Coding Stack & Criteria */}
                        <div className="flex flex-wrap gap-1.5">
                          {post.targetGender !== "ANY" && (
                            <span className="inline-flex items-center rounded-lg border border-glass-border bg-white/[0.03] px-2.5 py-1 text-[11px] text-foreground">
                              {GENDER_LABELS[post.targetGender] || post.targetGender}
                            </span>
                          )}
                          {post.targetYear !== "ANY" && (
                            <span className="inline-flex items-center rounded-lg border border-glass-border bg-white/[0.03] px-2.5 py-1 text-[11px] text-foreground">
                              {post.targetYear} Year
                            </span>
                          )}
                          {post.eventDate && (
                            <span className="inline-flex items-center gap-1 rounded-lg border border-glass-border bg-white/[0.03] px-2.5 py-1 text-[11px] text-foreground">
                              <Calendar className="h-3 w-3 text-primary" />
                              {formatDate(post.eventDate)}
                            </span>
                          )}
                          {post.spokenLanguages.map((lang) => (
                            <span
                              key={`sp-${lang}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] text-sky-300"
                            >
                              <Languages className="h-3 w-3" />
                              {lang}
                            </span>
                          ))}
                          {post.codingLanguages.map((lang) => (
                            <span
                              key={`cd-${lang}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-primary/35 bg-primary/15 px-2.5 py-1 text-[11px] text-accent"
                            >
                              <Code2 className="h-3 w-3" />
                              {lang}
                            </span>
                          ))}
                          {post.neededRoles.map((r) => (
                            <span
                              key={r}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-300"
                            >
                              <Briefcase className="h-3 w-3" />
                              {r}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-3 pt-2 border-t border-glass-border/50">
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="h-7 w-7 rounded-full bg-primary/20 border border-primary/40 flex items-center justify-center text-[10px] font-bold text-accent shrink-0">
                              {initials(post.creator.displayName)}
                            </div>
                            <div className="min-w-0">
                              <p className="font-semibold text-foreground truncate">
                                {post.creator.displayName}
                              </p>
                              {(post.creator.branch || post.creator.year) && (
                                <p className="text-[11px] text-muted-foreground truncate">
                                  {[post.creator.branch, post.creator.year]
                                    .filter(Boolean)
                                    .join(" • ")}
                                </p>
                              )}
                            </div>
                          </div>
                          {acceptedMembers.length > 0 && (
                            <span className="text-[11px] text-emerald-400 flex items-center gap-1 shrink-0 font-medium">
                              <UserCheck className="h-3.5 w-3.5" />+
                              {acceptedMembers.length} joined
                            </span>
                          )}
                        </div>

                        {post.isOwner && pendingMembers.length > 0 && (
                          <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-3 space-y-2">
                            <p className="text-[11px] font-semibold text-amber-300">
                              Incoming Requests ({pendingMembers.length})
                            </p>
                            {pendingMembers.map((req) => (
                              <div
                                key={req.id}
                                className="flex items-start justify-between gap-2.5 rounded-lg border border-glass-border bg-[#0c0c1e]/80 p-2.5 text-xs"
                              >
                                <div className="min-w-0">
                                  <p className="font-semibold text-foreground">
                                    {req.displayName}
                                    {req.role ? ` • ${req.role}` : ""}
                                  </p>
                                  {req.pitch && (
                                    <p className="text-muted-foreground text-[11px] mt-0.5">
                                      {req.pitch}
                                    </p>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <Button
                                    size="icon"
                                    variant="outline"
                                    className="h-8 w-8 border-emerald-500/35 hover:bg-emerald-500/15"
                                    onClick={() =>
                                      handleDecide(post.id, req.id, "ACCEPTED")
                                    }
                                    title="Accept"
                                  >
                                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="outline"
                                    className="h-8 w-8 border-rose-500/35 hover:bg-rose-500/15"
                                    onClick={() =>
                                      handleDecide(post.id, req.id, "DECLINED")
                                    }
                                    title="Decline"
                                  >
                                    <X className="h-3.5 w-3.5 text-rose-400" />
                                  </Button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {isMember ? (
                          <Button
                            size="sm"
                            variant="glow"
                            className="w-full"
                            onClick={() => setChatPost(post)}
                          >
                            <MessageSquare className="h-3.5 w-3.5" /> Open Team
                            Chat ({post.messageCount})
                          </Button>
                        ) : post.myMembership?.status === "PENDING" ? (
                          <Badge variant="warning" className="w-full justify-center py-1.5">
                            Application Pending Review
                          </Badge>
                        ) : post.myMembership?.status === "DECLINED" ? (
                          <Badge variant="outline" className="w-full justify-center py-1.5">
                            Request Declined
                          </Badge>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            className="w-full hover:border-primary/50"
                            disabled={post.status !== "OPEN"}
                            onClick={() => {
                              setApplyPost(post);
                              setApplyRole(post.neededRoles[0] || "");
                            }}
                          >
                            Apply to Join Squad
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Fast Create Post Dialog — minimal required + optional expandable criteria */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="w-[95vw] max-w-xl bg-[#0c0c1e]/98 border-glass-border/80 p-0 overflow-hidden max-h-[90vh] flex flex-col">
          <DialogHeader className="px-6 pt-6 pb-4 border-b border-glass-border/50 bg-gradient-to-r from-primary/10 via-transparent to-transparent">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-xl bg-primary/15 border border-primary/30 flex items-center justify-center shrink-0">
                <Users className="h-4 w-4 text-primary" />
              </div>
              <div>
                <DialogTitle className="text-base">Quick Team Post</DialogTitle>
                <DialogDescription className="text-xs">
                  Just a title and squad size to publish — everything else is optional.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <form onSubmit={handleCreatePost} className="flex-1 flex flex-col min-h-0">
            <div className="p-6 space-y-5 overflow-y-auto flex-1">
              {/* Essential 3 Fields */}
              <div className="space-y-1.5">
                <Label>Group Title</Label>
                <Input
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g., 4-Member Hackathon Squad / DBMS Project Partner"
                />
              </div>

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Type</Label>
                  <SegmentedControl
                    value={newCategory}
                    onChange={setNewCategory}
                    className="w-full grid grid-cols-3"
                    options={[
                      { value: "HACKATHON", label: "Hackathon" },
                      { value: "PROJECT", label: "Project" },
                      { value: "STUDY_GROUP", label: "Study Pod" },
                    ]}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>Squad Size</Label>
                  <div className="grid grid-cols-5 gap-2">
                    {[2, 3, 4, 5, 6].map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setNewMaxMembers(sz)}
                        className={cn(
                          "h-9 rounded-xl border text-xs font-semibold tabular-nums transition-all cursor-pointer",
                          newMaxMembers === sz
                            ? "bg-primary/20 border-primary/50 text-accent"
                            : "border-glass-border bg-white/[0.02] text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Optional Criteria Accordion */}
              <button
                type="button"
                onClick={() => setShowOptionalCriteria((v) => !v)}
                className="w-full rounded-xl border border-glass-border/80 bg-white/[0.02] hover:bg-white/[0.04] px-4 py-2.5 flex items-center justify-between text-xs font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                <span>
                  Optional criteria (spoken vs coding languages, gender, year, notes)
                </span>
                {showOptionalCriteria ? (
                  <ChevronUp className="h-4 w-4 text-primary" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-primary" />
                )}
              </button>

              {showOptionalCriteria && (
                <div className="space-y-4 pt-1 border-t border-glass-border/40">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label>Spoken Language(s) (Optional)</Label>
                      <TagChipInput
                        values={newSpokenLangs}
                        onChange={setNewSpokenLangs}
                        placeholder="English, Hindi, Kannada..."
                        suggestions={["English", "Hindi", "Kannada", "Tamil", "Telugu"]}
                        tone="default"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label>Coding Stack / Languages (Optional)</Label>
                      <TagChipInput
                        values={newCodingLangs}
                        onChange={setNewCodingLangs}
                        placeholder="Python, TypeScript, C, React..."
                        suggestions={["Python", "TypeScript", "React", "C / C++", "Java", "AI/ML"]}
                        tone="primary"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label>Gender Criteria</Label>
                      <Select value={newGender} onValueChange={setNewGender}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ANY">Open to All</SelectItem>
                          <SelectItem value="FEMALE">Women / Female-Only</SelectItem>
                          <SelectItem value="MALE">Male</SelectItem>
                          <SelectItem value="COED">Balanced / Co-ed</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label>Academic Year</Label>
                      <Select value={newYear} onValueChange={setNewYear}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ANY">Any Year</SelectItem>
                          <SelectItem value="1st">1st Year</SelectItem>
                          <SelectItem value="2nd">2nd Year</SelectItem>
                          <SelectItem value="3rd">3rd Year</SelectItem>
                          <SelectItem value="4th">4th Year</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label>Event / Course (Optional)</Label>
                      <Input
                        value={newEventOrCourse}
                        onChange={(e) => setNewEventOrCourse(e.target.value)}
                        placeholder="SIH 2026 / DBMS Mini-Project"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label>Event Date (Optional)</Label>
                      <DateInputDDMMYYYY
                        value={newEventDate}
                        onChange={setNewEventDate}
                        placeholder="DD/MM/YYYY"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label>Roles Needed (Optional)</Label>
                    <TagChipInput
                      values={newRoles}
                      onChange={setNewRoles}
                      placeholder="Backend, Frontend, ML, Designer..."
                      suggestions={["Backend", "Frontend", "ML / AI", "UI/UX", "Hardware"]}
                      tone="emerald"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label>Notes / Details (Optional)</Label>
                    <Textarea
                      rows={2}
                      value={newDesc}
                      onChange={(e) => setNewDesc(e.target.value)}
                      placeholder="Extra details or expectations if any..."
                    />
                  </div>

                  <div
                    onClick={() => setNewInstOnly((v) => !v)}
                    className={cn(
                      "rounded-xl border p-3 flex items-center justify-between gap-3 cursor-pointer transition-colors",
                      newInstOnly
                        ? "border-primary/40 bg-primary/[0.06]"
                        : "border-glass-border bg-white/[0.02]",
                    )}
                  >
                    <span className="text-xs font-medium text-foreground">
                      Restrict to same institution / campus only
                    </span>
                    <div onClick={(e) => e.stopPropagation()}>
                      <StudioSwitch
                        checked={newInstOnly}
                        onCheckedChange={setNewInstOnly}
                        ariaLabel="Restrict to my institution"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            <DialogFooter className="px-6 py-4 border-t border-glass-border/50 bg-muted/20">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="glow" disabled={creating}>
                {creating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Publishing...
                  </>
                ) : (
                  "Publish Team Post"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Apply Dialog */}
      <Dialog
        open={Boolean(applyPost)}
        onOpenChange={(open) => !open && setApplyPost(null)}
      >
        <DialogContent className="max-w-md bg-[#0c0c1e]/98 border-glass-border/80">
          <DialogHeader>
            <DialogTitle>Join {applyPost?.title}</DialogTitle>
            <DialogDescription>
              Optionally mention a role or quick note for the squad lead.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleApply} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label>Role (Optional)</Label>
              <Input
                value={applyRole}
                onChange={(e) => setApplyRole(e.target.value)}
                placeholder="e.g. Backend / Frontend / All-rounder"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Quick Note (Optional)</Label>
              <Textarea
                rows={2}
                value={applyPitch}
                onChange={(e) => setApplyPitch(e.target.value)}
                placeholder="Share your stack or availability..."
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setApplyPost(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="glow" disabled={applying}>
                {applying ? "Sending..." : "Request to Join"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Team Chat Dialog */}
      <Dialog
        open={Boolean(chatPost)}
        onOpenChange={(open) => !open && setChatPost(null)}
      >
        <DialogContent className="max-w-lg bg-[#0c0c1e]/98 border-glass-border/80 p-0 overflow-hidden">
          <DialogHeader className="px-6 pt-5 pb-3.5 border-b border-glass-border/60 bg-muted/20">
            <DialogTitle className="flex items-center gap-2 text-base">
              <MessageSquare className="h-4 w-4 text-primary" />
              {chatPost?.title}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Team coordination chat ({chatPost?.acceptedCount}/{chatPost?.maxMembers}{" "}
              members)
            </DialogDescription>
          </DialogHeader>

          <div className="p-5 space-y-4">
            <div className="h-80 overflow-y-auto rounded-xl border border-glass-border bg-[#080816] p-3.5 space-y-2.5">
              {chatMessages.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-16">
                  No messages yet — introduce yourself and plan kickoff!
                </p>
              ) : (
                chatMessages.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-xl bg-white/[0.04] border border-glass-border/70 px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-semibold text-accent">
                        {m.senderName}
                      </span>
                      <span className="text-[10px] text-muted-foreground tabular-nums">
                        {new Date(m.createdAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    <p className="text-foreground whitespace-pre-wrap leading-relaxed">
                      {m.content}
                    </p>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={sendChatMessage} className="flex gap-2">
              <Input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Message your squad..."
              />
              <Button type="submit" variant="glow" disabled={sendingMsg}>
                <Send className="h-4 w-4" />
              </Button>
            </form>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
