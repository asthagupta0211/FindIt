"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, LogOut, Menu, SearchCheck, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { apiFetch, prefetchCachedEndpoint, type NotificationItem } from "@/lib/api";

const PREFETCH_MAP: Record<string, { path: string; cacheKey: string }> = {
  "/dashboard": { path: "/items/mine", cacheKey: "my_items" },
  "/matches": { path: "/matches/my", cacheKey: "my_matches" },
  "/claims": { path: "/claims/my", cacheKey: "my_claims" },
  "/messages": { path: "/notifications/conversations", cacheKey: "convs" },
  "/admin": { path: "/admin/bootstrap", cacheKey: "admin_bootstrap" },
};

const studentNavLinks = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/report-found", label: "Found" },
  { href: "/report-lost", label: "Lost" },
  { href: "/matches", label: "Matches" },
  { href: "/claims", label: "Claims" },
  { href: "/messages", label: "Messages" },
];

const adminNavLinks = [
  { href: "/admin", label: "Admin Console" },
];

const ROLE_LABELS = {
  student: "Student",
  college_admin: "College Admin",
  super_admin: "Developer Super Admin",
} as const;

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const isAdmin = user?.role === "college_admin" || user?.role === "super_admin";
  const allNavLinks = useMemo(() => {
    if (!user) return [];
    return isAdmin ? adminNavLinks : studentNavLinks;
  }, [user, isAdmin]);
  const homeHref = !user ? "/" : isAdmin ? "/admin" : "/dashboard";

  useEffect(() => {
    if (!user || isAdmin) {
      setUnreadCount(0);
      return;
    }
    let active = true;
    const poll = () => {
      if (document.visibilityState !== "visible") return;
      apiFetch<NotificationItem[]>("/notifications")
        .then((list) => {
          if (active) setUnreadCount(list.filter((n) => !n.is_read).length);
        })
        .catch(() => {
          // ignore background badge errors
        });
    };
    poll();
    const timer = setInterval(poll, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [user, isAdmin]);

  const navRef = useRef<HTMLElement>(null);
  const linkRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const [indicator, setIndicator] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const activeHref = useMemo(() => {
    const match = allNavLinks.find(
      (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
    );
    return match?.href ?? null;
  }, [pathname, allNavLinks]);

  useLayoutEffect(() => {
    function updateIndicator() {
      const navEl = navRef.current;
      if (!navEl || !activeHref) {
        setIndicator((prev) => ({ ...prev, ready: false }));
        return;
      }
      const activeEl = linkRefs.current[activeHref];
      if (!activeEl) {
        setIndicator((prev) => ({ ...prev, ready: false }));
        return;
      }
      setIndicator({
        left: activeEl.offsetLeft,
        width: activeEl.offsetWidth,
        ready: true,
      });
    }

    updateIndicator();
    window.addEventListener("resize", updateIndicator, { passive: true });
    return () => window.removeEventListener("resize", updateIndicator);
  }, [activeHref, allNavLinks]);

  function handleLogout() {
    logout();
    setMenuOpen(false);
    router.push("/");
  }

  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#09090b]/85 backdrop-blur-xl">
      <div className="mx-auto flex h-16 w-full max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-8 lg:px-12">
        <Link href={homeHref} className="flex items-center gap-2.5 font-semibold tracking-tight text-white">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-gradient-to-b from-zinc-200 to-zinc-400 text-zinc-950 shadow-sm">
            <SearchCheck className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="text-[17px] tracking-tight">FindIt</span>
        </Link>

        {allNavLinks.length > 0 && (
          <nav
            ref={navRef}
            aria-label="Primary navigation"
            className="relative hidden items-center gap-1 rounded-full border border-white/[0.07] bg-white/[0.025] p-1 md:flex"
          >
            {/* Smooth sliding silver glass pill + glowing bottom bar */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1 bottom-1 rounded-full border border-white/[0.14] bg-white/[0.09] shadow-[0_0_20px_rgba(255,255,255,0.06)] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{
                left: indicator.left,
                width: indicator.width,
                opacity: indicator.ready ? 1 : 0,
              }}
            >
              <span className="absolute -bottom-[5px] left-1/2 h-[2px] w-3/4 -translate-x-1/2 rounded-full bg-gradient-to-r from-transparent via-white to-transparent shadow-[0_0_10px_rgba(255,255,255,0.85)]" />
            </span>

            {allNavLinks.map((item) => {
              const isActive = activeHref === item.href;
              const prefetch = PREFETCH_MAP[item.href];
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  ref={(el) => {
                    linkRefs.current[item.href] = el;
                  }}
                  onMouseEnter={() => {
                    if (prefetch) prefetchCachedEndpoint(prefetch.path, prefetch.cacheKey);
                  }}
                  onFocus={() => {
                    if (prefetch) prefetchCachedEndpoint(prefetch.path, prefetch.cacheKey);
                  }}
                  aria-current={isActive ? "page" : undefined}
                  className={`relative z-10 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors duration-200 ${
                    isActive ? "text-white" : "text-zinc-400 hover:text-zinc-100"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        )}

        <div className="hidden items-center gap-2.5 md:flex">
          {loading ? (
            <span className="text-xs text-zinc-500">Loading...</span>
          ) : user ? (
            <>
              {!isAdmin && (
                <Link
                  href="/messages"
                  className="btn-outline-glass relative inline-flex h-9 w-9 items-center justify-center rounded-lg"
                  aria-label="Notifications and Messages"
                >
                  <Bell className="h-4 w-4" aria-hidden="true" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-white px-1 text-[10px] font-bold text-zinc-950 shadow">
                      {unreadCount > 9 ? "9+" : unreadCount}
                    </span>
                  )}
                </Link>
              )}
              <div className="mr-1 text-right">
                <p className="text-xs font-semibold leading-tight text-zinc-100">{user.full_name}</p>
                <p className="text-[11px] text-zinc-500">{ROLE_LABELS[user.role]}</p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="btn-outline-glass inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Log out
              </button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="btn-outline-glass rounded-lg px-3.5 py-1.5 text-sm font-medium"
              >
                Log in
              </Link>
              <Link
                href="/register"
                className="btn-gradient rounded-lg px-4 py-1.5 text-sm font-semibold"
              >
                Register
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          className="btn-outline-glass inline-flex items-center justify-center rounded-lg p-2 md:hidden"
          aria-label="Toggle navigation menu"
          aria-expanded={menuOpen}
        >
          {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {menuOpen && (
        <div className="border-t border-white/[0.07] bg-[#0e0e11]/95 px-4 py-4 backdrop-blur-xl md:hidden">
          <nav className="flex flex-col gap-1.5">
            {allNavLinks.map((item) => {
              const isActive = activeHref === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                  aria-current={isActive ? "page" : undefined}
                  className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${
                    isActive
                      ? "border border-white/15 bg-white/[0.08] text-white"
                      : "text-zinc-400 hover:bg-white/[0.04] hover:text-white"
                  }`}
                >
                  <span>{item.label}</span>
                  {isActive && (
                    <span className="h-1.5 w-1.5 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.9)]" />
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="mt-4 flex flex-col gap-2 border-t border-white/[0.07] pt-4">
            {user ? (
              <>
                <div className="text-xs">
                  <p className="font-semibold text-white">{user.full_name}</p>
                  <p className="text-zinc-500">{ROLE_LABELS[user.role]}</p>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="btn-outline-glass mt-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Log out
                </button>
              </>
            ) : (
              <div className="flex gap-2">
                <Link
                  href="/login"
                  onClick={() => setMenuOpen(false)}
                  className="btn-outline-glass flex-1 rounded-lg px-3 py-2 text-center text-sm font-medium"
                >
                  Log in
                </Link>
                <Link
                  href="/register"
                  onClick={() => setMenuOpen(false)}
                  className="btn-gradient flex-1 rounded-lg px-3 py-2 text-center text-sm font-semibold"
                >
                  Register
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
