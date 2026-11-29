"use client";

import { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { MoreHorizontal, Terminal, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StudyHeroEmblem } from "@/components/ui/study-emblem";
import { AiLogsDialog } from "@/components/ui/ai-logs-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAiStatus } from "@/hooks/use-ai-status";
import { cn } from "@/lib/utils";

export interface PageHeaderOverflowItem {
  label: string;
  icon?: LucideIcon;
  onClick?: () => void;
  href?: string;
  destructive?: boolean;
  disabled?: boolean;
}

interface PageHeaderProps {
  icon?: LucideIcon;
  eyebrow?: string;
  accentColor?: "violet" | "emerald" | "indigo" | "amber";
  title: React.ReactNode;
  badge?: React.ReactNode;
  description?: React.ReactNode;
  primaryAction?: React.ReactNode;
  secondaryAction?: React.ReactNode;
  overflowItems?: PageHeaderOverflowItem[];
  includeAiLogs?: boolean;
  className?: string;
}

export function PageHeader({
  icon,
  eyebrow,
  accentColor = "violet",
  title,
  badge,
  description,
  primaryAction,
  secondaryAction,
  overflowItems = [],
  includeAiLogs = true,
  className,
}: PageHeaderProps) {
  const { aiEnabled, debugMode } = useAiStatus();
  const [logsOpen, setLogsOpen] = useState(false);

  const showAiLogs = includeAiLogs && aiEnabled && debugMode;
  const standardItems = overflowItems.filter((i) => !i.destructive);
  const destructiveItems = overflowItems.filter((i) => i.destructive);
  const hasOverflow =
    standardItems.length > 0 || destructiveItems.length > 0 || showAiLogs;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn(
        "flex flex-col sm:flex-row sm:items-end justify-between gap-4",
        className,
      )}
    >
      <div className="min-w-0">
        {icon && (
          <StudyHeroEmblem
            icon={icon}
            eyebrow={eyebrow}
            accentColor={accentColor}
          />
        )}
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="text-2xl sm:text-3xl font-bold text-foreground">
            {title}
          </h1>
          {badge}
        </div>
        {description && (
          <p className="text-sm text-muted-foreground mt-1">{description}</p>
        )}
      </div>

      {(primaryAction || secondaryAction || hasOverflow) && (
        <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
          {secondaryAction}
          {primaryAction}
          {hasOverflow && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 shrink-0"
                  aria-label="More page actions"
                  title="More actions"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                {standardItems.map((item) => {
                  const Icon = item.icon;
                  if (item.href) {
                    return (
                      <DropdownMenuItem
                        key={item.label}
                        asChild
                        disabled={item.disabled}
                      >
                        <Link href={item.href}>
                          {Icon && <Icon className="h-4 w-4 text-primary" />}
                          <span>{item.label}</span>
                        </Link>
                      </DropdownMenuItem>
                    );
                  }
                  return (
                    <DropdownMenuItem
                      key={item.label}
                      onClick={item.onClick}
                      disabled={item.disabled}
                    >
                      {Icon && <Icon className="h-4 w-4 text-primary" />}
                      <span>{item.label}</span>
                    </DropdownMenuItem>
                  );
                })}
                {showAiLogs && (
                  <DropdownMenuItem onClick={() => setLogsOpen(true)}>
                    <Terminal className="h-4 w-4 text-primary" />
                    <span>Inspect AI Logs</span>
                  </DropdownMenuItem>
                )}
                {destructiveItems.length > 0 &&
                  (standardItems.length > 0 || showAiLogs) && (
                    <DropdownMenuSeparator />
                  )}
                {destructiveItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <DropdownMenuItem
                      key={item.label}
                      onClick={item.onClick}
                      disabled={item.disabled}
                      className="text-destructive focus:text-destructive"
                    >
                      {Icon && <Icon className="h-4 w-4" />}
                      <span>{item.label}</span>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      )}

      {showAiLogs && (
        <AiLogsDialog open={logsOpen} onOpenChange={setLogsOpen} />
      )}
    </motion.div>
  );
}
