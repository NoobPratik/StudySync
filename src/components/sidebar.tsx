"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  LayoutDashboard,
  Calendar,
  FileText,
  Target,
  BookOpenCheck,
  User,
  Settings,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Bot,
  Wrench,
  Menu,
  X,
  GraduationCap,
  Layers,
  Users,
  Handshake,
  Trophy,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { signOut } from "@/lib/auth-client";
import { useAiStatus } from "@/hooks/use-ai-status";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";

const navigationGroups = [
  {
    key: "overview",
    items: [
      { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
      { name: "Calendar", href: "/calendar", icon: Calendar },
      { name: "Deadlines", href: "/deadlines", icon: Target },
    ],
  },
  {
    key: "academics",
    items: [
      { name: "Notes", href: "/notes", icon: FileText },
      { name: "Syllabus", href: "/progress", icon: BookOpenCheck },
      { name: "Practice", href: "/practice", icon: GraduationCap },
    ],
  },
  {
    key: "tools",
    items: [
      { name: "AI Tutor", href: "/chat", icon: Bot },
      { name: "Utilities", href: "/utils", icon: Wrench },
    ],
  },
  {
    key: "community",
    items: [
      { name: "Team Finder", href: "/lfg", icon: Users },
      { name: "Connect P2P", href: "/connect", icon: Handshake },
      { name: "Leaderboard", href: "/leaderboard", icon: Trophy },
    ],
  },
];

interface SidebarProps {
  user: {
    id: string;
    name: string;
    email: string;
    image?: string | null;
  };
}

export function Sidebar({ user }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeTermName, setActiveTermName] = useState<string | null>(null);
  const { aiEnabled } = useAiStatus();

  useEffect(() => {
    let active = true;
    const loadTerm = () => {
      fetch("/api/terms")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (active && d?.activeTerm?.name) {
            setActiveTermName(d.activeTerm.name);
          }
        })
        .catch(() => {});
    };
    loadTerm();
    window.addEventListener("academic-term-updated", loadTerm);
    return () => {
      active = false;
      window.removeEventListener("academic-term-updated", loadTerm);
    };
  }, []);

  const visibleGroups = navigationGroups
    .map((group) => ({
      key: group.key,
      items: aiEnabled
        ? group.items
        : group.items.filter(
            (item) => item.href !== "/chat" && item.href !== "/practice",
          ),
    }))
    .filter((group) => group.items.length > 0);

  const handleSignOut = async () => {
    await signOut({
      fetchOptions: {
        onSuccess: () => {
          router.push("/login");
          router.refresh();
        },
      },
    });
  };

  const initials = user.name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  const renderLinks = (isMobile = false) => {
    const isCollapsed = !isMobile && collapsed;

    return (
      <>
        {/* Active Term Pill (doubles as Semesters link so no extra nav row needed) */}
        <div className={cn("pt-2.5 pb-1", isCollapsed ? "px-2 flex justify-center" : "px-3")}>
          {isCollapsed ? (
            <Link
              href="/semesters"
              title={activeTermName ? `${activeTermName} · Semesters & Packs` : "Semesters & Packs"}
              className={cn(
                "flex h-9 w-10 items-center justify-center rounded-xl border transition-colors",
                pathname.startsWith("/semesters")
                  ? "border-primary/40 bg-primary/15 text-primary"
                  : "border-glass-border/70 bg-white/[0.03] text-muted-foreground hover:text-foreground hover:border-primary/40",
              )}
            >
              <Layers className="h-4 w-4 shrink-0" />
            </Link>
          ) : (
            <Link
              href="/semesters"
              onClick={() => isMobile && setMobileOpen(false)}
              className={cn(
                "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors",
                pathname.startsWith("/semesters")
                  ? "border-primary/40 bg-primary/15 text-foreground"
                  : "border-glass-border/70 bg-white/[0.03] hover:border-primary/40 hover:bg-white/[0.05]",
              )}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <Layers className="h-3.5 w-3.5 text-primary shrink-0" />
                <span className="truncate font-medium text-foreground">
                  {activeTermName || "Semesters"}
                </span>
              </div>
              <span className="text-[10px] text-accent shrink-0">Semesters</span>
            </Link>
          )}
        </div>

        {/* Navigation Groups (clean hairline separators only, zero vertical bloat) */}
        <nav
          className={cn(
            "flex-1 overflow-y-auto py-1.5",
            isCollapsed ? "px-2 space-y-1.5" : "px-2.5 space-y-1",
          )}
        >
          {visibleGroups.map((group, gIdx) => (
            <div key={group.key}>
              {gIdx > 0 && (
                <div
                  className={cn(
                    "border-t border-white/[0.06]",
                    isCollapsed ? "mx-2 my-1.5" : "mx-2 my-1.5",
                  )}
                />
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const isActive =
                    pathname === item.href ||
                    (item.href !== "/dashboard" &&
                      pathname.startsWith(`${item.href}/`));

                  return (
                    <Link
                      key={item.name}
                      href={item.href}
                      onClick={() => isMobile && setMobileOpen(false)}
                      title={isCollapsed ? item.name : undefined}
                      className={cn(
                        "group relative flex items-center rounded-lg text-[13px] font-medium transition-colors duration-150",
                        isCollapsed
                          ? "mx-auto h-9 w-10 justify-center px-0"
                          : "gap-2.5 px-2.5 py-1.5",
                        isActive
                          ? "bg-primary/15 text-primary shadow-[inset_0_0_0_1px_rgba(124,58,237,0.3)]"
                          : "text-sidebar-foreground hover:bg-glass-hover hover:text-foreground",
                      )}
                    >
                      {isActive && !isCollapsed && (
                        <motion.div
                          layoutId={
                            isMobile ? "mobile-sidebar-active" : "sidebar-active"
                          }
                          className="absolute left-0 top-1/2 -translate-y-1/2 h-4 w-1 rounded-r-full bg-primary"
                          transition={{ type: "spring", bounce: 0.2, duration: 0.55 }}
                        />
                      )}
                      <item.icon
                        className={cn(
                          "h-4 w-4 shrink-0 transition-transform duration-150 group-hover:scale-105",
                          isActive
                            ? "text-primary"
                            : "text-muted-foreground group-hover:text-foreground",
                        )}
                      />
                      {!isCollapsed && (
                        <span className="whitespace-nowrap overflow-hidden">
                          {item.name}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Clean Footer: Avatar + Settings */}
        <div
          className={cn(
            "border-t border-sidebar-border px-2.5 py-2 flex",
            isCollapsed
              ? "flex-col items-center gap-1.5"
              : "items-center justify-between gap-1",
          )}
        >
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className={cn(
                  "flex items-center rounded-lg transition-colors hover:bg-glass-hover cursor-pointer min-w-0",
                  isCollapsed
                    ? "h-9 w-10 justify-center p-0"
                    : "flex-1 gap-2.5 px-2 py-1.5 text-xs",
                )}
              >
                <Avatar className="h-7 w-7 shrink-0">
                  <AvatarImage src={user.image || undefined} alt={user.name} />
                  <AvatarFallback className="text-[10px]">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                {!isCollapsed && (
                  <div className="flex-1 text-left min-w-0">
                    <p className="truncate font-medium text-foreground text-xs">
                      {user.name}
                    </p>
                    <p className="truncate text-[10px] text-muted-foreground">
                      {user.email}
                    </p>
                  </div>
                )}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align={isCollapsed ? "start" : "end"}
              side={isCollapsed ? "right" : "top"}
              className="w-56"
            >
              <DropdownMenuLabel>My Account</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link
                  href="/profile"
                  onClick={() => isMobile && setMobileOpen(false)}
                >
                  <User className="mr-2 h-4 w-4" />
                  Profile
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link
                  href="/settings"
                  onClick={() => isMobile && setMobileOpen(false)}
                >
                  <Settings className="mr-2 h-4 w-4" />
                  Settings
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={handleSignOut}
                className="text-destructive focus:text-destructive"
              >
                <LogOut className="mr-2 h-4 w-4" />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Link
            href="/settings"
            onClick={() => isMobile && setMobileOpen(false)}
            title="Settings"
            className={cn(
              "rounded-lg flex items-center justify-center border border-transparent hover:border-glass-border hover:bg-glass-hover transition-colors shrink-0",
              isCollapsed ? "h-8 w-10" : "h-8 w-8",
              pathname === "/settings"
                ? "text-primary bg-primary/15 border-primary/30"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Settings className="h-4 w-4" />
          </Link>
        </div>
      </>
    );
  };

  return (
    <>
      {/* Mobile Top Bar */}
      <div className="md:hidden sticky top-0 z-40 flex h-14 items-center justify-between border-b border-sidebar-border bg-sidebar/95 backdrop-blur-md px-4">
        <Link href="/dashboard" className="flex items-center gap-2.5">
          <Image
            src="/brand/logo.png"
            alt="StudySync"
            width={32}
            height={32}
            className="h-8 w-8 rounded-lg object-contain"
          />
          <span className="text-base font-bold gradient-text">StudySync</span>
        </Link>
        <button
          onClick={() => setMobileOpen(!mobileOpen)}
          className="p-2 rounded-lg border border-glass-border text-foreground hover:bg-glass-hover cursor-pointer"
          aria-label="Toggle navigation"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
              className="md:hidden fixed inset-0 z-40 bg-black/60 backdrop-blur-sm"
            />
            <motion.aside
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ duration: 0.25, ease: [0.4, 0, 0.2, 1] }}
              className="md:hidden fixed left-0 top-0 bottom-0 z-50 w-[260px] flex flex-col border-r border-sidebar-border bg-sidebar"
            >
              <div className="flex h-14 items-center justify-between border-b border-sidebar-border px-4">
                <div className="flex items-center gap-2.5">
                  <Image
                    src="/brand/logo.png"
                    alt="StudySync"
                    width={32}
                    height={32}
                    className="h-8 w-8 rounded-lg object-contain"
                  />
                  <span className="text-base font-bold gradient-text">
                    StudySync
                  </span>
                </div>
                <button
                  onClick={() => setMobileOpen(false)}
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {renderLinks(true)}
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Desktop Collapsible Sidebar (collapse toggle docked cleanly inside header — zero overlap) */}
      <motion.aside
        initial={false}
        animate={{ width: collapsed ? 68 : 244 }}
        transition={{ duration: 0.25, ease: [0.4, 0, 0.2, 1] }}
        className="hidden md:flex sticky top-0 z-40 h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar"
      >
        <div
          className={cn(
            "flex items-center border-b border-sidebar-border shrink-0",
            collapsed
              ? "flex-col justify-center gap-2 py-2.5 px-2"
              : "h-14 justify-between px-3.5",
          )}
        >
          <Link href="/dashboard" className="flex items-center gap-2.5 min-w-0">
            <Image
              src="/brand/logo.png"
              alt="StudySync"
              width={32}
              height={32}
              className="h-8 w-8 rounded-lg object-contain shrink-0"
            />
            {!collapsed && (
              <span className="text-base font-bold gradient-text whitespace-nowrap overflow-hidden">
                StudySync
              </span>
            )}
          </Link>

          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="h-7 w-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        {renderLinks(false)}
      </motion.aside>
    </>
  );
}
