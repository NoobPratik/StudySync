import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { AuthPrismScene } from "@/components/auth/auth-prism-scene";
import { StudioCustomizerTrigger } from "@/components/theme-customizer";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-background bg-grid relative overflow-x-clip flex flex-col lg:grid lg:grid-cols-12">
      {/* Ambient volumetric backdrop */}
      <div
        aria-hidden="true"
        className="aurora-orb pointer-events-none fixed -top-32 -left-32 h-[440px] w-[440px] rounded-full opacity-20 blur-[120px]"
        style={{ background: "var(--ss-primary)" }}
      />
      <div
        aria-hidden="true"
        className="aurora-orb pointer-events-none fixed -bottom-32 right-0 h-[420px] w-[420px] rounded-full opacity-15 blur-[130px]"
        style={{ background: "var(--ss-secondary)" }}
      />

      {/* Left Spatial Showcase Column */}
      <aside className="hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between border-r border-border/70 bg-card/30 p-10 relative overflow-hidden">
        <div className="relative z-10 flex items-center justify-between">
          <Link href="/" className="inline-flex items-center gap-2.5 group">
            <div className="h-9 w-9 rounded-xl border border-primary/40 bg-primary/15 flex items-center justify-center shadow-[0_0_18px_-4px_var(--ss-glow)]">
              <Image
                src="/brand/logo.png"
                alt="StudySync"
                width={24}
                height={24}
                className="h-6 w-6 rounded-md object-contain"
              />
            </div>
            <span className="font-display text-lg font-bold text-foreground">
              StudySync
            </span>
          </Link>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to overview
          </Link>
        </div>

        {/* Interactive 3D Prism Stage */}
        <div className="relative my-auto h-[360px] xl:h-[420px] w-full">
          <AuthPrismScene />
        </div>

        <div className="relative z-10 space-y-4">
          <h2 className="font-display text-2xl xl:text-3xl font-bold text-foreground max-w-lg leading-tight">
            One synchronized command center for lectures, notes, decks &amp; AI.
          </h2>
          <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
            {[
              "Ollama, OpenAI & Gemini ready",
              "WhatsApp & PDF deadline parser",
              "Customizable themes & 3D workspace",
            ].map((item) => (
              <span
                key={item}
                className="inline-flex items-center gap-1.5 rounded-full border border-glass-border bg-background/60 px-3 py-1"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                {item}
              </span>
            ))}
          </div>
        </div>
      </aside>

      {/* Right Form Column */}
      <main className="flex-1 lg:col-span-6 xl:col-span-5 flex flex-col justify-between p-4 sm:p-8 relative z-10">
        <div className="flex items-center justify-between lg:justify-end gap-3">
          <Link
            href="/"
            className="lg:hidden inline-flex items-center gap-2 text-sm font-semibold text-foreground"
          >
            <ArrowLeft className="h-4 w-4 text-primary" />
            StudySync
          </Link>
          <StudioCustomizerTrigger />
        </div>

        <div className="w-full max-w-md mx-auto my-auto py-8">{children}</div>

        <p className="text-center text-[11px] text-muted-foreground">
          StudySync Spatial Workspace · Protected by Better Auth
        </p>
      </main>
    </div>
  );
}
