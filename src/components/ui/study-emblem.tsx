"use client";

import { motion } from "framer-motion";
import { LucideIcon } from "lucide-react";

interface StudyHeroBannerProps {
  icon: LucideIcon;
  eyebrow?: string;
  accentColor?: "violet" | "emerald" | "indigo" | "amber";
}

export function StudyHeroEmblem({
  icon: Icon,
  eyebrow,
  accentColor = "violet",
}: StudyHeroBannerProps) {
  const palette = {
    violet: "border-primary/35 bg-primary/15 text-primary shadow-[0_0_20px_-6px_var(--ss-glow)]",
    emerald: "border-success/35 bg-success/15 text-success shadow-[0_0_20px_-6px_rgba(52,211,153,0.4)]",
    indigo: "border-secondary/35 bg-secondary/15 text-secondary shadow-[0_0_20px_-6px_var(--ss-glow-secondary)]",
    amber: "border-warning/35 bg-warning/15 text-warning shadow-[0_0_20px_-6px_rgba(245,158,11,0.4)]",
  }[accentColor];

  return (
    <div className="inline-flex items-center gap-2.5 mb-2">
      <motion.div
        initial={{ scale: 0.9, rotate: -6 }}
        animate={{ scale: 1, rotate: 0 }}
        transition={{ type: "spring", stiffness: 260, damping: 20 }}
        className={`h-9 w-9 rounded-xl border flex items-center justify-center ${palette}`}
      >
        <Icon className="h-4.5 w-4.5" />
      </motion.div>
      {eyebrow && (
        <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
          {eyebrow}
        </span>
      )}
    </div>
  );
}

export function OrbitalIllustration({ className = "h-24 w-24" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="orbGrad" x1="15" y1="15" x2="105" y2="105" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--ss-accent)" />
          <stop offset="50%" stopColor="var(--ss-primary)" />
          <stop offset="100%" stopColor="var(--ss-secondary)" />
        </linearGradient>
      </defs>
      <circle cx="60" cy="60" r="46" stroke="url(#orbGrad)" strokeOpacity="0.28" strokeWidth="1.5" strokeDasharray="4 4" />
      <ellipse cx="60" cy="60" rx="48" ry="20" transform="rotate(-24 60 60)" stroke="url(#orbGrad)" strokeOpacity="0.5" strokeWidth="1.5" />
      <ellipse cx="60" cy="60" rx="48" ry="20" transform="rotate(24 60 60)" stroke="url(#orbGrad)" strokeOpacity="0.5" strokeWidth="1.5" />
      <circle cx="60" cy="60" r="18" fill="url(#orbGrad)" fillOpacity="0.18" stroke="url(#orbGrad)" strokeWidth="1.5" />
      <path d="M53 60l5 5 10-10" stroke="var(--ss-primary)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="96" cy="36" r="4" fill="var(--ss-accent)" />
      <circle cx="24" cy="84" r="3.5" fill="var(--ss-secondary)" />
      <circle cx="88" cy="92" r="3" fill="var(--ss-primary)" />
    </svg>
  );
}
