import type { Metadata, Viewport } from "next";
import { Space_Grotesk, Geist, Geist_Mono } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  display: "swap",
});

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

function getMetadataBase(): URL {
  try {
    return new URL(process.env.BETTER_AUTH_URL || "http://localhost:3000");
  } catch {
    return new URL("http://localhost:3000");
  }
}

export const metadata: Metadata = {
  metadataBase: getMetadataBase(),
  applicationName: "StudySync",
  title: {
    default: "StudySync — Spatial AI Study Workspace",
    template: "%s | StudySync",
  },
  description:
    "2026 Spatial AI workspace for college life: 3D knowledge navigation, smart timetables, syllabus pacing, notes vault, flashcards, mock exams, and local or cloud AI tutoring.",
  keywords: [
    "StudySync",
    "AI study assistant",
    "college planner",
    "timetable manager",
    "flashcards",
    "mock exams",
    "syllabus tracker",
  ],
  openGraph: {
    type: "website",
    siteName: "StudySync",
    title: "StudySync — Spatial AI Study Workspace",
    description:
      "AI-powered academic command center for schedules, notes, flashcards, mock exams, and deadline tracking.",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "StudySync — AI Study Assistant",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "StudySync — Spatial AI Study Workspace",
    description:
      "AI-powered academic command center for schedules, notes, flashcards, mock exams, and deadline tracking.",
    images: ["/og-image.png"],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "StudySync",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#05050a",
  width: "device-width",
  initialScale: 1,
};

const THEME_INIT_SCRIPT = `(function(){try{var raw=localStorage.getItem('studysync.studio.prefs.v1');if(!raw)return;var p=JSON.parse(raw);var r=document.documentElement;if(p.theme)r.setAttribute('data-theme',p.theme);if(p.accent&&p.accent!=='auto')r.setAttribute('data-accent',p.accent);if(p.motion)r.setAttribute('data-motion',p.motion);if(p.surface)r.setAttribute('data-surface',p.surface);if(p.density)r.setAttribute('data-density',p.density);r.setAttribute('data-grid',p.grid===false?'off':'on');r.setAttribute('data-aurora',p.aurora===false?'off':'on');}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      data-theme="obsidian"
      suppressHydrationWarning
      className={`${spaceGrotesk.variable} ${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col noise-overlay">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
