import type { Metadata } from "next";
import { PracticeNav } from "@/components/practice/practice-nav";

export const metadata: Metadata = {
  title: "Practice Studio",
  description:
    "Focused workspaces for spaced-repetition flashcards, PYQ question patterns, timed mock exams, and interactive concept mindmaps.",
};

export default function PracticeRouteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-5">
      <PracticeNav />
      {children}
    </div>
  );
}
