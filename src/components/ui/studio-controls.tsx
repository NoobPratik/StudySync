"use client";

import { useState } from "react";
import { Plus, X, Clock, Check } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

/* ─── Studio Checkbox ────────────────────────────────────────────────────── */

export function StudioCheckbox({
  checked,
  onCheckedChange,
  disabled = false,
  id,
  ariaLabel,
  className,
}: {
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onCheckedChange(!checked);
      }}
      className={cn(
        "inline-flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-md border transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:opacity-50 disabled:cursor-not-allowed",
        checked
          ? "bg-primary border-primary text-white shadow-[0_0_10px_rgba(124,58,237,0.45)]"
          : "bg-[#14142c] border-glass-border hover:border-primary/50 text-transparent",
        className,
      )}
    >
      <Check className="h-3 w-3 stroke-[3]" />
    </button>
  );
}

/* ─── Studio Toggle Switch ───────────────────────────────────────────────── */

export function StudioSwitch({
  checked,
  onCheckedChange,
  disabled = false,
  id,
  ariaLabel,
}: {
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => !disabled && onCheckedChange(!checked)}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:opacity-50 disabled:cursor-not-allowed",
        checked
          ? "bg-primary border-primary/80 shadow-[0_0_16px_rgba(124,58,237,0.45)]"
          : "bg-[#1a1a35] border-glass-border hover:border-primary/40",
      )}
    >
      <span
        className={cn(
          "pointer-events-none block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200",
          checked ? "translate-x-6" : "translate-x-1",
        )}
      />
    </button>
  );
}

/* ─── Interactive Pill Tag / Chip Input ──────────────────────────────────── */

const TONE_CHIP_STYLES = {
  primary: "border-primary/35 bg-primary/15 text-accent",
  emerald: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
  amber: "border-amber-500/35 bg-amber-500/15 text-amber-300",
  default: "border-glass-border bg-white/[0.06] text-foreground",
} as const;

export function TagChipInput({
  values,
  onChange,
  placeholder = "Type and press Enter...",
  suggestions = [],
  tone = "primary",
  emptyHint,
}: {
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  suggestions?: string[];
  tone?: keyof typeof TONE_CHIP_STYLES;
  emptyHint?: string;
}) {
  const [draft, setDraft] = useState("");

  function commitTag(raw: string) {
    const parts = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    const merged = [...values];
    for (const p of parts) {
      if (!merged.some((m) => m.toLowerCase() === p.toLowerCase())) {
        merged.push(p);
      }
    }
    onChange(merged);
    setDraft("");
  }

  function removeTag(val: string) {
    onChange(values.filter((v) => v !== val));
  }

  const remainingSuggestions = suggestions.filter(
    (s) => !values.some((v) => v.toLowerCase() === s.toLowerCase()),
  );

  return (
    <div className="space-y-2.5">
      <div className="rounded-xl border border-glass-border bg-input/65 px-3 py-2.5 focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/30 transition-all">
        <div className="flex flex-wrap gap-1.5 items-center">
          {values.map((tag) => (
            <span
              key={tag}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium",
                TONE_CHIP_STYLES[tone],
              )}
            >
              <span>{tag}</span>
              <button
                type="button"
                onClick={() => removeTag(tag)}
                className="opacity-70 hover:opacity-100 transition-opacity cursor-pointer"
                aria-label={`Remove ${tag}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
          <div className="flex items-center flex-1 min-w-[140px] gap-1.5">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === ",") {
                  e.preventDefault();
                  commitTag(draft);
                } else if (
                  e.key === "Backspace" &&
                  !draft &&
                  values.length > 0
                ) {
                  onChange(values.slice(0, -1));
                }
              }}
              placeholder={
                values.length === 0 ? emptyHint || placeholder : placeholder
              }
              className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground/75 focus:outline-none py-1"
            />
            {draft.trim() && (
              <button
                type="button"
                onClick={() => commitTag(draft)}
                className="inline-flex items-center gap-1 rounded-md bg-primary/20 border border-primary/40 px-2 py-0.5 text-[11px] font-medium text-accent hover:bg-primary/30 cursor-pointer shrink-0"
              >
                <Plus className="h-3 w-3" /> Add
              </button>
            )}
          </div>
        </div>
      </div>

      {remainingSuggestions.length > 0 && (
        <div className="flex flex-wrap gap-1.5 items-center">
          <span className="text-[11px] text-muted-foreground mr-0.5">
            Quick add:
          </span>
          {remainingSuggestions.slice(0, 6).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => commitTag(s)}
              className="inline-flex items-center gap-1 rounded-lg border border-glass-border/80 bg-white/[0.03] hover:bg-primary/15 hover:border-primary/40 px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              <Plus className="h-2.5 w-2.5 text-primary" />
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ─── Clean Time Slot Selector (replaces native --:-- input) ─────────────── */

const HALF_HOUR_OPTIONS = Array.from({ length: 34 }, (_, idx) => {
  const totalMins = 6 * 60 + idx * 30; // 06:00 to 22:30
  const hh = Math.floor(totalMins / 60);
  const mm = totalMins % 60;
  const value = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  const period = hh >= 12 ? "PM" : "AM";
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  const label = `${h12}:${String(mm).padStart(2, "0")} ${period}`;
  return { value, label };
});

export function TimeSelect({
  value,
  onValueChange,
  className,
}: {
  value: string;
  onValueChange: (val: string) => void;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger className={cn("h-9 text-xs gap-2", className)}>
        <div className="flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 text-primary shrink-0" />
          <SelectValue />
        </div>
      </SelectTrigger>
      <SelectContent className="max-h-60">
        {HALF_HOUR_OPTIONS.map((opt) => (
          <SelectItem key={opt.value} value={opt.value} className="text-xs">
            {opt.label} ({opt.value})
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/* ─── Flexible Studio HH:mm Time Input (arbitrary times like 08:30 / 23:59) ─ */

const QUICK_TIMES = [
  "08:00",
  "08:30",
  "09:30",
  "10:30",
  "11:30",
  "12:40",
  "14:00",
  "16:00",
  "18:00",
  "20:00",
  "22:00",
  "23:59",
];

export function TimePickerInput({
  id,
  value,
  onChange,
  placeholder = "HH:MM",
  className,
}: {
  id?: string;
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={cn("relative flex items-center", className)}>
      <Clock className="h-3.5 w-3.5 text-primary absolute left-3 pointer-events-none" />
      <input
        id={id}
        type="text"
        inputMode="numeric"
        maxLength={5}
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          const clean = e.target.value.replace(/[^\d:]/g, "").slice(0, 5);
          if (/^\d{3}$/.test(clean)) {
            onChange(`${clean.slice(0, 2)}:${clean.slice(2)}`);
          } else {
            onChange(clean);
          }
        }}
        onBlur={() => {
          const m = value.trim().match(/^(\d{1,2}):(\d{2})$/);
          if (m) {
            const hh = Math.min(23, Math.max(0, Number(m[1])));
            const mm = Math.min(59, Math.max(0, Number(m[2])));
            onChange(
              `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`,
            );
          }
        }}
        className="flex h-10 w-full rounded-lg border border-glass-border bg-input/70 pl-8 pr-8 py-2 text-sm tabular-nums text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary/60 transition-all"
      />
      <Select value="" onValueChange={(v) => v && onChange(v)}>
        <SelectTrigger
          className="absolute right-1 h-8 w-7 px-1 border-0 bg-transparent hover:bg-white/[0.06] focus:ring-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
          aria-label="Choose quick time"
        >
          <span className="sr-only">Presets</span>
        </SelectTrigger>
        <SelectContent className="max-h-56">
          {QUICK_TIMES.map((t) => (
            <SelectItem key={t} value={t} className="text-xs tabular-nums">
              {t}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/* ─── Segmented Pill Control ─────────────────────────────────────────────── */

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (val: T) => void;
  options: ReadonlyArray<{ value: T; label: string }>;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "inline-flex items-center rounded-xl border border-glass-border bg-[#0c0c1e]/90 p-1 gap-1",
        className,
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={cn(
              "px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-150 cursor-pointer whitespace-nowrap",
              active
                ? "bg-primary/20 text-accent border border-primary/40 shadow-[0_0_12px_rgba(124,58,237,0.2)]"
                : "text-muted-foreground hover:text-foreground border border-transparent",
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
