"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  Bot,
  BookOpenCheck,
  Calendar,
  FileCheck2,
  FileText,
  GraduationCap,
  Handshake,
  Layers,
  LayoutDashboard,
  Network,
  Palette,
  ScanSearch,
  Search,
  Settings,
  SlidersHorizontal,
  Target,
  Timer,
  Trophy,
  User,
  Users,
  Wrench,
  X,
} from "lucide-react";
import {
  THEME_OPTIONS,
  useThemeCustomizer,
} from "@/components/theme-customizer";
import { useAiStatus } from "@/hooks/use-ai-status";
import { cn } from "@/lib/utils";

const NAV_COMMANDS = [
  { label: "Dashboard", href: "/dashboard", group: "Navigate", icon: LayoutDashboard },
  { label: "Academic Calendar", href: "/calendar", group: "Navigate", icon: Calendar },
  { label: "Deadlines & Extractor", href: "/deadlines", group: "Navigate", icon: Target },
  { label: "Notes Vault", href: "/notes", group: "Navigate", icon: FileText },
  { label: "Syllabus & Progress", href: "/progress", group: "Navigate", icon: BookOpenCheck },
  { label: "Practice Studio Hub", href: "/practice", group: "Practice", icon: GraduationCap, aiOnly: true },
  { label: "Practice: Flashcards", href: "/practice/flashcards", group: "Practice", icon: Layers, aiOnly: true },
  { label: "Practice: Question Patterns", href: "/practice/patterns", group: "Practice", icon: ScanSearch, aiOnly: true },
  { label: "Practice: Mock Exams", href: "/practice/mock-exams", group: "Practice", icon: FileCheck2, aiOnly: true },
  { label: "Practice: Concept Mindmaps", href: "/practice/mindmap", group: "Practice", icon: Network, aiOnly: true },
  { label: "AI Tutor", href: "/chat", group: "Navigate", icon: Bot, aiOnly: true },
  { label: "Focus Pomodoro", href: "/pomodoro", group: "Navigate", icon: Timer },
  { label: "Utilities & GPA", href: "/utils", group: "Navigate", icon: Wrench },
  { label: "Semesters & Packs", href: "/semesters", group: "Navigate", icon: Layers },
  { label: "Team Finder (LFG)", href: "/lfg", group: "Community", icon: Users },
  { label: "Connect P2P", href: "/connect", group: "Community", icon: Handshake },
  { label: "Leaderboard", href: "/leaderboard", group: "Community", icon: Trophy },
  { label: "Profile", href: "/profile", group: "Account", icon: User },
  { label: "Settings", href: "/settings", group: "Account", icon: Settings },
];

export function CommandPalette() {
  const router = useRouter();
  const { aiEnabled } = useAiStatus();
  const { prefs, setPrefs, setDrawerOpen } = useThemeCustomizer();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    const onCustomOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("studysync:open-command", onCustomOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("studysync:open-command", onCustomOpen);
    };
  }, []);

  const filteredNav = useMemo(() => {
    const q = query.trim().toLowerCase();
    return NAV_COMMANDS.filter((item) => {
      if (item.aiOnly && !aiEnabled) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        item.href.toLowerCase().includes(q)
      );
    });
  }, [query, aiEnabled]);

  const filteredThemes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return THEME_OPTIONS;
    return THEME_OPTIONS.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.tagline.toLowerCase().includes(q) ||
        "theme".includes(q),
    );
  }, [query]);

  function runNavigate(href: string) {
    setOpen(false);
    setQuery("");
    router.push(href);
  }

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -12 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="fixed left-1/2 top-[12vh] z-50 w-[min(560px,calc(100vw-24px))] -translate-x-1/2 rounded-2xl border border-glass-border bg-card/95 backdrop-blur-2xl shadow-[0_28px_70px_-16px_rgba(0,0,0,0.75)] overflow-hidden"
          >
            <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
              <Search className="h-4 w-4 text-primary shrink-0" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to a page, tool, or switch theme..."
                className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-md p-1 text-muted-foreground hover:text-foreground cursor-pointer"
                aria-label="Close command palette"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[58vh] overflow-y-auto p-2.5 space-y-3">
              {filteredNav.length > 0 && (
                <div className="space-y-1">
                  <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Workspace Pages
                  </p>
                  {filteredNav.map((item) => (
                    <button
                      key={item.href}
                      type="button"
                      onClick={() => runNavigate(item.href)}
                      className="w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm text-foreground hover:bg-glass-hover transition-colors cursor-pointer text-left"
                    >
                      <span className="flex items-center gap-2.5">
                        <item.icon className="h-4 w-4 text-primary" />
                        <span>{item.label}</span>
                      </span>
                      <span className="text-[11px] font-mono text-muted-foreground">
                        {item.href}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {filteredThemes.length > 0 && (
                <div className="space-y-1">
                  <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Themes &amp; Studio
                  </p>
                  {filteredThemes.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setPrefs({ theme: t.id });
                        setOpen(false);
                      }}
                      className={cn(
                        "w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm hover:bg-glass-hover transition-colors cursor-pointer text-left",
                        prefs.theme === t.id ? "bg-primary/10 text-primary" : "text-foreground",
                      )}
                    >
                      <span className="flex items-center gap-2.5">
                        <Palette className="h-4 w-4 text-primary" />
                        <span>Theme: {t.name}</span>
                      </span>
                      <span className="flex -space-x-1">
                        {t.swatches.map((hex, i) => (
                          <span
                            key={i}
                            className="h-3.5 w-3.5 rounded-full border border-white/25"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      setDrawerOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-foreground hover:bg-glass-hover transition-colors cursor-pointer text-left"
                  >
                    <SlidersHorizontal className="h-4 w-4 text-primary" />
                    <span>Open Appearance Studio Drawer</span>
                  </button>
                </div>
              )}

              {filteredNav.length === 0 && filteredThemes.length === 0 && (
                <p className="py-8 text-center text-xs text-muted-foreground">
                  No matching commands for &ldquo;{query}&rdquo;
                </p>
              )}
            </div>

            <div className="border-t border-border px-4 py-2 flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Quick navigation &amp; live theme switcher</span>
              <span className="font-mono">ESC to close</span>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
