"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { motion, AnimatePresence, MotionConfig } from "framer-motion";
import {
  Palette,
  Sparkles,
  Layers,
  Grid3X3,
  RotateCcw,
  X,
  Check,
  SlidersHorizontal,
  Box,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type ThemePreset = "obsidian" | "solaris" | "cybermint" | "paper";
export type AccentPreset = "auto" | "cyan" | "violet" | "emerald" | "amber" | "rose";
export type MotionLevel = "full" | "balanced" | "reduced";
export type SurfaceMode = "luminous" | "matte";
export type DensityMode = "comfortable" | "compact";

export interface StudioPreferences {
  theme: ThemePreset;
  accent: AccentPreset;
  motion: MotionLevel;
  surface: SurfaceMode;
  density: DensityMode;
  grid: boolean;
  aurora: boolean;
  threeD: boolean;
}

export const DEFAULT_PREFERENCES: StudioPreferences = {
  theme: "obsidian",
  accent: "auto",
  motion: "full",
  surface: "luminous",
  density: "comfortable",
  grid: true,
  aurora: true,
  threeD: true,
};

const STORAGE_KEY = "studysync.studio.prefs.v1";

export const THEME_OPTIONS: Array<{
  id: ThemePreset;
  name: string;
  tagline: string;
  swatches: [string, string, string];
}> = [
  {
    id: "obsidian",
    name: "Obsidian Singularity",
    tagline: "Spatial dark · Electric cyan & indigo",
    swatches: ["#05050A", "#22D3EE", "#818CF8"],
  },
  {
    id: "solaris",
    name: "Solaris Forge",
    tagline: "Carbon dark · Molten amber & coral",
    swatches: ["#080706", "#F59E0B", "#FB7185"],
  },
  {
    id: "cybermint",
    name: "Phosphor Mint",
    tagline: "Deep slate · Cyber mint & ice",
    swatches: ["#040908", "#34D399", "#38BDF8"],
  },
  {
    id: "paper",
    name: "Alabaster Studio",
    tagline: "Editorial light · Cobalt & ink",
    swatches: ["#F5F7FB", "#2563EB", "#0B1220"],
  },
];

export const ACCENT_OPTIONS: Array<{
  id: AccentPreset;
  label: string;
  color: string;
}> = [
  { id: "auto", label: "Auto", color: "linear-gradient(135deg, #22d3ee, #818cf8)" },
  { id: "cyan", label: "Cyan", color: "#22d3ee" },
  { id: "violet", label: "Violet", color: "#8b5cf6" },
  { id: "emerald", label: "Mint", color: "#10b981" },
  { id: "amber", label: "Amber", color: "#f59e0b" },
  { id: "rose", label: "Rose", color: "#f43f5e" },
];

interface ThemeCustomizerContextValue {
  prefs: StudioPreferences;
  setPrefs: (patch: Partial<StudioPreferences>) => void;
  resetPrefs: () => void;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
}

const ThemeCustomizerContext = createContext<ThemeCustomizerContextValue>({
  prefs: DEFAULT_PREFERENCES,
  setPrefs: () => {},
  resetPrefs: () => {},
  drawerOpen: false,
  setDrawerOpen: () => {},
});

export function useThemeCustomizer() {
  return useContext(ThemeCustomizerContext);
}

function applyPreferencesToDom(prefs: StudioPreferences) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.setAttribute("data-theme", prefs.theme);
  if (prefs.accent === "auto") {
    root.removeAttribute("data-accent");
  } else {
    root.setAttribute("data-accent", prefs.accent);
  }
  root.setAttribute("data-motion", prefs.motion);
  root.setAttribute("data-surface", prefs.surface);
  root.setAttribute("data-density", prefs.density);
  root.setAttribute("data-grid", prefs.grid ? "on" : "off");
  root.setAttribute("data-aurora", prefs.aurora ? "on" : "off");
}

export function ThemeCustomizerProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [prefs, setPrefsState] = useState<StudioPreferences>(DEFAULT_PREFERENCES);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<StudioPreferences>;
          const merged = { ...DEFAULT_PREFERENCES, ...parsed };
          setPrefsState(merged);
          applyPreferencesToDom(merged);
        } else {
          applyPreferencesToDom(DEFAULT_PREFERENCES);
        }
      } catch {
        applyPreferencesToDom(DEFAULT_PREFERENCES);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const setPrefs = useCallback((patch: Partial<StudioPreferences>) => {
    setPrefsState((prev) => {
      const next = { ...prev, ...patch };
      applyPreferencesToDom(next);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const resetPrefs = useCallback(() => {
    setPrefsState(DEFAULT_PREFERENCES);
    applyPreferencesToDom(DEFAULT_PREFERENCES);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_PREFERENCES));
    } catch {}
  }, []);

  return (
    <ThemeCustomizerContext.Provider
      value={{ prefs, setPrefs, resetPrefs, drawerOpen, setDrawerOpen }}
    >
      <MotionConfig
        reducedMotion={prefs.motion === "reduced" ? "always" : "user"}
      >
        {children}
        <StudioCustomizerDrawer />
      </MotionConfig>
    </ThemeCustomizerContext.Provider>
  );
}

export function StudioCustomizerTrigger({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  const { setDrawerOpen } = useThemeCustomizer();
  return (
    <button
      type="button"
      onClick={() => setDrawerOpen(true)}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-xl border border-glass-border bg-card/80 text-xs font-medium text-foreground hover:border-primary/50 hover:bg-glass-hover transition-all cursor-pointer",
        compact ? "h-9 w-9 p-0" : "h-9 px-3",
        className,
      )}
      title="Customize Theme, 3D & Motion"
      aria-label="Open Studio Customizer"
    >
      <SlidersHorizontal className="h-3.5 w-3.5 text-primary" />
      {!compact && <span>Studio</span>}
    </button>
  );
}

export function StudioCustomizerPanel({ className }: { className?: string }) {
  const { prefs, setPrefs, resetPrefs } = useThemeCustomizer();

  return (
    <div className={cn("space-y-5", className)}>
      {/* Themes */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <Palette className="h-3.5 w-3.5 text-primary" />
            Color System
          </span>
          <button
            type="button"
            onClick={resetPrefs}
            className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {THEME_OPTIONS.map((t) => {
            const active = prefs.theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setPrefs({ theme: t.id })}
                className={cn(
                  "flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-all cursor-pointer",
                  active
                    ? "border-primary bg-primary/10 ring-1 ring-primary/35"
                    : "border-glass-border bg-card/60 hover:border-primary/40",
                )}
              >
                <div className="flex -space-x-1 shrink-0">
                  {t.swatches.map((hex, idx) => (
                    <span
                      key={idx}
                      className="h-4 w-4 rounded-full border border-white/20"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-foreground truncate">
                    {t.name}
                  </p>
                  <p className="text-[10px] text-muted-foreground truncate">
                    {t.tagline}
                  </p>
                </div>
                {active && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Accent Override */}
      <div className="space-y-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Accent Beam
        </span>
        <div className="flex flex-wrap gap-2">
          {ACCENT_OPTIONS.map((acc) => {
            const active = prefs.accent === acc.id;
            return (
              <button
                key={acc.id}
                type="button"
                onClick={() => setPrefs({ accent: acc.id })}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-all cursor-pointer",
                  active
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-glass-border bg-card/60 text-muted-foreground hover:text-foreground",
                )}
              >
                <span
                  className="h-3 w-3 rounded-full border border-white/25"
                  style={{ background: acc.color }}
                />
                {acc.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 3D & Motion */}
      <div className="space-y-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-primary" />
          Motion &amp; 3D Engine
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: "full", label: "Full 3D" },
              { id: "balanced", label: "Balanced" },
              { id: "reduced", label: "Minimal" },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() =>
                setPrefs({
                  motion: m.id,
                  threeD: m.id !== "reduced",
                })
              }
              className={cn(
                "rounded-lg border py-1.5 text-xs font-medium transition-all cursor-pointer",
                prefs.motion === m.id
                  ? "border-primary bg-primary/15 text-foreground"
                  : "border-glass-border bg-card/60 text-muted-foreground hover:text-foreground",
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Surface & Density */}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
            <Layers className="h-3 w-3 text-primary" />
            Surface
          </span>
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-glass-border bg-input/60 p-1">
            {(["luminous", "matte"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setPrefs({ surface: s })}
                className={cn(
                  "rounded-lg py-1 text-[11px] font-medium capitalize transition-all cursor-pointer",
                  prefs.surface === s
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Density
          </span>
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-glass-border bg-input/60 p-1">
            {(["comfortable", "compact"] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setPrefs({ density: d })}
                className={cn(
                  "rounded-lg py-1 text-[11px] font-medium capitalize transition-all cursor-pointer",
                  prefs.density === d
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {d === "comfortable" ? "Comfy" : "Compact"}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Environment Toggles */}
      <div className="grid grid-cols-3 gap-2 pt-1">
        <button
          type="button"
          onClick={() => setPrefs({ threeD: !prefs.threeD })}
          className={cn(
            "flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-medium transition-all cursor-pointer",
            prefs.threeD
              ? "border-primary/50 bg-primary/15 text-foreground"
              : "border-glass-border bg-card/50 text-muted-foreground",
          )}
        >
          <Box className="h-3.5 w-3.5 text-primary" />
          3D Scenes
        </button>
        <button
          type="button"
          onClick={() => setPrefs({ grid: !prefs.grid })}
          className={cn(
            "flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-medium transition-all cursor-pointer",
            prefs.grid
              ? "border-primary/50 bg-primary/15 text-foreground"
              : "border-glass-border bg-card/50 text-muted-foreground",
          )}
        >
          <Grid3X3 className="h-3.5 w-3.5 text-primary" />
          Grid
        </button>
        <button
          type="button"
          onClick={() => setPrefs({ aurora: !prefs.aurora })}
          className={cn(
            "flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-medium transition-all cursor-pointer",
            prefs.aurora
              ? "border-primary/50 bg-primary/15 text-foreground"
              : "border-glass-border bg-card/50 text-muted-foreground",
          )}
        >
          <Sparkles className="h-3.5 w-3.5 text-primary" />
          Aurora
        </button>
      </div>
    </div>
  );
}

function StudioCustomizerDrawer() {
  const { drawerOpen, setDrawerOpen } = useThemeCustomizer();

  return (
    <AnimatePresence>
      {drawerOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm"
          />
          <motion.aside
            initial={{ x: 380, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 380, opacity: 0 }}
            transition={{ type: "spring", damping: 28, stiffness: 280 }}
            className="fixed right-3 top-3 bottom-3 z-50 w-[min(370px,calc(100vw-24px))] rounded-2xl border border-glass-border bg-card/95 backdrop-blur-2xl p-5 shadow-2xl flex flex-col overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-4 border-b border-border">
              <div>
                <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4 text-primary" />
                  Appearance Studio
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Customize theme, 3D depth, motion &amp; layout live.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="h-8 w-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-glass-hover transition-colors cursor-pointer"
                aria-label="Close Appearance Studio"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="pt-4 flex-1">
              <StudioCustomizerPanel />
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
