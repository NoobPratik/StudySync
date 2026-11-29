"use client";

import { Clock } from "lucide-react";
import { PomodoroWidget } from "@/components/pomodoro-widget";
import { PageHeader } from "@/components/ui/page-header";

export default function PomodoroPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon={Clock}
        eyebrow="Deep Work"
        accentColor="violet"
        title={
          <>
            Pomodoro <span className="gradient-text">Focus Engine</span>
          </>
        }
        description="Deep work sessions tagged by subject (also available inside Study Utilities)"
        includeAiLogs={false}
      />
      <PomodoroWidget />
    </div>
  );
}
