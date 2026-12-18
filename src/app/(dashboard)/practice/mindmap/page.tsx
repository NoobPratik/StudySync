"use client";

import Link from "next/link";
import { ArrowLeft, ChevronRight, Network } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { MindmapStudio } from "@/components/practice/mindmap-studio";

export default function PracticeMindmapPage() {
  return (
    <div className="space-y-6">
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-1.5 text-xs text-muted-foreground"
      >
        <Link
          href="/practice"
          className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Practice Studio</span>
        </Link>
        <ChevronRight className="h-3.5 w-3.5 opacity-60" />
        <span className="text-foreground font-medium">Concept Mindmaps</span>
      </nav>

      <PageHeader
        icon={Network}
        eyebrow="Practice Studio"
        accentColor="violet"
        title="Concept Mindmap & Visualization Studio"
        description="Turn syllabi, uploaded course notes, or any topic into interactive concept maps with KaTeX formulas, cross-links, AI branch expansion, and instant node quizzes."
        secondaryAction={
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <Link href="/practice">
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Practice</span>
            </Link>
          </Button>
        }
      />

      <MindmapStudio />
    </div>
  );
}
