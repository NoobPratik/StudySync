"use client";

import { useEffect, useState } from "react";
import {
  Wrench,
  CheckSquare,
  StickyNote,
  Plus,
  Trash2,
  Circle,
  CheckCircle2,
  Pin,
  Edit2,
  Wand2,
  Loader2,
  Copy,
  Save,
  Sparkles,
  Calendar,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DateInputDDMMYYYY } from "@/components/ui/date-input";
import { SegmentedControl } from "@/components/ui/studio-controls";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PomodoroWidget } from "@/components/pomodoro-widget";
import { PageHeader } from "@/components/ui/page-header";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { useAiStatus } from "@/hooks/use-ai-status";
import { cn, formatDate } from "@/lib/utils";

interface TodoItem {
  id: string;
  title: string;
  category: "GENERAL" | "COLLEGE" | "ERRAND" | "PERSONAL";
  isCompleted: boolean;
  dueDate: string | null;
}

interface ScratchNote {
  id: string;
  title: string;
  content: string;
  rawContent: string | null;
  color: string;
  pinned: boolean;
  updatedAt: string;
}

const NOTE_COLORS = [
  "#7C3AED",
  "#6366F1",
  "#10B981",
  "#F59E0B",
  "#EC4899",
];

export default function UtilitiesPage() {
  const { aiEnabled } = useAiStatus();
  const [deskMode, setDeskMode] = useState<"DESK" | "POMODORO">("DESK");
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [scratchNotes, setScratchNotes] = useState<ScratchNote[]>([]);
  const [loading, setLoading] = useState(true);

  // To-Do form
  const [todoTitle, setTodoTitle] = useState("");
  const [todoCat, setTodoCat] = useState<TodoItem["category"]>("COLLEGE");
  const [todoDue, setTodoDue] = useState("");
  const [todoFilter, setTodoFilter] = useState<"ALL" | "PENDING" | "DONE">("ALL");

  // Scratchpad form & Keep-style viewer modal
  const [noteTitle, setNoteTitle] = useState("");
  const [noteContent, setNoteContent] = useState("");
  const [noteRawContent, setNoteRawContent] = useState<string | null>(null);
  const [noteColor, setNoteColor] = useState(NOTE_COLORS[0]);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [optimizing, setOptimizing] = useState(false);

  const [viewingNote, setViewingNote] = useState<ScratchNote | null>(null);
  const [viewMode, setViewMode] = useState<"OPTIMIZED" | "RAW">("OPTIMIZED");
  const [modalEditing, setModalEditing] = useState(false);
  const [modalTitle, setModalTitle] = useState("");
  const [modalContent, setModalContent] = useState("");
  const [modalRawContent, setModalRawContent] = useState<string | null>(null);
  const [modalColor, setModalColor] = useState(NOTE_COLORS[0]);

  useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/todos"), fetch("/api/scratchpad")])
      .then(async ([tRes, sRes]) => {
        if (!active) return;
        if (tRes.ok) {
          const tJson = await tRes.json();
          if (active) setTodos(tJson.todos || []);
        }
        if (sRes.ok) {
          const sJson = await sRes.json();
          if (active) setScratchNotes(sJson.scratchNotes || []);
        }
      })
      .catch(() => {
        if (active) toast.error("Failed to load utilities");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function addTodo(e: React.FormEvent) {
    e.preventDefault();
    if (!todoTitle.trim()) return;
    try {
      const res = await fetch("/api/todos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: todoTitle.trim(),
          category: todoCat,
          dueDate: todoDue || null,
        }),
      });
      if (!res.ok) throw new Error();
      const json = await res.json();
      setTodos((prev) => [json.todo, ...prev]);
      setTodoTitle("");
      setTodoDue("");
    } catch {
      toast.error("Failed to add task");
    }
  }

  async function toggleTodo(item: TodoItem) {
    setTodos((prev) =>
      prev.map((t) =>
        t.id === item.id ? { ...t, isCompleted: !t.isCompleted } : t,
      ),
    );
    try {
      const res = await fetch(`/api/todos/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isCompleted: !item.isCompleted }),
      });
      if (!res.ok) throw new Error();
    } catch {
      toast.error("Could not update task");
    }
  }

  async function deleteTodo(id: string) {
    setTodos((prev) => prev.filter((t) => t.id !== id));
    await fetch(`/api/todos/${id}`, { method: "DELETE" }).catch(() => {});
  }

  async function saveScratchNote(e: React.FormEvent) {
    e.preventDefault();
    if (!noteTitle.trim()) {
      toast.error("Enter a note title");
      return;
    }

    try {
      const res = await fetch(
        editingNoteId ? `/api/scratchpad/${editingNoteId}` : "/api/scratchpad",
        {
          method: editingNoteId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: noteTitle.trim(),
            content: noteContent,
            rawContent: noteRawContent,
            color: noteColor,
          }),
        },
      );
      if (!res.ok) throw new Error();
      const json = await res.json();
      const saved: ScratchNote = json.scratchNote;

      setScratchNotes((prev) => {
        const next = editingNoteId
          ? prev.map((n) => (n.id === saved.id ? saved : n))
          : [saved, ...prev];
        return next.sort((a, b) => Number(b.pinned) - Number(a.pinned));
      });
      setEditingNoteId(null);
      setNoteTitle("");
      setNoteContent("");
      setNoteRawContent(null);
      toast.success(editingNoteId ? "Note updated" : "Brainstorm note saved");
    } catch {
      toast.error("Failed to save note");
    }
  }

  async function togglePin(note: ScratchNote) {
    try {
      const res = await fetch(`/api/scratchpad/${note.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinned: !note.pinned }),
      });
      if (!res.ok) throw new Error();
      const json = await res.json();
      const saved: ScratchNote = json.scratchNote;
      setScratchNotes((prev) =>
        prev
          .map((n) => (n.id === saved.id ? saved : n))
          .sort((a, b) => Number(b.pinned) - Number(a.pinned)),
      );
      if (viewingNote?.id === saved.id) setViewingNote(saved);
    } catch {
      toast.error("Failed to pin note");
    }
  }

  async function deleteScratchNote(id: string) {
    setScratchNotes((prev) => prev.filter((n) => n.id !== id));
    if (editingNoteId === id) {
      setEditingNoteId(null);
      setNoteTitle("");
      setNoteContent("");
      setNoteRawContent(null);
    }
    if (viewingNote?.id === id) setViewingNote(null);
    await fetch(`/api/scratchpad/${id}`, { method: "DELETE" }).catch(() => {});
  }

  async function handleOptimizeNote(target: "canvas" | "modal" = "canvas") {
    const srcTitle = target === "modal" ? modalTitle : noteTitle;
    const srcContent = target === "modal" ? modalContent : noteContent;
    if (!srcContent.trim()) {
      toast.info("Write some rough thoughts first before optimizing.");
      return;
    }

    setOptimizing(true);
    try {
      const res = await fetch("/api/ai/scratchpad/optimize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: srcTitle, content: srcContent }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Optimization failed");

      if (target === "modal") {
        setModalRawContent((prev) => prev || srcContent);
        if (json.title) setModalTitle(json.title);
        if (json.content) setModalContent(json.content);
        setModalEditing(true);
      } else {
        setNoteRawContent((prev) => prev || srcContent);
        if (json.title) setNoteTitle(json.title);
        if (json.content) setNoteContent(json.content);
      }
      toast.success("Formatted & polished! Original raw draft preserved.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to optimize note",
      );
    } finally {
      setOptimizing(false);
    }
  }

  function openKeepNoteModal(note: ScratchNote) {
    setViewingNote(note);
    setViewMode("OPTIMIZED");
    setModalEditing(false);
    setModalTitle(note.title);
    setModalContent(note.content);
    setModalRawContent(note.rawContent || null);
    setModalColor(note.color);
  }

  async function saveModalEdit() {
    if (!viewingNote || !modalTitle.trim()) return;
    try {
      const res = await fetch(`/api/scratchpad/${viewingNote.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: modalTitle.trim(),
          content: modalContent,
          rawContent: modalRawContent,
          color: modalColor,
        }),
      });
      if (!res.ok) throw new Error();
      const json = await res.json();
      const saved: ScratchNote = json.scratchNote;
      setScratchNotes((prev) =>
        prev
          .map((n) => (n.id === saved.id ? saved : n))
          .sort((a, b) => Number(b.pinned) - Number(a.pinned)),
      );
      setViewingNote(saved);
      setModalEditing(false);
      toast.success("Note updated");
    } catch {
      toast.error("Failed to save note");
    }
  }

  const visibleTodos = todos.filter((t) => {
    if (todoFilter === "PENDING") return !t.isCompleted;
    if (todoFilter === "DONE") return t.isCompleted;
    return true;
  });

  const pendingTodoCount = todos.filter((t) => !t.isCompleted).length;

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Wrench}
        eyebrow="Productivity Desk"
        accentColor="indigo"
        title={
          <>
            Study <span className="gradient-text">Utilities</span>
          </>
        }
        description="Split To-Do checklist, AI-formatted Brainstorm scratchpad, and integrated Focus Pomodoro."
        primaryAction={
          <SegmentedControl
            value={deskMode}
            onChange={(v) => setDeskMode(v as "DESK" | "POMODORO")}
            options={[
              { value: "DESK", label: "Tasks & Brainstorm" },
              { value: "POMODORO", label: "Focus Timer" },
            ]}
          />
        }
        includeAiLogs={false}
      />

      {deskMode === "POMODORO" ? (
        <PomodoroWidget />
      ) : (
        <div className="space-y-5">
          {/* Symmetric Equal-Height Capture Row (zero empty left hole) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* LEFT PANE (6 cols): Structured To-Do Checklist */}
            <section className="lg:col-span-6 studio-shell overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-white/[0.06] bg-white/[0.02] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckSquare className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-semibold">To-Do Checklist</h2>
                <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-white/[0.06] text-muted-foreground">
                  {pendingTodoCount}
                </span>
              </div>
              <div className="flex items-center gap-1">
                {(["ALL", "PENDING", "DONE"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setTodoFilter(f)}
                    className={cn(
                      "px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer transition-colors",
                      todoFilter === f
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {f === "ALL" ? "All" : f === "PENDING" ? "Open" : "Done"}
                  </button>
                ))}
              </div>
            </div>

            <form
              onSubmit={addTodo}
              className="p-3.5 border-b border-border/70 bg-muted/30 space-y-2"
            >
              <div className="flex items-center gap-2">
                <Input
                  placeholder="Add task or campus errand..."
                  value={todoTitle}
                  onChange={(e) => setTodoTitle(e.target.value)}
                  className="h-8 text-xs bg-input/70 border-glass-border"
                />
                <Button type="submit" size="sm" variant="glow" className="h-8 px-3 shrink-0">
                  <Plus className="h-3.5 w-3.5" /> Add
                </Button>
              </div>
              <div className="flex items-center gap-2">
                <Select
                  value={todoCat}
                  onValueChange={(v) => setTodoCat(v as TodoItem["category"])}
                >
                  <SelectTrigger className="h-7 text-[11px] w-32 bg-input/70 border-glass-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="COLLEGE">College</SelectItem>
                    <SelectItem value="GENERAL">General</SelectItem>
                    <SelectItem value="ERRAND">Errand</SelectItem>
                    <SelectItem value="PERSONAL">Personal</SelectItem>
                  </SelectContent>
                </Select>
                <div className="flex-1">
                  <DateInputDDMMYYYY
                    value={todoDue}
                    onChange={setTodoDue}
                  />
                </div>
              </div>
            </form>

            {loading ? (
              <div className="p-4 space-y-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-10 rounded-lg shimmer" />
                ))}
              </div>
            ) : visibleTodos.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-8 px-4">
                No tasks matching this filter.
              </p>
            ) : (
              <div className="divide-y divide-white/[0.05] max-h-[480px] overflow-y-auto">
                {visibleTodos.map((item) => (
                  <div
                    key={item.id}
                    className={cn(
                      "px-4 py-2.5 flex items-center justify-between gap-2.5 hover:bg-white/[0.025] transition-colors",
                      item.isCompleted && "opacity-60",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => toggleTodo(item)}
                      className="flex items-center gap-2.5 text-left flex-1 min-w-0 cursor-pointer"
                    >
                      {item.isCompleted ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      ) : (
                        <Circle className="h-4 w-4 text-muted-foreground shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p
                          className={cn(
                            "text-xs font-medium truncate",
                            item.isCompleted && "line-through text-muted-foreground",
                          )}
                        >
                          {item.title}
                        </p>
                        <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                          <span className="uppercase">{item.category}</span>
                          {item.dueDate && (
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Calendar className="h-2.5 w-2.5" />
                              {formatDate(item.dueDate)}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteTodo(item.id)}
                      className="text-muted-foreground hover:text-rose-400 p-1 cursor-pointer shrink-0"
                      title="Delete task"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* RIGHT PANE (6 cols): Quick Brainstorm Pad */}
          <form
            onSubmit={saveScratchNote}
            className="lg:col-span-6 studio-shell p-4 sm:p-5 flex flex-col justify-between gap-3"
          >
            <div className="space-y-3 flex-1 flex flex-col">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold flex items-center gap-1.5">
                  <StickyNote className="h-4 w-4 text-primary" />
                  {editingNoteId ? "Editing Note" : "Quick Brainstorm Pad"}
                </span>
                <div className="flex items-center gap-1.5">
                  {NOTE_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setNoteColor(c)}
                      className={cn(
                        "h-4.5 w-4.5 rounded-full cursor-pointer transition-transform",
                        noteColor === c && "ring-2 ring-white scale-110",
                      )}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>

              <Input
                placeholder="Note title..."
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                className="h-9 text-sm font-medium bg-input/70 border-glass-border"
              />

              <Textarea
                rows={4}
                placeholder="Jot down lecture thoughts, quick formulas, or rough project outlines..."
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                className="text-xs leading-relaxed bg-input/70 border-glass-border flex-1 min-h-[110px]"
              />
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
              {aiEnabled ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs border-primary/40 text-accent"
                  disabled={optimizing || !noteContent.trim()}
                  onClick={() => handleOptimizeNote("canvas")}
                >
                  {optimizing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="h-3.5 w-3.5 text-primary" />
                  )}
                  {optimizing ? "Polishing..." : "AI Format Draft"}
                </Button>
              ) : (
                <span className="text-[11px] text-muted-foreground">
                  Supports Markdown
                </span>
              )}

              <div className="flex items-center gap-2">
                {editingNoteId && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 text-xs"
                    onClick={() => {
                      setEditingNoteId(null);
                      setNoteTitle("");
                      setNoteContent("");
                      setNoteRawContent(null);
                    }}
                  >
                    Cancel Edit
                  </Button>
                )}
                <Button type="submit" size="sm" variant="glow" className="h-8 text-xs">
                  <Save className="h-3.5 w-3.5" />
                  {editingNoteId ? "Update Note" : "Save Note"}
                </Button>
              </div>
            </div>
          </form>
        </div>

        {/* Full-Width Brainstorm Notes Wall */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Saved Brainstorm Notes ({scratchNotes.length})
            </h2>
          </div>

          {scratchNotes.length === 0 ? (
            <div className="studio-shell p-8 text-center text-xs text-muted-foreground">
              No brainstorm notes yet — capture rough ideas above and polish them with AI.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {scratchNotes.map((note) => (
                <div
                  key={note.id}
                  onClick={() => openKeepNoteModal(note)}
                  className="studio-shell p-4 space-y-2.5 hover:border-primary/45 transition-colors cursor-pointer border-t-2 flex flex-col justify-between"
                  style={{ borderTopColor: note.color }}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold text-foreground truncate">
                        {note.title}
                      </h3>
                      <div
                        className="flex items-center gap-0.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => togglePin(note)}
                          className={cn(
                            "p-1 rounded hover:bg-white/10 cursor-pointer",
                            note.pinned ? "text-primary" : "text-muted-foreground",
                          )}
                          title={note.pinned ? "Unpin" : "Pin"}
                        >
                          <Pin className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingNoteId(note.id);
                            setNoteTitle(note.title);
                            setNoteContent(note.content);
                            setNoteRawContent(note.rawContent || null);
                            setNoteColor(note.color);
                          }}
                          className="p-1 rounded hover:bg-white/10 text-muted-foreground hover:text-foreground cursor-pointer"
                          title="Load into composer"
                        >
                          <Edit2 className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteScratchNote(note.id)}
                          className="p-1 rounded hover:bg-white/10 text-muted-foreground hover:text-rose-400 cursor-pointer"
                          title="Delete"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    <div className="text-xs text-muted-foreground line-clamp-4">
                      <MarkdownRenderer content={note.content || "_Empty_"} />
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-muted-foreground pt-2 border-t border-white/[0.06]">
                    <span className="tabular-nums">{formatDate(note.updatedAt)}</span>
                    {note.rawContent && (
                      <span className="inline-flex items-center gap-1 text-accent">
                        <Sparkles className="h-2.5 w-2.5" /> AI Polished
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
      )}

      {/* Keep-style Full Note Viewer Modal */}
      <Dialog
        open={Boolean(viewingNote)}
        onOpenChange={(o) => !o && setViewingNote(null)}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          {viewingNote && (
            <>
              <DialogHeader>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    {modalEditing ? (
                      <Input
                        value={modalTitle}
                        onChange={(e) => setModalTitle(e.target.value)}
                        className="text-lg font-semibold"
                      />
                    ) : (
                      <DialogTitle className="text-xl break-words">
                        {viewingNote.title}
                      </DialogTitle>
                    )}
                    <DialogDescription className="flex items-center gap-2 text-xs mt-1">
                      <span>Updated {formatDate(viewingNote.updatedAt)}</span>
                      {viewingNote.rawContent && !modalEditing && (
                        <span className="inline-flex rounded-lg bg-muted p-0.5 ml-2">
                          <button
                            type="button"
                            onClick={() => setViewMode("OPTIMIZED")}
                            className={cn(
                              "px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors",
                              viewMode === "OPTIMIZED"
                                ? "bg-primary text-primary-foreground"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            AI Formatted
                          </button>
                          <button
                            type="button"
                            onClick={() => setViewMode("RAW")}
                            className={cn(
                              "px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors",
                              viewMode === "RAW"
                                ? "bg-primary text-primary-foreground"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            Original Raw
                          </button>
                        </span>
                      )}
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              {modalEditing ? (
                <div className="space-y-4 py-2">
                  <Textarea
                    rows={12}
                    value={modalContent}
                    onChange={(e) => setModalContent(e.target.value)}
                    className="min-h-[260px] text-sm leading-relaxed"
                  />
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-1.5">
                      {NOTE_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setModalColor(c)}
                          className={cn(
                            "h-6 w-6 rounded-full border-2 cursor-pointer",
                            modalColor === c
                              ? "border-white scale-110"
                              : "border-transparent",
                          )}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      {aiEnabled && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleOptimizeNote("modal")}
                          disabled={optimizing}
                        >
                          {optimizing ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Wand2 className="h-3.5 w-3.5 text-primary" />
                          )}
                          AI Optimize
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setModalEditing(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        variant="glow"
                        size="sm"
                        onClick={saveModalEdit}
                      >
                        <Save className="h-3.5 w-3.5" /> Save Changes
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-xl border border-glass-border bg-muted/35 p-4 sm:p-5 min-h-[160px]">
                    {viewMode === "RAW" && viewingNote.rawContent ? (
                      <pre className="whitespace-pre-wrap font-sans text-sm text-foreground/90 leading-relaxed">
                        {viewingNote.rawContent}
                      </pre>
                    ) : (
                      <MarkdownRenderer
                        content={viewingNote.content || "_Empty note_"}
                      />
                    )}
                  </div>

                  <div className="flex items-center justify-between flex-wrap gap-2 pt-2 border-t border-glass-border/60">
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setModalEditing(true)}
                      >
                        <Edit2 className="h-3.5 w-3.5" /> Edit
                      </Button>
                      {aiEnabled && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleOptimizeNote("modal")}
                          disabled={optimizing}
                        >
                          <Wand2 className="h-3.5 w-3.5 text-primary" />{" "}
                          {viewingNote.rawContent ? "Re-Optimize" : "AI Optimize"}
                        </Button>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={async () => {
                          const text =
                            viewMode === "RAW" && viewingNote.rawContent
                              ? viewingNote.rawContent
                              : viewingNote.content;
                          await navigator.clipboard.writeText(text);
                          toast.success("Copied note!");
                        }}
                      >
                        <Copy className="h-3.5 w-3.5" /> Copy
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => togglePin(viewingNote)}
                      >
                        <Pin
                          className={cn(
                            "h-3.5 w-3.5",
                            viewingNote.pinned && "text-primary",
                          )}
                        />
                        {viewingNote.pinned ? "Unpin" : "Pin"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-destructive"
                        onClick={() => deleteScratchNote(viewingNote.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
