"use client";

import React, { useEffect, useState, Suspense } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { PUBLIC_ROUTES, routePermission } from "@/lib/access";
import Sidebar from "@/components/Sidebar";
import Header from "@/components/Header";
import PageTransition from "@/components/PageTransition";
import { cn } from "@/lib/utils";
import Spinner from "@/components/ui/Spinner";
import OmniLogo from "@/components/ui/OmniLogo";
import NavigationProgress from "@/components/ui/NavigationProgress";
import GlobalJobIndicator from "@/components/ui/GlobalJobIndicator";

const NoAccess = () => (
  <div className="py-20 text-center space-y-1">
    <p className="text-sm font-bold">You don&apos;t have access to this page.</p>
    <p className="text-xs text-zinc-500">Ask the admin to enable it for your account.</p>
  </div>
);

export default function AuthGuard({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated, loading, can, signOut } = useAuth();
  const pathname = usePathname() || "/";
  const router = useRouter();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        return localStorage.getItem("omnistudio_sidebar_collapsed") === "true";
      } catch {}
    }
    return false;
  });

  const isPublicRoute = PUBLIC_ROUTES.includes(pathname);
  const hasStudio = can("studio.*");
  const sendToHub = isAuthenticated && pathname === "/" && !hasStudio;

  useEffect(() => {
    if (loading) return;
    if (!isAuthenticated && !isPublicRoute) router.replace("/login");
    else if (sendToHub) router.replace("/social");
  }, [loading, isAuthenticated, isPublicRoute, sendToHub, router]);

  useEffect(() => {
    const handleCollapse = () => setIsSidebarCollapsed(true);
    const handleExpand = () => setIsSidebarCollapsed(false);
    const handleToggle = () => setIsSidebarCollapsed((prev: boolean) => !prev);
    window.addEventListener("omnistudio:collapse-sidebar", handleCollapse);
    window.addEventListener("omnistudio:expand-sidebar", handleExpand);
    window.addEventListener("omnistudio:toggle-sidebar", handleToggle);
    return () => {
      window.removeEventListener("omnistudio:collapse-sidebar", handleCollapse);
      window.removeEventListener("omnistudio:expand-sidebar", handleExpand);
      window.removeEventListener("omnistudio:toggle-sidebar", handleToggle);
    };
  }, []);

  if (isPublicRoute) {
    return <main className="min-h-screen w-full bg-[var(--bg-primary)]">{children}</main>;
  }

  if (loading || !isAuthenticated || sendToHub) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-[var(--bg-primary)]">
        <Spinner size="md" variant="emerald" />
      </div>
    );
  }

  const content = can(routePermission(pathname)) ? children : <NoAccess />;

  // Social-only members get a simple shell without any studio navigation.
  if (!hasStudio) {
    return (
      <div className="min-h-screen w-full bg-[var(--bg-primary)]">
        <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-zinc-200 dark:border-white/10">
          <Link href="/social" className="flex items-center gap-2 text-sm font-extrabold">
            <OmniLogo size={24} /> OmniStudio
          </Link>
          <nav className="flex items-center gap-4 text-xs font-bold">
            {can("social.publish") && <Link href="/social">Social Hub</Link>}
            {can("tools.editor") && <Link href="/editor">Editor</Link>}
            {can("social.analytics") && <Link href="/insights">Analysis</Link>}
            <Link href="/account">{user?.name}</Link>
            <button type="button" className="text-rose-500 cursor-pointer" onClick={signOut}>Sign out</button>
          </nav>
        </header>
        <main className="px-4 sm:px-8 py-6">{content}</main>
      </div>
    );
  }

  const isStudioRoute = pathname === "/video" || pathname === "/image" || pathname === "/studio" || pathname === "/publish";

  return (
    <>
      <Suspense fallback={null}>
        <NavigationProgress />
      </Suspense>
      <Sidebar />
      <div className={cn(
        isSidebarCollapsed ? "lg:ml-16 ml-0" : "lg:ml-64 ml-0",
        "flex flex-col bg-[var(--bg-primary)] text-zinc-900 dark:text-zinc-100 transition-all duration-300 max-w-full",
        pathname === "/video" ? "h-screen h-[100dvh] overflow-hidden" : "overflow-x-clip min-h-screen"
      )}>
        <div className={cn(
          "sticky top-0 z-[1000] w-full px-3 sm:px-6 bg-[var(--bg-primary)]/85 backdrop-blur-xl border-b border-transparent transition-all flex-shrink-0",
          isStudioRoute ? "py-1" : "py-2"
        )}>
          <Header />
        </div>
        <main className={cn(
          "flex-1 w-full min-h-0 flex flex-col",
          pathname === "/video" ? "overflow-hidden" : "overflow-x-clip",
          isStudioRoute
            ? "p-0"
            : isSidebarCollapsed
            ? "px-3 sm:px-6 py-4 max-w-[1700px] mx-auto"
            : "px-4 sm:px-8 py-4 max-w-7xl mx-auto"
        )}>
          <PageTransition className={pathname === "/video" ? "h-full flex-1 flex flex-col min-h-0 overflow-hidden" : undefined}>{content}</PageTransition>
        </main>
      </div>
      <GlobalJobIndicator />
    </>
  );
}
