import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Team Finder (LFG)",
  description:
    "Discover teammates for hackathons, group projects, and study cohorts.",
};

export default function LfgLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
