import type { Metadata } from "next";
import { MockExamsStudio } from "@/components/practice/mock-exams-studio";

export const metadata: Metadata = {
  title: "Mock Exams · Practice",
  description:
    "Generate PYQ-calibrated timed mock papers with marking schemes and self-grading.",
};

export default function MockExamsPracticePage() {
  return <MockExamsStudio />;
}
