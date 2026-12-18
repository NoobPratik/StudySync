import type { Metadata } from "next";
import { PatternsStudio } from "@/components/practice/patterns-studio";

export const metadata: Metadata = {
  title: "Question Patterns · Practice",
  description:
    "Extract reusable PYQ question archetypes and drill unlimited fresh variations.",
};

export default function PatternsPracticePage() {
  return <PatternsStudio />;
}
