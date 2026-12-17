"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Video,
  VideoOff,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Send,
  FileDown,
  Save,
  MessageSquare,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { SegmentedControl } from "@/components/ui/studio-controls";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import {
  P2PWhiteboard,
  type WhiteboardStroke,
} from "@/components/p2p-whiteboard";
import { exportElementAsPdf } from "@/lib/export-pdf";
import { cn } from "@/lib/utils";

interface SessionData {
  id: string;
  title: string;
  teachTopicA: string | null;
  teachTopicB: string | null;
  scheduledSlot: string | null;
  status: string;
  sharedNotes: string;
  notesRev: number;
  whiteboard: WhiteboardStroke[];
  whiteboardRev: number;
  isHost: boolean;
  meId: string;
  partnerName: string;
  partnerId: string;
}

interface ChatMessage {
  id: string;
  userId: string;
  senderName: string;
  content: string;
  createdAt: string;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

export default function PeerStudyRoomPage() {
  const params = useParams<{ id: string }>();
  const sessionId = params.id;

  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<SessionData | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [strokes, setStrokes] = useState<WhiteboardStroke[]>([]);
  const [notesText, setNotesText] = useState("");
  const [notesMode, setNotesMode] = useState<"edit" | "preview">("edit");
  const [notesSaving, setNotesSaving] = useState(false);
  const [chatInput, setChatInput] = useState("");
  const [sendingChat, setSendingChat] = useState(false);
  const [centerTab, setCenterTab] = useState<"whiteboard" | "chat">("whiteboard");

  const lastNotesRevRef = useRef(-1);
  const lastBoardRevRef = useRef(-1);
  const lastSignalTsRef = useRef(0);
  const notesDirtyRef = useRef(false);
  const pdfNotesRef = useRef<HTMLDivElement>(null);

  // WebRTC Meet State
  const [callState, setCallState] = useState<"idle" | "connecting" | "live">(
    "idle",
  );
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [sharingScreen, setSharingScreen] = useState(false);
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);

  const postRoomAction = useCallback(
    async (payload: Record<string, unknown>) => {
      const res = await fetch(`/api/online/sessions/${sessionId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("Room sync failed");
      return res.json();
    },
    [sessionId],
  );

  const stopCall = useCallback(
    async (notifyPeer = true) => {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      if (pcRef.current) {
        pcRef.current.close();
        pcRef.current = null;
      }
      if (localVideoRef.current) localVideoRef.current.srcObject = null;
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
      pendingIceRef.current = [];
      setHasRemoteVideo(false);
      setSharingScreen(false);
      setCallState("idle");
      if (notifyPeer) {
        try {
          await postRoomAction({
            action: "signal",
            signalType: "hangup",
            payload: "ended",
          });
        } catch {
          // ignore cleanup signal errors
        }
      }
    },
    [postRoomAction],
  );

  const createPeerConnection = useCallback(() => {
    if (pcRef.current) return pcRef.current;
    const pc = new RTCPeerConnection(RTC_CONFIG);

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        postRoomAction({
          action: "signal",
          signalType: "ice",
          payload: JSON.stringify(ev.candidate.toJSON()),
        }).catch(() => {});
      }
    };

    pc.ontrack = (ev) => {
      const [stream] = ev.streams;
      if (stream && remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = stream;
        setHasRemoteVideo(true);
        setCallState("live");
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") {
        setCallState("live");
      } else if (
        pc.connectionState === "disconnected" ||
        pc.connectionState === "failed"
      ) {
        setHasRemoteVideo(false);
      }
    };

    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        pc.addTrack(track, localStreamRef.current);
      }
    }

    pcRef.current = pc;
    return pc;
  }, [postRoomAction]);

  const acquireLocalMedia = useCallback(async () => {
    if (localStreamRef.current) return localStreamRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });
      localStreamRef.current = stream;
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;
      setCamOff(false);
      setMicMuted(false);
      return stream;
    } catch {
      const audioStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });
      localStreamRef.current = audioStream;
      setCamOff(true);
      setMicMuted(false);
      return audioStream;
    }
  }, []);

  const startCall = useCallback(async () => {
    try {
      setCallState("connecting");
      await acquireLocalMedia();
      const pc = createPeerConnection();
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await postRoomAction({
        action: "signal",
        signalType: "offer",
        payload: JSON.stringify(offer),
      });
      toast.success("Call offer sent to peer — waiting for them to join");
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Camera/Mic unavailable — keep collaborating with Whiteboard, Chat & Notes",
      );
      stopCall(false);
    }
  }, [acquireLocalMedia, createPeerConnection, postRoomAction, stopCall]);

  const handleIncomingSignals = useCallback(
    async (
      signals: Array<{ signalType: string; payload: string; ts: number }>,
    ) => {
      for (const sig of signals) {
        if (sig.ts > lastSignalTsRef.current) {
          lastSignalTsRef.current = sig.ts;
        }
        try {
          if (sig.signalType === "hangup") {
            stopCall(false);
            toast.info("Peer left the video call");
            continue;
          }

          if (sig.signalType === "offer") {
            setCallState("connecting");
            try {
              await acquireLocalMedia();
            } catch {
              // Receiver can answer even without mic/cam
            }
            const pc = createPeerConnection();
            const offer = JSON.parse(sig.payload) as RTCSessionDescriptionInit;
            await pc.setRemoteDescription(new RTCSessionDescription(offer));
            for (const c of pendingIceRef.current) {
              await pc.addIceCandidate(new RTCIceCandidate(c));
            }
            pendingIceRef.current = [];
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await postRoomAction({
              action: "signal",
              signalType: "answer",
              payload: JSON.stringify(answer),
            });
          } else if (sig.signalType === "answer" && pcRef.current) {
            const answer = JSON.parse(sig.payload) as RTCSessionDescriptionInit;
            if (!pcRef.current.currentRemoteDescription) {
              await pcRef.current.setRemoteDescription(
                new RTCSessionDescription(answer),
              );
              for (const c of pendingIceRef.current) {
                await pcRef.current.addIceCandidate(new RTCIceCandidate(c));
              }
              pendingIceRef.current = [];
            }
          } else if (sig.signalType === "ice") {
            const candidate = JSON.parse(sig.payload) as RTCIceCandidateInit;
            if (pcRef.current && pcRef.current.remoteDescription) {
              await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate));
            } else {
              pendingIceRef.current.push(candidate);
            }
          }
        } catch {
          // ignore duplicate/stale signal
        }
      }
    },
    [acquireLocalMedia, createPeerConnection, postRoomAction, stopCall],
  );

  useEffect(() => {
    let active = true;
    if (!lastSignalTsRef.current) {
      lastSignalTsRef.current = Date.now() - 10_000;
    }
    const syncRoom = async () => {
      try {
        const res = await fetch(
          `/api/online/sessions/${sessionId}?afterSignalTs=${lastSignalTsRef.current}`,
        );
        if (!res.ok) return;
        const d = await res.json();
        if (!active || !d.session) return;
        const s: SessionData = d.session;
        setSession(s);
        setMessages(d.messages || []);

        if (s.whiteboardRev !== lastBoardRevRef.current) {
          lastBoardRevRef.current = s.whiteboardRev;
          setStrokes(s.whiteboard || []);
        }
        if (s.notesRev !== lastNotesRevRef.current && !notesDirtyRef.current) {
          lastNotesRevRef.current = s.notesRev;
          setNotesText(s.sharedNotes || "");
        }
        if (Array.isArray(d.signals) && d.signals.length > 0) {
          await handleIncomingSignals(d.signals);
        }
      } catch {
        // ignore transient errors
      } finally {
        if (active) setLoading(false);
      }
    };

    syncRoom();
    const interval = setInterval(syncRoom, 2000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [sessionId, handleIncomingSignals]);

  useEffect(() => {
    return () => {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (pcRef.current) {
        pcRef.current.close();
      }
    };
  }, []);

  async function toggleMic() {
    if (!localStreamRef.current) return;
    const next = !micMuted;
    localStreamRef.current.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMicMuted(next);
  }

  async function toggleCam() {
    if (!localStreamRef.current) return;
    const next = !camOff;
    localStreamRef.current.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
    setCamOff(next);
  }

  async function toggleScreenShare() {
    if (!pcRef.current) return;
    try {
      if (!sharingScreen) {
        const screen = await navigator.mediaDevices.getDisplayMedia({
          video: true,
        });
        const track = screen.getVideoTracks()[0];
        const sender = pcRef.current
          .getSenders()
          .find((s) => s.track?.kind === "video");
        if (sender && track) {
          await sender.replaceTrack(track);
          if (localVideoRef.current) localVideoRef.current.srcObject = screen;
          setSharingScreen(true);
          track.onended = () => {
            setSharingScreen(false);
            const camTrack = localStreamRef.current?.getVideoTracks()[0];
            if (camTrack && sender) sender.replaceTrack(camTrack);
            if (localVideoRef.current && localStreamRef.current) {
              localVideoRef.current.srcObject = localStreamRef.current;
            }
          };
        }
      } else {
        const camTrack = localStreamRef.current?.getVideoTracks()[0];
        const sender = pcRef.current
          .getSenders()
          .find((s) => s.track?.kind === "video");
        if (camTrack && sender) await sender.replaceTrack(camTrack);
        if (localVideoRef.current && localStreamRef.current) {
          localVideoRef.current.srcObject = localStreamRef.current;
        }
        setSharingScreen(false);
      }
    } catch {
      toast.error("Screen share cancelled or blocked");
    }
  }

  async function sendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!chatInput.trim()) return;
    setSendingChat(true);
    try {
      await postRoomAction({ action: "chat", content: chatInput.trim() });
      setChatInput("");
      const res = await fetch(`/api/online/sessions/${sessionId}`);
      if (res.ok) {
        const d = await res.json();
        setMessages(d.messages || []);
      }
    } catch {
      toast.error("Failed to send chat message");
    } finally {
      setSendingChat(false);
    }
  }

  async function saveNotes() {
    setNotesSaving(true);
    try {
      const res = await postRoomAction({ action: "notes", sharedNotes: notesText });
      lastNotesRevRef.current = res.notesRev;
      notesDirtyRef.current = false;
      toast.success("Shared notes synced");
    } catch {
      toast.error("Failed to sync notes");
    } finally {
      setNotesSaving(false);
    }
  }

  async function commitStroke(stroke: WhiteboardStroke) {
    setStrokes((prev) => [...prev, stroke]);
    try {
      const res = await postRoomAction({ action: "whiteboard_stroke", stroke });
      lastBoardRevRef.current = res.whiteboardRev;
    } catch {
      toast.error("Failed to sync stroke");
    }
  }

  async function undoBoard() {
    setStrokes((prev) => prev.slice(0, -1));
    try {
      const res = await postRoomAction({ action: "whiteboard_undo" });
      lastBoardRevRef.current = res.whiteboardRev;
    } catch {
      toast.error("Undo failed");
    }
  }

  async function clearBoard() {
    setStrokes([]);
    try {
      const res = await postRoomAction({ action: "whiteboard_clear" });
      lastBoardRevRef.current = res.whiteboardRev;
    } catch {
      toast.error("Clear failed");
    }
  }

  async function endSession() {
    try {
      await stopCall(true);
      await postRoomAction({ action: "end" });
      toast.success("Session marked ended");
    } catch {
      toast.error("Failed to end session");
    }
  }

  if (loading && !session) {
    return (
      <div className="py-12 text-sm text-muted-foreground flex items-center gap-2">
        <Loader2 className="h-4 w-4 animate-spin text-primary" /> Loading live room...
      </div>
    );
  }

  if (!session) {
    return (
      <div className="studio-shell p-10 text-center space-y-3">
        <p className="text-sm font-semibold">Study room unavailable</p>
        <Button variant="outline" asChild>
          <Link href="/connect">Back to Connect P2P</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Studio Room Top Header */}
      <div className="studio-shell">
        <div className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" asChild>
              <Link href="/connect" aria-label="Back to Connect P2P">
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </Button>
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-base sm:text-lg font-bold text-foreground truncate">
                  {session.partnerName} — {session.title}
                </h1>
                <Badge
                  variant={session.status === "ACTIVE" ? "success" : "outline"}
                  className="text-[10px]"
                >
                  {session.status}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Synced Whiteboard • Real-Time Chat • Markdown/LaTeX Notes • Optional Meet Call
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {callState === "idle" ? (
              <Button size="sm" variant="glow" onClick={startCall}>
                <Video className="h-3.5 w-3.5" /> Start Meet Call
              </Button>
            ) : (
              <>
                <Button size="icon" variant="outline" className="h-9 w-9" onClick={toggleMic}>
                  {micMuted ? (
                    <MicOff className="h-4 w-4 text-rose-400" />
                  ) : (
                    <Mic className="h-4 w-4 text-emerald-400" />
                  )}
                </Button>
                <Button size="icon" variant="outline" className="h-9 w-9" onClick={toggleCam}>
                  {camOff ? (
                    <VideoOff className="h-4 w-4 text-rose-400" />
                  ) : (
                    <Video className="h-4 w-4 text-emerald-400" />
                  )}
                </Button>
                <Button size="sm" variant="outline" className="h-9" onClick={toggleScreenShare}>
                  <MonitorUp className="h-3.5 w-3.5 text-primary" />
                  {sharingScreen ? "Stop Share" : "Share"}
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  className="h-9"
                  onClick={() => stopCall(true)}
                >
                  <PhoneOff className="h-3.5 w-3.5" /> Leave
                </Button>
              </>
            )}

            {session.status === "ACTIVE" && (
              <Button size="sm" variant="outline" className="h-9" onClick={endSession}>
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Finish
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Active WebRTC Video Strip */}
      {callState !== "idle" && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="relative rounded-2xl overflow-hidden border border-glass-border bg-black aspect-video max-h-60 w-full">
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="w-full h-full object-cover"
            />
            <span className="absolute bottom-2.5 left-2.5 rounded-lg bg-black/75 border border-white/10 px-2.5 py-1 text-[11px] font-medium text-white">
              You {sharingScreen ? "(Screen)" : ""}
            </span>
          </div>

          <div className="relative rounded-2xl overflow-hidden border border-glass-border bg-black aspect-video max-h-60 w-full flex items-center justify-center">
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className="w-full h-full object-cover"
            />
            {!hasRemoteVideo && (
              <span className="text-xs text-muted-foreground absolute">
                Waiting for {session.partnerName} to join call...
              </span>
            )}
            <span className="absolute bottom-2.5 left-2.5 rounded-lg bg-black/75 border border-white/10 px-2.5 py-1 text-[11px] font-medium text-white">
              {session.partnerName}
            </span>
          </div>
        </div>
      )}

      {/* Split Collaborative Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-8 space-y-3">
          <SegmentedControl
            value={centerTab}
            onChange={setCenterTab}
            options={[
              { value: "whiteboard", label: "Collaborative Whiteboard" },
              { value: "chat", label: `Live Chat (${messages.length})` },
            ]}
          />

          {centerTab === "whiteboard" ? (
            <div className="studio-shell p-4">
              <P2PWhiteboard
                strokes={strokes}
                onCommitStroke={commitStroke}
                onUndo={undoBoard}
                onClear={clearBoard}
                disabled={session.status === "ENDED"}
              />
            </div>
          ) : (
            <div className="studio-shell p-5 space-y-4">
              <div className="h-[440px] overflow-y-auto rounded-xl border border-glass-border bg-background/80 p-4 space-y-3">
                {messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center text-muted-foreground space-y-2">
                    <MessageSquare className="h-7 w-7 text-primary opacity-75" />
                    <p className="text-xs">
                      Say hi to {session.partnerName} and plan your topic walkthrough.
                    </p>
                  </div>
                ) : (
                  messages.map((m) => (
                    <div
                      key={m.id}
                      className={cn(
                        "rounded-xl px-3.5 py-2.5 text-xs max-w-[82%] border",
                        m.userId === session.meId
                          ? "ml-auto bg-primary/15 border-primary/35"
                          : "bg-white/[0.04] border-glass-border",
                      )}
                    >
                      <div className="flex items-center justify-between gap-3 mb-1">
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
                      <p className="whitespace-pre-wrap text-foreground leading-relaxed">
                        {m.content}
                      </p>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={sendChat} className="flex gap-2">
                <Input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder={`Message ${session.partnerName}...`}
                />
                <Button type="submit" variant="glow" disabled={sendingChat}>
                  <Send className="h-4 w-4" />
                </Button>
              </form>
            </div>
          )}
        </div>

        {/* Right Shared Markdown / LaTeX Notes Sidebar */}
        <div className="xl:col-span-4 studio-shell">
          <div className="px-5 py-3.5 border-b border-glass-border/60 bg-muted/20 flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-sm font-semibold">Shared Study Notes</h2>
            <div className="flex items-center gap-2">
              <SegmentedControl
                value={notesMode}
                onChange={setNotesMode}
                options={[
                  { value: "edit", label: "Edit" },
                  { value: "preview", label: "Preview" },
                ]}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-xs"
                onClick={() => {
                  setNotesMode("preview");
                  setTimeout(() => {
                    exportElementAsPdf({
                      title: `P2P Notes — ${session.title}`,
                      subtitle: `With ${session.partnerName}`,
                      contentElement: pdfNotesRef.current,
                    });
                  }, 80);
                }}
              >
                <FileDown className="h-3.5 w-3.5 text-primary" /> PDF
              </Button>
            </div>
          </div>

          <div className="p-5 space-y-3.5">
            {notesMode === "preview" ? (
              <div
                ref={pdfNotesRef}
                className="min-h-[340px] max-h-[420px] overflow-y-auto rounded-xl border border-glass-border bg-background/80 p-4 text-xs"
              >
                <MarkdownRenderer content={notesText || "*No shared notes yet.*"} />
              </div>
            ) : (
              <Textarea
                rows={16}
                value={notesText}
                onChange={(e) => {
                  notesDirtyRef.current = true;
                  setNotesText(e.target.value);
                }}
                placeholder="Write formulas ($E = E^0 - ...$), derivations, code blocks, and takeaways..."
                className="font-mono text-xs bg-input/70"
              />
            )}

            <Button
              type="button"
              size="sm"
              variant="glow"
              className="w-full"
              disabled={notesSaving}
              onClick={saveNotes}
            >
              <Save className="h-3.5 w-3.5" />
              {notesSaving ? "Syncing..." : "Sync Notes to Partner"}
            </Button>

            {centerTab === "whiteboard" && (
              <div className="pt-3 border-t border-glass-border/60 space-y-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Quick Chat ({messages.length})
                </p>
                <div className="max-h-28 overflow-y-auto space-y-1.5 text-xs">
                  {messages.slice(-4).map((m) => (
                    <p key={m.id} className="text-muted-foreground truncate">
                      <span className="font-semibold text-accent">
                        {m.senderName}:
                      </span>{" "}
                      {m.content}
                    </p>
                  ))}
                </div>
                <form onSubmit={sendChat} className="flex gap-2">
                  <Input
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Quick reply..."
                    className="h-8 text-xs"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    className="h-8"
                    disabled={sendingChat}
                  >
                    <Send className="h-3.5 w-3.5" />
                  </Button>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
