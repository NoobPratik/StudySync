"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowRight,
  Bot,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  Cpu,
  FileText,
  Flame,
  GraduationCap,
  Layers,
  MessageSquareText,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Target,
  Users,
  Wand2,
  Zap,
} from "lucide-react";
import {
  HeroKnowledgeOrb,
  ORB_NODES,
} from "@/components/landing/hero-knowledge-orb";
import {
  MagneticWrap,
  SpatialReveal,
  SpotlightCard,
} from "@/components/ui/spatial-primitives";
import {
  StudioCustomizerPanel,
  StudioCustomizerTrigger,
  THEME_OPTIONS,
  useThemeCustomizer,
} from "@/components/theme-customizer";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const MARQUEE_ITEMS = [
  "3D Knowledge Navigation",
  "Ollama · OpenAI · Gemini",
  "WhatsApp Chat Extractor",
  "PDF · PPTX · DOCX Parsing",
  "Exact Rational Math Verification",
  "Recurring Academic Timetables",
  "3D Depth Flashcards",
  "Mock Exam Arena",
  "Syllabus Pacing Velocity",
  "P2P Live Whiteboard",
  "Installable PWA + Push Alerts",
];

const TUTOR_DEMOS = [
  {
    id: "gibbs",
    label: "Gibbs Free Energy",
    prompt: "Derive ΔG = ΔH - TΔS and when a reaction turns spontaneous.",
    source: "Chem · Module 3.pdf",
    answer:
      "At constant pressure and temperature, spontaneity requires total entropy ΔS_univ > 0. Substituting ΔS_surr = -ΔH / T yields ΔG = ΔH - TΔS < 0.",
    formula: "ΔG = ΔH − TΔS  (spontaneous when ΔG < 0)",
  },
  {
    id: "eigen",
    label: "Eigenvalues",
    prompt: "How do I check if a 2×2 matrix is diagonalizable?",
    source: "LADF · Module 2.pptx",
    answer:
      "Solve det(A - λI) = 0. If eigenvalues λ₁ ≠ λ₂ are distinct, A is always diagonalizable. If λ₁ = λ₂, verify geometric multiplicity equals 2.",
    formula: "det(A − λI) = λ² − tr(A)λ + det(A) = 0",
  },
  {
    id: "cptr",
    label: "C Pointers",
    prompt: "What is the difference between int *p and int (*p)[4]?",
    source: "C-Prog · Arrays & Pointers",
    answer:
      "int *p points to a single integer (p+1 jumps 4 bytes). int (*p)[4] points to an entire 4-int row (p+1 jumps 16 bytes).",
    formula: "sizeof(*p) = 4 B  vs  sizeof(*rowPtr) = 16 B",
  },
];

const EXTRACTED_DEADLINES = [
  {
    title: "Engineering Chemistry Lab Record",
    type: "LAB EXAM",
    due: "In 2 days · 14:00",
    tone: "text-warning border-warning/35 bg-warning/10",
  },
  {
    title: "Linear Algebra Quiz 2 (Modules 1-3)",
    type: "QUIZ",
    due: "Fri · 09:30 AM",
    tone: "text-primary border-primary/35 bg-primary/10",
  },
  {
    title: "C-Programming File Handling Assignment",
    type: "ASSIGNMENT",
    due: "Mon · 11:59 PM",
    tone: "text-success border-success/35 bg-success/10",
  },
];

const VAULT_FILES = [
  { name: "Module_3_Thermodynamics.pdf", folder: "Engineering Chemistry", color: "#34d399" },
  { name: "System_of_Linear_Eqs.pptx", folder: "Linear Algebra", color: "#22d3ee" },
  { name: "Recursion_and_Pointers.docx", folder: "Intro to C-Prog", color: "#818cf8" },
];

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Ingest your entire semester in seconds",
    description:
      "Upload PDFs, PPTX slides, DOCX notes, or raw WhatsApp group exports. StudySync parses modules, schedules, and deadlines automatically.",
    accent: "Timetable + Vault + Extractor",
  },
  {
    step: "02",
    title: "Track pace against real exam countdowns",
    description:
      "Check off syllabus topics as you study. The pacing engine calculates exact topics/day velocity, upcoming clashes, and Pomodoro focus totals.",
    accent: "Syllabus Velocity + Focus Engine",
  },
  {
    step: "03",
    title: "Master with 3D flashcards & cited AI",
    description:
      "Flip spatial decks, run paper-style mock exams, or query your local Ollama / cloud AI tutor grounded in your exact course files.",
    accent: "3D Decks + Mock Arena + AI Tutor",
  },
];

const FAQS = [
  {
    q: "Does StudySync work with local Ollama as well as OpenAI or Gemini?",
    a: "Yes. Plug in your local Ollama endpoint (e.g. Qwen, Llama, DeepSeek), OpenAI, or Gemini API key inside Settings. You can also toggle AI features completely off at any time.",
  },
  {
    q: "How does the WhatsApp & PDF deadline extractor work?",
    a: "Upload a WhatsApp group chat export (.txt) or a syllabus PDF/DOCX. The AI scans for exam dates, assignment submissions, and lab records, previews every match, and saves only the items you confirm.",
  },
  {
    q: "Can I customize the theme, 3D effects, and motion?",
    a: "Yes. Click the Studio Customizer button anywhere in the top bar, sidebar, or Settings to switch between Obsidian Singularity, Solaris Forge, Phosphor Mint, and Alabaster Light—plus accent colors, surface depth, density, and 3D/motion levels.",
  },
  {
    q: "Is my academic data locked into a proprietary format?",
    a: "No. Everything is stored cleanly in your StudySync database tied to your account, with multi-semester archiving, shareable study packs, and printable PDF exports.",
  },
];

export function LandingShowcase() {
  const { prefs, setPrefs } = useThemeCustomizer();
  const [activeOrbId, setActiveOrbId] = useState<string>(ORB_NODES[0].id);
  const [tutorIdx, setTutorIdx] = useState(0);
  const [waParsed, setWaParsed] = useState(true);
  const [cardFlipped, setCardFlipped] = useState(false);
  const [focusMode, setFocusMode] = useState<"focus" | "break">("focus");
  const [vaultSorted, setVaultSorted] = useState(true);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const activeOrb =
    ORB_NODES.find((n) => n.id === activeOrbId) ?? ORB_NODES[0];
  const activeTutor = TUTOR_DEMOS[tutorIdx];

  return (
    <div className="min-h-screen bg-background bg-grid relative overflow-x-clip">
      {/* Ambient Volumetric Aurora Backdrop */}
      <div
        aria-hidden="true"
        className="aurora-orb pointer-events-none fixed -top-48 -left-40 h-[560px] w-[560px] rounded-full opacity-25 blur-[130px]"
        style={{ background: "var(--ss-primary)" }}
      />
      <div
        aria-hidden="true"
        className="aurora-orb pointer-events-none fixed top-[30%] -right-44 h-[520px] w-[520px] rounded-full opacity-20 blur-[140px]"
        style={{ background: "var(--ss-secondary)" }}
      />

      {/* Floating Spatial Navigation */}
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/75 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 gap-4">
          <Link href="/" className="flex items-center gap-2.5 shrink-0">
            <div className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-primary/40 bg-primary/15 shadow-[0_0_20px_-4px_var(--ss-glow)]">
              <Image
                src="/brand/logo.png"
                alt="StudySync"
                width={26}
                height={26}
                className="h-6 w-6 rounded-md object-contain"
              />
            </div>
            <span className="font-display text-lg font-bold tracking-tight text-foreground">
              StudySync
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm text-muted-foreground">
            <a href="#engines" className="hover:text-foreground transition-colors">
              Engines
            </a>
            <a href="#customizer" className="hover:text-foreground transition-colors">
              Studio Themes
            </a>
            <a href="#workflow" className="hover:text-foreground transition-colors">
              Workflow
            </a>
            <a href="#faq" className="hover:text-foreground transition-colors">
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-2">
            {/* Quick Theme Dots */}
            <div className="hidden sm:flex items-center gap-1 rounded-xl border border-glass-border bg-card/70 px-2 py-1.5">
              {THEME_OPTIONS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setPrefs({ theme: t.id })}
                  title={`Switch theme: ${t.name}`}
                  aria-label={`Switch theme to ${t.name}`}
                  className={cn(
                    "h-4 w-4 rounded-full border transition-transform cursor-pointer",
                    prefs.theme === t.id
                      ? "scale-115 border-foreground ring-2 ring-primary/50"
                      : "border-white/25 opacity-75 hover:opacity-100",
                  )}
                  style={{
                    background: `linear-gradient(135deg, ${t.swatches[0]} 45%, ${t.swatches[1]} 55%)`,
                  }}
                />
              ))}
            </div>

            <StudioCustomizerTrigger compact />

            <Link
              href="/login"
              className="hidden sm:inline-flex h-9 items-center rounded-xl px-3.5 text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-glass-hover transition-colors"
            >
              Sign in
            </Link>
            <Button asChild size="sm" variant="glow" className="h-9 px-4">
              <Link href="/register">
                Launch App
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="relative z-10">
        {/* ─── HERO STAGE WITH 3D NEURAL KNOWLEDGE CORE ─────────────────── */}
        <section className="mx-auto max-w-7xl px-4 sm:px-6 pt-10 pb-16 lg:pt-14 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-6 items-center">
            {/* Left Typography & CTAs */}
            <div className="lg:col-span-6 space-y-6">
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45 }}
                className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3.5 py-1.5 text-xs font-medium text-accent"
              >
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                2026 Spatial Academic OS · Local &amp; Cloud AI
              </motion.div>

              <motion.h1
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, delay: 0.06 }}
                className="font-display text-4xl sm:text-5xl xl:text-6xl font-bold tracking-tight leading-[1.05] text-foreground"
              >
                Your entire semester,{" "}
                <span className="kinetic-gradient-text">
                  synchronized in 3D.
                </span>
              </motion.h1>

              <motion.p
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, delay: 0.12 }}
                className="text-base sm:text-lg text-muted-foreground max-w-xl leading-relaxed"
              >
                One high-craft command center unifying recurring timetables,
                WhatsApp deadline extraction, subject notes vaults, 3D flashcards,
                syllabus pacing, and an Ollama-ready AI tutor.
              </motion.p>

              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, delay: 0.18 }}
                className="flex flex-wrap items-center gap-3.5 pt-1"
              >
                <MagneticWrap>
                  <Button asChild size="lg" variant="glow" className="px-7">
                    <Link href="/register">
                      Launch Workspace
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>
                </MagneticWrap>
                <Button asChild size="lg" variant="outline" className="px-6">
                  <a href="#engines">Explore Interactive Lab</a>
                </Button>
              </motion.div>

              {/* Telemetry Micro-Stats */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.6, delay: 0.25 }}
                className="grid grid-cols-3 gap-3 pt-4 max-w-lg"
              >
                {[
                  { k: "14+", v: "Synced modules" },
                  { k: "4 Themes", v: "Live customizable" },
                  { k: "0 Lock-in", v: "Ollama / OpenAI / Gemini" },
                ].map((stat) => (
                  <div
                    key={stat.k}
                    className="rounded-xl border border-glass-border bg-card/55 px-3 py-2.5"
                  >
                    <p className="font-display text-sm sm:text-base font-bold text-foreground">
                      {stat.k}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {stat.v}
                    </p>
                  </div>
                ))}
              </motion.div>
            </div>

            {/* Right Interactive 3D Neural Knowledge Core */}
            <div className="lg:col-span-6">
              <div className="spatial-card gradient-border relative h-[430px] sm:h-[500px] overflow-hidden">
                {/* 3D Canvas */}
                <div className="absolute inset-0">
                  <HeroKnowledgeOrb
                    activeId={activeOrbId}
                    onSelect={setActiveOrbId}
                  />
                </div>

                {/* Top Spatial HUD Bar */}
                <div className="pointer-events-none relative z-10 flex items-center justify-between p-4">
                  <div className="inline-flex items-center gap-2 rounded-full border border-glass-border bg-background/75 backdrop-blur-md px-3 py-1 text-[11px] font-medium text-foreground">
                    <span className="h-2 w-2 rounded-full bg-primary animate-pulse" />
                    Interactive 3D Core · Drag or click a node
                  </div>
                  <span className="hidden sm:inline-flex rounded-full border border-glass-border bg-background/75 backdrop-blur-md px-2.5 py-1 text-[11px] font-mono text-muted-foreground">
                    WebGL 60fps
                  </span>
                </div>

                {/* Bottom Interactive Node Inspector HUD */}
                <div className="absolute inset-x-3 bottom-3 z-10 rounded-xl border border-glass-border bg-background/82 backdrop-blur-xl p-3.5">
                  <div className="flex flex-wrap gap-1.5 mb-2.5">
                    {ORB_NODES.map((node) => (
                      <button
                        key={node.id}
                        type="button"
                        onClick={() => setActiveOrbId(node.id)}
                        className={cn(
                          "rounded-lg px-2.5 py-1 text-[11px] font-medium transition-all cursor-pointer",
                          node.id === activeOrbId
                            ? "bg-primary text-primary-foreground shadow-[0_0_12px_var(--ss-glow)]"
                            : "bg-muted/70 text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {node.label}
                      </button>
                    ))}
                  </div>
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={activeOrb.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.18 }}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-foreground">
                            {activeOrb.label}
                          </span>
                          <span className="text-[11px] font-mono text-primary">
                            {activeOrb.metric}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground truncate sm:whitespace-normal">
                          {activeOrb.detail}
                        </p>
                      </div>
                      <Link
                        href="/register"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline shrink-0"
                      >
                        Open
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    </motion.div>
                  </AnimatePresence>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ─── KINETIC CAPABILITY MARQUEE ──────────────────────────────── */}
        <section
          aria-label="Capabilities stream"
          className="border-y border-border/70 bg-card/40 py-3.5 overflow-hidden"
        >
          <div className="animate-marquee">
            {[...MARQUEE_ITEMS, ...MARQUEE_ITEMS].map((item, i) => (
              <div
                key={i}
                className="inline-flex items-center gap-3 px-5 text-xs sm:text-sm font-medium text-muted-foreground whitespace-nowrap"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </section>

        {/* ─── INTERACTIVE SPATIAL BENTO LAB ───────────────────────────── */}
        <section id="engines" className="mx-auto max-w-7xl px-4 sm:px-6 py-20 space-y-10">
          <SpatialReveal className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
                Interactive Spatial Bento
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold text-foreground">
                Six engines you can test right here.
              </h2>
            </div>
            <p className="text-sm text-muted-foreground max-w-md">
              Every tile below is interactive—click prompts, flip cards, sort
              files, or toggle focus cycles before you even sign in.
            </p>
          </SpatialReveal>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-5">
            {/* 1. AI Tutor Simulator (7 cols) */}
            <SpatialReveal className="lg:col-span-7">
              <SpotlightCard tilt className="p-6 h-full flex flex-col justify-between gap-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="inline-flex items-center gap-2 text-xs font-semibold text-primary mb-1.5">
                      <Bot className="h-4 w-4" />
                      Cited AI Tutor + Exact Math Tool
                    </div>
                    <h3 className="text-xl font-bold text-foreground">
                      Grounded in your own lecture modules
                    </h3>
                  </div>
                  <span className="rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1 text-[11px] font-mono text-primary">
                    {activeTutor.source}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  {TUTOR_DEMOS.map((demo, idx) => (
                    <button
                      key={demo.id}
                      type="button"
                      onClick={() => setTutorIdx(idx)}
                      className={cn(
                        "rounded-lg border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer",
                        tutorIdx === idx
                          ? "border-primary bg-primary/15 text-foreground"
                          : "border-glass-border bg-input/50 text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {demo.label}
                    </button>
                  ))}
                </div>

                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeTutor.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2 }}
                    className="rounded-xl border border-glass-border bg-background/70 p-4 space-y-3"
                  >
                    <p className="text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground">You:</span>{" "}
                      {activeTutor.prompt}
                    </p>
                    <p className="text-sm text-foreground leading-relaxed">
                      {activeTutor.answer}
                    </p>
                    <div className="rounded-lg border border-primary/25 bg-primary/10 px-3 py-2 font-mono text-xs text-accent">
                      {activeTutor.formula}
                    </div>
                  </motion.div>
                </AnimatePresence>
              </SpotlightCard>
            </SpatialReveal>

            {/* 2. 3D Flip Flashcard Deck (5 cols) */}
            <SpatialReveal delay={0.06} className="lg:col-span-5">
              <SpotlightCard tilt className="p-6 h-full flex flex-col justify-between gap-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="inline-flex items-center gap-2 text-xs font-semibold text-secondary mb-1">
                      <GraduationCap className="h-4 w-4" />
                      3D Spaced Repetition
                    </div>
                    <h3 className="text-xl font-bold text-foreground">
                      Click the card to flip in 3D
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCardFlipped((f) => !f)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-glass-border bg-muted/60 px-2.5 py-1.5 text-xs font-medium text-foreground hover:border-primary/50 cursor-pointer"
                  >
                    <RotateCw className="h-3.5 w-3.5 text-primary" />
                    Flip
                  </button>
                </div>

                <div
                  className="perspective-1200 h-48 cursor-pointer"
                  onClick={() => setCardFlipped((f) => !f)}
                >
                  <div
                    className={cn(
                      "relative h-full w-full preserve-3d",
                      cardFlipped && "rotate-y-180",
                    )}
                  >
                    {/* Front */}
                    <div className="absolute inset-0 backface-hidden rounded-xl border border-primary/35 bg-background/85 p-5 flex flex-col justify-between">
                      <div className="flex items-center justify-between text-[11px] font-mono text-muted-foreground">
                        <span>LINEAR ALGEBRA · CARD 04/24</span>
                        <span className="text-primary">QUESTION</span>
                      </div>
                      <p className="font-display text-lg font-semibold text-foreground">
                        When does a square matrix A have an inverse A⁻¹?
                      </p>
                      <span className="text-xs text-muted-foreground">
                        Tap card to reveal worked condition →
                      </span>
                    </div>

                    {/* Back */}
                    <div className="absolute inset-0 backface-hidden rotate-y-180 rounded-xl border border-success/40 bg-background/95 p-5 flex flex-col justify-between">
                      <div className="flex items-center justify-between text-[11px] font-mono text-success">
                        <span>ANSWER VERIFIED</span>
                        <span>HARD · GOOD · EASY</span>
                      </div>
                      <p className="text-sm text-foreground leading-relaxed">
                        A is invertible iff{" "}
                        <span className="font-mono text-primary">det(A) ≠ 0</span>,
                        which is equivalent to full rank{" "}
                        <span className="font-mono text-primary">rank(A) = n</span>{" "}
                        and zero not being an eigenvalue.
                      </p>
                      <span className="text-xs text-success">
                        Mastery +12% · Next review in 3 days
                      </span>
                    </div>
                  </div>
                </div>
              </SpotlightCard>
            </SpatialReveal>

            {/* 3. WhatsApp & PDF Deadline Extractor (5 cols) */}
            <SpatialReveal delay={0.08} className="lg:col-span-5">
              <SpotlightCard tilt className="p-6 h-full flex flex-col justify-between gap-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="inline-flex items-center gap-2 text-xs font-semibold text-warning mb-1">
                      <Target className="h-4 w-4" />
                      WhatsApp &amp; PDF Extractor
                    </div>
                    <h3 className="text-xl font-bold text-foreground">
                      Chaos in → Deadlines out
                    </h3>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setWaParsed((p) => !p)}
                    className="h-8 text-xs"
                  >
                    <Wand2 className="h-3.5 w-3.5 text-primary" />
                    {waParsed ? "View Raw Chat" : "Parse with AI"}
                  </Button>
                </div>

                {waParsed ? (
                  <div className="space-y-2">
                    {EXTRACTED_DEADLINES.map((d) => (
                      <div
                        key={d.title}
                        className="flex items-center justify-between gap-3 rounded-xl border border-glass-border bg-background/70 px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-foreground truncate">
                            {d.title}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {d.due}
                          </p>
                        </div>
                        <span
                          className={cn(
                            "shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-mono font-semibold",
                            d.tone,
                          )}
                        >
                          {d.type}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl border border-glass-border bg-background/80 p-3.5 font-mono text-[11px] text-muted-foreground space-y-1.5 leading-relaxed">
                    <p>[18/12, 10:14] CR: Guys chem lab record check in 2 days at 2pm sharp!</p>
                    <p>[18/12, 10:16] Prof: LADF Quiz 2 on Friday 9:30 AM (Modules 1-3)</p>
                    <p>[18/12, 10:21] TA: Submit C-Prog assignment before Mon 11:59 PM</p>
                  </div>
                )}
              </SpotlightCard>
            </SpatialReveal>

            {/* 4. Notes Vault Auto-Sort (4 cols) */}
            <SpatialReveal delay={0.1} className="lg:col-span-4">
              <SpotlightCard tilt className="p-6 h-full flex flex-col justify-between gap-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="inline-flex items-center gap-2 text-xs font-semibold text-primary mb-1">
                      <FileText className="h-4 w-4" />
                      Subject Notes Vault
                    </div>
                    <h3 className="text-xl font-bold text-foreground">
                      Auto-filed modules
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setVaultSorted((s) => !s)}
                    className="rounded-lg border border-glass-border bg-muted/60 px-2.5 py-1 text-[11px] font-medium text-foreground hover:border-primary/50 cursor-pointer"
                  >
                    {vaultSorted ? "Unsort" : "AI Sort"}
                  </button>
                </div>

                <div className="space-y-2">
                  {VAULT_FILES.map((file) => (
                    <motion.div
                      layout
                      key={file.name}
                      className="flex items-center justify-between gap-2 rounded-xl border border-glass-border bg-background/70 px-3 py-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{
                            backgroundColor: vaultSorted ? file.color : "#64748b",
                          }}
                        />
                        <span className="text-xs font-medium text-foreground truncate">
                          {file.name}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                        {vaultSorted ? file.folder : "Inbox"}
                      </span>
                    </motion.div>
                  ))}
                </div>
              </SpotlightCard>
            </SpatialReveal>

            {/* 5. Focus & Pacing Gauge (3 cols) */}
            <SpatialReveal delay={0.12} className="lg:col-span-3">
              <SpotlightCard tilt className="p-6 h-full flex flex-col justify-between gap-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-success">
                    <Clock className="h-4 w-4" />
                    Focus &amp; Pace
                  </span>
                  <div className="flex rounded-lg border border-glass-border bg-muted/60 p-0.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setFocusMode("focus")}
                      className={cn(
                        "rounded-md px-2 py-0.5 cursor-pointer",
                        focusMode === "focus"
                          ? "bg-primary text-primary-foreground font-semibold"
                          : "text-muted-foreground",
                      )}
                    >
                      25m
                    </button>
                    <button
                      type="button"
                      onClick={() => setFocusMode("break")}
                      className={cn(
                        "rounded-md px-2 py-0.5 cursor-pointer",
                        focusMode === "break"
                          ? "bg-primary text-primary-foreground font-semibold"
                          : "text-muted-foreground",
                      )}
                    >
                      5m
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-center py-1">
                  <div className="relative h-28 w-28 flex items-center justify-center">
                    <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                      <circle
                        cx="50"
                        cy="50"
                        r="42"
                        fill="none"
                        stroke="var(--ss-border)"
                        strokeWidth="8"
                      />
                      <circle
                        cx="50"
                        cy="50"
                        r="42"
                        fill="none"
                        stroke="var(--ss-primary)"
                        strokeWidth="8"
                        strokeLinecap="round"
                        strokeDasharray={264}
                        strokeDashoffset={focusMode === "focus" ? 58 : 190}
                        className="transition-all duration-500"
                      />
                    </svg>
                    <div className="absolute text-center">
                      <p className="font-display text-xl font-bold text-foreground tabular-nums">
                        {focusMode === "focus" ? "24:18" : "04:42"}
                      </p>
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        {focusMode === "focus" ? "Deep Work" : "Recharge"}
                      </p>
                    </div>
                  </div>
                </div>

                <p className="text-xs text-muted-foreground text-center">
                  6.2 topics/day needed · 14 days left
                </p>
              </SpotlightCard>
            </SpatialReveal>
          </div>
        </section>

        {/* ─── CUSTOMIZABILITY & LIVE THEME STUDIO ─────────────────────── */}
        <section id="customizer" className="mx-auto max-w-7xl px-4 sm:px-6 py-16">
          <div className="spatial-card gradient-border p-6 sm:p-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-5 space-y-5">
                <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
                  <Cpu className="h-3.5 w-3.5" />
                  Live Workspace Customizer
                </div>
                <h2 className="font-display text-3xl sm:text-4xl font-bold text-foreground">
                  Make it yours. Instantly.
                </h2>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Switch color systems, accent beams, luminous vs. matte surfaces,
                  3D scene density, and motion intensity—every change updates the
                  entire application and persists automatically.
                </p>

                <div className="rounded-2xl border border-glass-border bg-background/75 p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-foreground">
                      Active Profile
                    </span>
                    <span className="font-mono text-primary">
                      {prefs.theme} · {prefs.surface} · {prefs.motion}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="rounded-xl border border-glass-border bg-card/80 p-3">
                      <Calendar className="h-4 w-4 text-primary mb-1" />
                      <p className="font-semibold text-foreground">4 Lectures</p>
                      <p className="text-[11px] text-muted-foreground">Today · 08:30–16:25</p>
                    </div>
                    <div className="rounded-xl border border-glass-border bg-card/80 p-3">
                      <Flame className="h-4 w-4 text-warning mb-1" />
                      <p className="font-semibold text-foreground">74% Mastery</p>
                      <p className="text-[11px] text-muted-foreground">On pace for finals</p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7 rounded-2xl border border-glass-border bg-background/75 p-5 sm:p-6">
                <StudioCustomizerPanel />
              </div>
            </div>
          </div>
        </section>

        {/* ─── 3-STAGE WORKFLOW TIMELINE ───────────────────────────────── */}
        <section id="workflow" className="mx-auto max-w-7xl px-4 sm:px-6 py-16 space-y-10">
          <SpatialReveal className="space-y-2 max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
              End-to-End Flow
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-bold text-foreground">
              From syllabus upload to exam mastery.
            </h2>
          </SpatialReveal>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {WORKFLOW_STEPS.map((item, idx) => (
              <SpatialReveal key={item.step} delay={idx * 0.08}>
                <SpotlightCard className="p-6 h-full flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-primary">
                        STAGE {item.step}
                      </span>
                      <Layers className="h-4 w-4 text-muted-foreground" />
                    </div>
                    <h3 className="font-display text-xl font-bold text-foreground">
                      {item.title}
                    </h3>
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                  <div className="pt-3 border-t border-border/70 text-xs font-mono text-accent">
                    {item.accent}
                  </div>
                </SpotlightCard>
              </SpatialReveal>
            ))}
          </div>
        </section>

        {/* ─── COLLABORATION & COMMUNITY STRIP ─────────────────────────── */}
        <section className="mx-auto max-w-7xl px-4 sm:px-6 py-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              {
                icon: Users,
                title: "Team Finder (LFG)",
                desc: "Match with classmates for lab partners, hackathon squads, and study rooms.",
              },
              {
                icon: MessageSquareText,
                title: "P2P Live Whiteboard",
                desc: "Peer-to-peer real-time canvas and synced study sessions right in your browser.",
              },
              {
                icon: ShieldCheck,
                title: "Opt-in Privacy Controls",
                desc: "Online features, leaderboards, and AI providers are 100% toggleable anytime.",
              },
            ].map((card) => (
              <div
                key={card.title}
                className="spatial-card p-5 flex items-start gap-3.5"
              >
                <div className="h-10 w-10 rounded-xl border border-primary/30 bg-primary/15 flex items-center justify-center shrink-0">
                  <card.icon className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-foreground">{card.title}</h3>
                  <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                    {card.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* ─── INTERACTIVE FAQ ─────────────────────────────────────────── */}
        <section id="faq" className="mx-auto max-w-4xl px-4 sm:px-6 py-16 space-y-6">
          <div className="text-center space-y-2">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
              Questions
            </p>
            <h2 className="font-display text-3xl font-bold text-foreground">
              Everything you need to know
            </h2>
          </div>

          <div className="space-y-3">
            {FAQS.map((faq, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={faq.q}
                  className="spatial-card overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full flex items-center justify-between gap-4 p-5 text-left cursor-pointer"
                  >
                    <span className="text-sm sm:text-base font-semibold text-foreground">
                      {faq.q}
                    </span>
                    <ChevronDown
                      className={cn(
                        "h-4 w-4 text-primary shrink-0 transition-transform duration-200",
                        isOpen && "rotate-180",
                      )}
                    />
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.22 }}
                        className="overflow-hidden"
                      >
                        <p className="px-5 pb-5 text-sm text-muted-foreground leading-relaxed">
                          {faq.a}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </section>

        {/* ─── FINAL CTA ───────────────────────────────────────────────── */}
        <section className="mx-auto max-w-7xl px-4 sm:px-6 pb-20">
          <div className="spatial-card gradient-border p-8 sm:p-12 flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="space-y-2 text-center md:text-left">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-primary">
                <CheckCircle2 className="h-4 w-4" />
                Universal Student Workspace · Ready in 30 seconds
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-foreground">
                Ready to upgrade how you run your semester?
              </h2>
              <p className="text-sm text-muted-foreground max-w-xl">
                Create an account to unlock your 3D workspace, notes vault,
                calendar, flashcards, mock exams, and AI tutor.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Button asChild size="lg" variant="outline">
                <Link href="/login">Sign In</Link>
              </Button>
              <MagneticWrap>
                <Button asChild size="lg" variant="glow">
                  <Link href="/register">
                    Create Free Account
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              </MagneticWrap>
            </div>
          </div>
        </section>
      </main>

      {/* ─── ARCHITECTURAL FOOTER ──────────────────────────────────────── */}
      <footer className="border-t border-border/80 bg-card/40">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-10 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
          <div className="flex items-center gap-2.5">
            <Zap className="h-4 w-4 text-primary" />
            <span className="font-display font-semibold text-foreground">
              StudySync
            </span>
            <span>· 2026 Spatial Academic Workspace</span>
          </div>
          <div className="flex items-center gap-5">
            <a href="#engines" className="hover:text-foreground transition-colors">
              Engines
            </a>
            <a href="#customizer" className="hover:text-foreground transition-colors">
              Themes
            </a>
            <Link href="/login" className="hover:text-foreground transition-colors">
              Sign in
            </Link>
            <Link href="/register" className="hover:text-foreground transition-colors">
              Register
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
