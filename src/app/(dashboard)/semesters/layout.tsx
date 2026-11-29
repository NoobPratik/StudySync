import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Semesters & Pack Sharing",
  description:
    "Archive past semesters, start fresh terms, and share syllabus & note packs with batchmates.",
};

export default function SemestersRouteLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
