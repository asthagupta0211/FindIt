"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { MapPin, MessageSquareLock, ShieldCheck, Sparkles, Camera, FileSearch, Loader2 } from "lucide-react";
import { apiFetch, getCachedData, setCachedData, type MyItemsResponse } from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";

const ROLE_LABELS = {
  student: "Student",
  college_admin: "College Admin",
  super_admin: "Developer Super Admin",
} as const;

const quickActions = [
  {
    href: "/report-found",
    title: "Report Found Item",
    description: "Upload a photo for Gemma 4 analysis and add private verification details.",
    icon: Camera,
  },
  {
    href: "/report-lost",
    title: "Report Lost Item",
    description: "Describe your missing item with or without a reference photo.",
    icon: FileSearch,
  },
  {
    href: "/matches",
    title: "View AI Matches",
    description: "See ranked same-college candidate matches and explanations.",
    icon: Sparkles,
  },
  {
    href: "/claims",
    title: "Claims & Verification",
    description: "Answer private verification questions to prove ownership.",
    icon: ShieldCheck,
  },
  {
    href: "/messages",
    title: "Secure Messages",
    description: "Coordinate safe pickup after a claim is verified.",
    icon: MessageSquareLock,
  },
];

export default function DashboardPage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const isAdmin = user?.role === "college_admin" || user?.role === "super_admin";
  const [items, setItems] = useState<MyItemsResponse | null>(null);
  const [itemsError, setItemsError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && isAdmin) {
      router.replace("/admin");
    }
  }, [loading, isAdmin, router]);

  useEffect(() => {
    if (!user || isAdmin) return;
    let active = true;
    const cached = getCachedData<MyItemsResponse>("my_items");
    if (cached) setItems(cached);
    apiFetch<MyItemsResponse>("/items/mine")
      .then((data) => {
        if (active) {
          setItems(data);
          setCachedData("my_items", data);
        }
      })
      .catch(() => {
        if (active && !cached) setItemsError("Could not load your reported items yet.");
      });
    return () => {
      active = false;
    };
  }, [user, isAdmin]);

  if (loading || isAdmin) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <div className="inline-flex items-center gap-2 text-sm text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Loading your campus workspace...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <section className="glass-card mx-auto my-10 max-w-xl rounded-2xl p-10 text-center">
        <h1 className="text-2xl font-bold text-white">Student Dashboard</h1>
        <p className="mt-2 text-sm text-zinc-400">
          Sign in with your college account to access your FindIt workspace.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link href="/login" className="btn-gradient rounded-lg px-5 py-2.5 text-sm font-semibold">
            Sign in
          </Link>
          <Link
            href="/register"
            className="btn-outline-glass rounded-lg px-5 py-2.5 text-sm font-medium"
          >
            Register
          </Link>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <section className="glass-card rounded-2xl p-6 sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="section-eyebrow">{ROLE_LABELS[user.role]}</p>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Welcome back, {user.full_name}
            </h1>
            <p className="mt-1 text-sm text-zinc-400">{user.email}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/report-found"
              className="btn-gradient rounded-xl px-4 py-2.5 text-xs font-semibold"
            >
              + Report Found
            </Link>
            <Link
              href="/report-lost"
              className="btn-outline-glass rounded-xl px-4 py-2.5 text-xs font-medium"
            >
              + Report Lost
            </Link>
          </div>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {quickActions.map(({ href, title, description, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="glass-card group flex items-start gap-4 rounded-2xl p-5 transition hover:border-white/25"
          >
            <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-zinc-200 transition group-hover:border-white/25 group-hover:bg-white/[0.08]">
              <Icon className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white">{title}</h2>
              <p className="mt-1 text-xs leading-5 text-zinc-400">{description}</p>
            </div>
          </Link>
        ))}
      </section>

      {itemsError && <p className="text-sm text-amber-300">{itemsError}</p>}

      <section className="grid gap-4 md:grid-cols-2">
        <div className="glass-card rounded-2xl p-6">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
            Your Found Reports ({items?.found_items.length ?? 0})
          </h2>
          <div className="mt-4 space-y-3">
            {items?.found_items.length ? (
              items.found_items.map((item) => (
                <div
                  key={item.id}
                  className="flex gap-3 rounded-xl border border-white/10 bg-black/30 p-3.5"
                >
                  {item.image_url && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={item.image_url}
                      alt={item.title}
                      className="h-16 w-16 shrink-0 rounded-lg object-cover bg-zinc-900"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="truncate text-sm font-semibold text-zinc-100">{item.title}</h3>
                      <span className="shrink-0 rounded-full border border-white/15 bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium capitalize text-zinc-300">
                        {item.status.replace("_", " ")}
                      </span>
                    </div>
                    <p className="mt-1 flex items-center gap-1 text-xs text-zinc-400">
                      <MapPin className="h-3 w-3" aria-hidden="true" />
                      {item.found_location}
                    </p>
                  </div>
                </div>
              ))
            ) : (
              <div className="rounded-xl border border-dashed border-white/15 p-6 text-center">
                <p className="text-xs text-zinc-400">No found items reported yet.</p>
                <Link href="/report-found" className="btn-outline-glass mt-3 inline-block rounded-lg px-3.5 py-1.5 text-xs font-medium">
                  Report a found item
                </Link>
              </div>
            )}
          </div>
        </div>

        <div className="glass-card rounded-2xl p-6">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
            Your Lost Reports ({items?.lost_items.length ?? 0})
          </h2>
          <div className="mt-4 space-y-3">
            {items?.lost_items.length ? (
              items.lost_items.map((item) => (
                <div
                  key={item.id}
                  className="flex gap-3 rounded-xl border border-white/10 bg-black/30 p-3.5"
                >
                  {item.image_url && (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={item.image_url}
                      alt={item.title}
                      className="h-16 w-16 shrink-0 rounded-lg object-cover bg-zinc-900"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="truncate text-sm font-semibold text-zinc-100">{item.title}</h3>
                      <span className="shrink-0 rounded-full border border-white/15 bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium capitalize text-zinc-300">
                        {item.status.replace("_", " ")}
                      </span>
                    </div>
                    <p className="mt-1 flex items-center gap-1 text-xs text-zinc-400">
                      <MapPin className="h-3 w-3" aria-hidden="true" />
                      {item.last_known_location}
                    </p>
                  </div>
                </div>
              ))
            ) : (
              <div className="rounded-xl border border-dashed border-white/15 p-6 text-center">
                <p className="text-xs text-zinc-400">No lost items reported yet.</p>
                <Link href="/report-lost" className="btn-outline-glass mt-3 inline-block rounded-lg px-3.5 py-1.5 text-xs font-medium">
                  Report a lost item
                </Link>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
