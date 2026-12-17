"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useSpring, useTransform } from "framer-motion";
import { cn } from "@/lib/utils";
import { useThemeCustomizer } from "@/components/theme-customizer";

/* ─── Interactive Spotlight + Optional 3D Perspective Tilt Card ──────────── */

export function SpotlightCard({
  children,
  className,
  tilt = false,
  spotlight = true,
  onClick,
}: {
  children: React.ReactNode;
  className?: string;
  tilt?: boolean;
  spotlight?: boolean;
  onClick?: () => void;
}) {
  const { prefs } = useThemeCustomizer();
  const ref = useRef<HTMLDivElement>(null);
  const [mouse, setMouse] = useState({ x: 0, y: 0, active: false });
  const [tiltAngle, setTiltAngle] = useState({ rx: 0, ry: 0 });

  const enableTilt = tilt && prefs.motion === "full";
  const enableSpot = spotlight && prefs.surface === "luminous";

  function handleMove(e: React.MouseEvent<HTMLDivElement>) {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (enableSpot) {
      setMouse({ x, y, active: true });
    }
    if (enableTilt) {
      const px = (x / rect.width - 0.5) * 2;
      const py = (y / rect.height - 0.5) * 2;
      setTiltAngle({ rx: -py * 4.5, ry: px * 4.5 });
    }
  }

  function handleLeave() {
    setMouse((m) => ({ ...m, active: false }));
    setTiltAngle({ rx: 0, ry: 0 });
  }

  return (
    <div
      ref={ref}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      onClick={onClick}
      style={
        enableTilt
          ? {
              transform: `perspective(1000px) rotateX(${tiltAngle.rx}deg) rotateY(${tiltAngle.ry}deg)`,
              transition: mouse.active
                ? "transform 0.08s ease-out"
                : "transform 0.45s cubic-bezier(0.22, 1, 0.36, 1)",
            }
          : undefined
      }
      className={cn("spatial-card overflow-hidden", className)}
    >
      {enableSpot && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-300"
          style={{
            opacity: mouse.active ? 1 : 0,
            background: `radial-gradient(360px circle at ${mouse.x}px ${mouse.y}px, color-mix(in srgb, var(--ss-primary) 16%, transparent), transparent 68%)`,
          }}
        />
      )}
      <div className="relative z-10 h-full">{children}</div>
    </div>
  );
}

/* ─── Spring-Animated Telemetry Number ───────────────────────────────────── */

export function AnimatedNumber({
  value,
  suffix = "",
  prefix = "",
  className,
}: {
  value: number;
  suffix?: string;
  prefix?: string;
  className?: string;
}) {
  const { prefs } = useThemeCustomizer();
  const spring = useSpring(value, {
    stiffness: 90,
    damping: 20,
    mass: 0.6,
  });
  const display = useTransform(spring, (latest) => Math.round(latest));
  const [rendered, setRendered] = useState(value);

  useEffect(() => {
    if (prefs.motion === "reduced") return;
    spring.set(value);
  }, [value, prefs.motion, spring]);

  useEffect(() => {
    const unsub = display.on("change", (v) => setRendered(v));
    return () => unsub();
  }, [display]);

  const shown = prefs.motion === "reduced" ? value : rendered;

  return (
    <span className={cn("tabular-nums", className)}>
      {prefix}
      {shown}
      {suffix}
    </span>
  );
}

/* ─── Spatial Stagger Reveal ─────────────────────────────────────────────── */

export function SpatialReveal({
  children,
  delay = 0,
  y = 16,
  className,
}: {
  children: React.ReactNode;
  delay?: number;
  y?: number;
  className?: string;
}) {
  const { prefs } = useThemeCustomizer();
  if (prefs.motion === "reduced") {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{
        duration: 0.45,
        delay,
        ease: [0.22, 1, 0.36, 1],
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/* ─── Magnetic Interactive Button Wrapper ────────────────────────────────── */

export function MagneticWrap({
  children,
  className,
  strength = 0.22,
}: {
  children: React.ReactNode;
  className?: string;
  strength?: number;
}) {
  const { prefs } = useThemeCustomizer();
  const ref = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  if (prefs.motion !== "full") {
    return <div className={className}>{children}</div>;
  }

  return (
    <div
      ref={ref}
      onMouseMove={(e) => {
        const el = ref.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        setOffset({
          x: (e.clientX - (r.left + r.width / 2)) * strength,
          y: (e.clientY - (r.top + r.height / 2)) * strength,
        });
      }}
      onMouseLeave={() => setOffset({ x: 0, y: 0 })}
      style={{
        transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
        transition:
          offset.x === 0 && offset.y === 0
            ? "transform 0.45s cubic-bezier(0.22, 1, 0.36, 1)"
            : "transform 0.08s ease-out",
      }}
      className={cn("inline-block", className)}
    >
      {children}
    </div>
  );
}
