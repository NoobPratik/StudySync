import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Consistency Leaderboard",
  description:
    "Compare study streaks, focus sessions, and syllabus consistency with peers.",
};

export default function LeaderboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
