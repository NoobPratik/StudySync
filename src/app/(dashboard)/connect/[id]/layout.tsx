import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "P2P Study Room",
  description:
    "Live peer tutoring workspace with collaborative whiteboard, shared notes, chat, and optional video.",
};

export default function PeerRoomLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
