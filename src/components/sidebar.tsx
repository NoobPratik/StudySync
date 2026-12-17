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
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { signOut } from "@/lib/auth-client";
import { useAiStatus } from "@/hooks/use-ai-status";
import { useThemeCustomizer } from "@/components/theme-customizer";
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
  const { setDrawerOpen } = useThemeCustomizer();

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

  const openCommandPalette = () => {
    window.dispatchEvent(new CustomEvent("studysync:open-command"));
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
        {/* Active Term + Command Search */}
        <div
          className={cn(
            "pt-2.5 pb-1.5 space-y-1.5",
            isCollapsed ? "px-2 flex flex-col items-center" : "px-3",
          )}
        >
          {isCollapsed ? (
            <>
              <button
                type="button"
                onClick={openCommandPalette}
                title="Command Palette (Ctrl+K)"
                className="flex h-9 w-10 items-center justify-center rounded-xl border border-glass-border bg-card/70 text-muted-foreground hover:text-foreground hover:border-primary/40 transition-colors cursor-pointer"
              >
                <Search className="h-4 w-4" />
              </button>
              <Link
                href="/semesters"
                title={
                  activeTermName
                    ? `${activeTermName} · Semesters & Packs`
                    : "Semesters & Packs"
                }
                className={cn(
                  "flex h-9 w-10 items-center justify-center rounded-xl border transition-colors",
                  pathname.startsWith("/semesters")
                    ? "border-primary/50 bg-primary/15 text-primary"
                    : "border-glass-border bg-card/70 text-muted-foreground hover:text-foreground hover:border-primary/40",
                )}
              >
                <Layers className="h-4 w-4 shrink-0" />
              </Link>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={openCommandPalette}
                className="w-full flex items-center justify-between gap-2 rounded-xl border border-glass-border bg-card/60 px-2.5 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:border-primary/40 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Search className="h-3.5 w-3.5 text-primary" />
                  <span>Quick Jump</span>
                </span>
                <kbd className="rounded border border-border bg-muted/70 px-1.5 py-0.5 font-mono text-[10px]">
                  ⌘K
                </kbd>
              </button>

              <Link
                href="/semesters"
                onClick={() => isMobile && setMobileOpen(false)}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-[11px] transition-colors",
                  pathname.startsWith("/semesters")
                    ? "border-primary/45 bg-primary/15 text-foreground"
                    : "border-glass-border bg-card/40 hover:border-primary/40 hover:bg-card/80",
                )}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <Layers className="h-3.5 w-3.5 text-primary shrink-0" />
                  <span className="truncate font-medium text-foreground">
                    {activeTermName || "Semesters"}
                  </span>
                </div>
                <span className="text-[10px] font-mono text-primary shrink-0">
                  Term
                </span>
              </Link>
            </>
          )}
        </div>

        {/* Navigation Groups */}
        <nav
          className={cn(
            "flex-1 overflow-y-auto py-1.5",
            isCollapsed ? "px-2 space-y-1.5" : "px-2.5 space-y-1",
          )}
        >
          {visibleGroups.map((group, gIdx) => (
            <div key={group.key}>
              {gIdx > 0 && (
                <div className="border-t border-border/60 mx-2 my-1.5" />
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
                        "group relative flex items-center rounded-xl text-[13px] font-medium transition-colors duration-150",
                        isCollapsed
                          ? "mx-auto h-9 w-10 justify-center px-0"
                          : "gap-2.5 px-2.5 py-2",
                        isActive
                          ? "bg-primary/15 text-foreground shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--ss-primary)_35%,transparent)]"
                          : "text-sidebar-foreground hover:bg-glass-hover hover:text-foreground",
                      )}
                    >
                      {isActive && !isCollapsed && (
                        <motion.div
                          layoutId={
                            isMobile ? "mobile-sidebar-active" : "sidebar-active"
                          }
                          className="absolute left-0 top-1/2 -translate-y-1/2 h-4 w-1 rounded-r-full bg-primary shadow-[0_0_10px_var(--ss-glow)]"
                          transition={{ type: "spring", bounce: 0.2, duration: 0.5 }}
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

        {/* Footer: Account + Appearance Studio + Settings */}
        <div
          className={cn(
            "border-t border-sidebar-border px-2.5 py-2.5 flex",
            isCollapsed
              ? "flex-col items-center gap-1.5"
              : "items-center justify-between gap-1",
          )}
        >
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className={cn(
                  "flex items-center rounded-xl transition-colors hover:bg-glass-hover cursor-pointer min-w-0",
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
              <DropdownMenuItem onClick={() => setDrawerOpen(true)}>
                <SlidersHorizontal className="mr-2 h-4 w-4 text-primary" />
                Appearance Studio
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

          <button
            type="button"
            onClick={() => {
              if (isMobile) setMobileOpen(false);
              setDrawerOpen(true);
            }}
            title="Appearance Studio"
            aria-label="Open Appearance Studio"
            className={cn(
              "rounded-xl flex items-center justify-center border border-transparent hover:border-glass-border hover:bg-glass-hover text-primary transition-colors shrink-0 cursor-pointer",
              isCollapsed ? "h-8 w-10" : "h-8 w-8",
            )}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>

          <Link
            href="/settings"
            onClick={() => isMobile && setMobileOpen(false)}
            title="Settings"
            className={cn(
              "rounded-xl flex items-center justify-center border border-transparent hover:border-glass-border hover:bg-glass-hover transition-colors shrink-0",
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
      <div className="app-shell-mobile-bar md:hidden sticky top-0 z-40 flex h-14 items-center justify-between border-b border-sidebar-border bg-sidebar/90 backdrop-blur-xl px-4">
        <Link href="/dashboard" className="flex items-center gap-2.5">
          <Image
            src="/brand/logo.png"
            alt="StudySync"
            width={30}
            height={30}
            className="h-7.5 w-7.5 rounded-lg object-contain"
          />
          <span className="font-display text-base font-bold text-foreground">
            StudySync
          </span>
        </Link>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="p-2 rounded-xl border border-glass-border text-primary hover:bg-glass-hover cursor-pointer"
            aria-label="Appearance Studio"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(!mobileOpen)}
            className="p-2 rounded-xl border border-glass-border text-foreground hover:bg-glass-hover cursor-pointer"
            aria-label="Toggle navigation"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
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
              className="md:hidden fixed left-0 top-0 bottom-0 z-50 w-[264px] flex flex-col border-r border-sidebar-border bg-sidebar"
            >
              <div className="flex h-14 items-center justify-between border-b border-sidebar-border px-4">
                <div className="flex items-center gap-2.5">
                  <Image
                    src="/brand/logo.png"
                    alt="StudySync"
                    width={30}
                    height={30}
                    className="h-7.5 w-7.5 rounded-lg object-contain"
                  />
                  <span className="font-display text-base font-bold text-foreground">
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

      {/* Desktop Collapsible Sidebar */}
      <motion.aside
        initial={false}
        animate={{ width: collapsed ? 70 : 248 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="app-shell-sidebar hidden md:flex sticky top-0 z-40 h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar/95 backdrop-blur-xl"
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
            <div className="h-8 w-8 rounded-xl border border-primary/35 bg-primary/15 flex items-center justify-center shrink-0">
              <Image
                src="/brand/logo.png"
                alt="StudySync"
                width={22}
                height={22}
                className="h-5.5 w-5.5 rounded-md object-contain"
              />
            </div>
            {!collapsed && (
              <span className="font-display text-base font-bold text-foreground whitespace-nowrap overflow-hidden">
                StudySync
              </span>
            )}
          </Link>

          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="h-7 w-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-glass-hover transition-colors cursor-pointer shrink-0"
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
