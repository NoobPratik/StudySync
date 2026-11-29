import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Connect P2P",
  description:
    "Match with complementary peers for mutual subject teaching in live study rooms.",
};

export default function ConnectLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
