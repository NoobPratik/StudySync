"use client";

import { useEffect, useRef, useState } from "react";
import { Pencil, Eraser, Minus, Square, Undo2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface WhiteboardStroke {
  id: string;
  tool: "pen" | "eraser" | "line" | "rect";
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
}

interface P2PWhiteboardProps {
  strokes: WhiteboardStroke[];
  onCommitStroke: (stroke: WhiteboardStroke) => void;
  onUndo: () => void;
  onClear: () => void;
  disabled?: boolean;
}

const COLORS = ["#a78bfa", "#34d399", "#fbbf24", "#38bdf8", "#f87171", "#f8fafc"];

export function P2PWhiteboard({
  strokes,
  onCommitStroke,
  onUndo,
  onClear,
  disabled = false,
}: P2PWhiteboardProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tool, setTool] = useState<"pen" | "eraser" | "line" | "rect">("pen");
  const [color, setColor] = useState("#a78bfa");
  const [width, setWidth] = useState(3);
  const [draftStroke, setDraftStroke] = useState<WhiteboardStroke | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = "#080816";
    ctx.fillRect(0, 0, w, h);

    // Subtle engineering grid
    ctx.strokeStyle = "rgba(124, 58, 237, 0.08)";
    ctx.lineWidth = 1;
    for (let x = 40; x < w; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 40; y < h; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const renderStroke = (s: WhiteboardStroke) => {
      if (!s.points || s.points.length === 0) return;
      ctx.save();
      ctx.strokeStyle = s.tool === "eraser" ? "#080816" : s.color;
      ctx.lineWidth = s.tool === "eraser" ? s.width * 4 : s.width;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      const p0 = s.points[0];
      if (s.tool === "line" && s.points.length >= 2) {
        const last = s.points[s.points.length - 1];
        ctx.beginPath();
        ctx.moveTo(p0.x * w, p0.y * h);
        ctx.lineTo(last.x * w, last.y * h);
        ctx.stroke();
      } else if (s.tool === "rect" && s.points.length >= 2) {
        const last = s.points[s.points.length - 1];
        ctx.strokeRect(
          p0.x * w,
          p0.y * h,
          (last.x - p0.x) * w,
          (last.y - p0.y) * h,
        );
      } else {
        ctx.beginPath();
        ctx.moveTo(p0.x * w, p0.y * h);
        for (let i = 1; i < s.points.length; i++) {
          ctx.lineTo(s.points[i].x * w, s.points[i].y * h);
        }
        ctx.stroke();
      }
      ctx.restore();
    };

    for (const s of strokes) renderStroke(s);
    if (draftStroke) renderStroke(draftStroke);
  }, [strokes, draftStroke]);

  function getNormalizedPoint(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getNormalizedPoint(e);
    setDraftStroke({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      tool,
      color,
      width,
      points: [pt, pt],
    });
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current || !draftStroke) return;
    const pt = getNormalizedPoint(e);
    setDraftStroke((prev) => {
      if (!prev) return null;
      if (prev.tool === "line" || prev.tool === "rect") {
        return { ...prev, points: [prev.points[0], pt] };
      }
      return { ...prev, points: [...prev.points, pt] };
    });
  }

  function handlePointerUp() {
    if (!drawingRef.current || !draftStroke) return;
    drawingRef.current = false;
    onCommitStroke(draftStroke);
    setDraftStroke(null);
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2.5 rounded-xl border border-glass-border bg-[#0c0c1e]/90 p-2.5">
        <div className="flex items-center gap-1 flex-wrap">
          {(
            [
              { id: "pen", icon: Pencil, label: "Freehand Pen" },
              { id: "line", icon: Minus, label: "Line Tool" },
              { id: "rect", icon: Square, label: "Rectangle" },
              { id: "eraser", icon: Eraser, label: "Eraser" },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTool(item.id)}
                title={item.label}
                aria-label={item.label}
                className={cn(
                  "h-8 w-8 rounded-lg border flex items-center justify-center transition-colors cursor-pointer",
                  active
                    ? "bg-primary/25 border-primary/50 text-accent"
                    : "border-transparent text-muted-foreground hover:text-foreground hover:bg-white/[0.05]",
                )}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            );
          })}

          <span className="h-5 w-px bg-glass-border mx-1.5" />

          <div className="flex items-center gap-1.5">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setColor(c);
                  if (tool === "eraser") setTool("pen");
                }}
                className={cn(
                  "h-5 w-5 rounded-full border cursor-pointer transition-all",
                  color === c && tool !== "eraser"
                    ? "ring-2 ring-white/80 ring-offset-2 ring-offset-[#0c0c1e]"
                    : "border-white/25 opacity-80 hover:opacity-100",
                )}
                style={{ backgroundColor: c }}
                aria-label={`Select color ${c}`}
              />
            ))}
          </div>

          <span className="h-5 w-px bg-glass-border mx-1.5" />

          {[2, 4, 7].map((wVal) => (
            <button
              key={wVal}
              type="button"
              onClick={() => setWidth(wVal)}
              className={cn(
                "px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors",
                width === wVal
                  ? "bg-primary/20 border-primary/45 text-accent"
                  : "border-glass-border bg-white/[0.02] text-muted-foreground hover:text-foreground",
              )}
            >
              {wVal}px
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 text-xs"
            onClick={onUndo}
            disabled={disabled || strokes.length === 0}
          >
            <Undo2 className="h-3.5 w-3.5" /> Undo
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 text-xs text-rose-400 hover:text-rose-300"
            onClick={onClear}
            disabled={disabled || strokes.length === 0}
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear
          </Button>
        </div>
      </div>

      <div className="rounded-xl overflow-hidden border border-glass-border bg-[#080816] aspect-[16/9] w-full relative shadow-inner">
        <canvas
          ref={canvasRef}
          width={1000}
          height={560}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-full h-full touch-none cursor-crosshair block"
        />
      </div>
    </div>
  );
}
