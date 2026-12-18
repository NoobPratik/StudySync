import type { Metadata } from "next";
import { FlashcardsStudio } from "@/components/practice/flashcards-studio";

export const metadata: Metadata = {
  title: "Flashcards Studio · Practice",
  description:
    "Generate and review spaced-repetition flashcards grounded in your syllabus and lecture PDFs.",
};

export default function FlashcardsPracticePage() {
  return <FlashcardsStudio />;
}
