"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutGrid,
  Layers,
  ScanSearch,
  FileCheck2,
  Network,
} from "lucide-react";
import { useAiStatus } from "@/hooks/use-ai-status";
import { cn } from "@/lib/utils";

export interface PracticeNavItem {
  label: string;
  href: string;
  icon: typeof LayoutGrid;
  exact?: boolean;
}

export const PRACTICE_NAV_ITEMS: readonly PracticeNavItem[] = [
  {
    label: "Studio Hub",
    href: "/practice",
    icon: LayoutGrid,
    exact: true,
  },
  {
    label: "Flashcards",
    href: "/practice/flashcards",
    icon: Layers,
  },
  {
    label: "Question Patterns",
    href: "/practice/patterns",
    icon: ScanSearch,
  },
  {
    label: "Mock Exams",
    href: "/practice/mock-exams",
    icon: FileCheck2,
  },
  {
    label: "Mindmaps",
    href: "/practice/mindmap",
    icon: Network,
  },
];

export function PracticeNav({ className }: { className?: string }) {
  const pathname = usePathname();
  const { aiEnabled, loaded } = useAiStatus();

  if (loaded && !aiEnabled) {
    return null;
  }

  return (
    <nav
      aria-label="Practice studio modes"
      className={cn(
        "inline-flex w-full sm:w-auto max-w-full items-center gap-1 overflow-x-auto rounded-2xl border border-glass-border bg-card/65 backdrop-blur-md p-1.5 shadow-[inset_0_1px_0_var(--ss-specular)]",
        className,
      )}
    >
      {PRACTICE_NAV_ITEMS.map((item) => {
        const active = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-all duration-150 whitespace-nowrap shrink-0 border",
              active
                ? "bg-primary/20 text-foreground border-primary/45 shadow-[0_0_14px_-4px_var(--ss-glow)]"
                : "text-muted-foreground hover:text-foreground hover:bg-white/[0.04] border-transparent",
            )}
          >
            <Icon
              className={cn(
                "h-3.5 w-3.5 shrink-0",
                active ? "text-primary" : "text-muted-foreground",
              )}
            />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
