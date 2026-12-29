"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Camera,
  FileSearch,
  Loader2,
  MapPin,
  MessageSquareLock,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { apiFetch, type FoundItem, type LostItem, type MyItemsResponse } from "@/lib/api";
import { CampusHeatmap } from "@/components/campus-zone-map";
import { useAuth } from "@/hooks/use-auth";

const ROLE_LABELS = {
  student: "Student",
  college_admin: "College Administrator",
  super_admin: "Platform Super Administrator",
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
  const { user, loading } = useAuth();
  const [items, setItems] = useState<MyItemsResponse | null>(null);
  const [campusFound, setCampusFound] = useState<FoundItem[]>([]);
  const [campusLost, setCampusLost] = useState<LostItem[]>([]);
  const [itemsError, setItemsError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    Promise.all([
      apiFetch<MyItemsResponse>("/items/mine"),
      apiFetch<FoundItem[]>("/items/found?limit=100").catch(() => []),
      apiFetch<LostItem[]>("/items/lost?limit=100").catch(() => []),
    ])
      .then(([mine, foundList, lostList]) => {
        if (!active) return;
        setItems(mine);
        setCampusFound(foundList);
        setCampusLost(lostList);
      })
      .catch(() => {
        if (active) setItemsError("Could not load your reported items yet.");
      });
    return () => {
      active = false;
    };
  }, [user]);

  if (loading) {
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
      <section className="glass-card rounded-2xl p-6 sm:p-8">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              {ROLE_LABELS[user.role]}
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Welcome, {user.full_name}
            </h1>
            <p className="mt-1 text-sm text-zinc-400">{user.email}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/report-found"
              className="btn-gradient rounded-lg px-4 py-2 text-xs font-semibold"
            >
              Report Found
            </Link>
            <Link
              href="/report-lost"
              className="btn-outline-glass rounded-lg px-4 py-2 text-xs font-medium"
            >
              Report Lost
            </Link>
          </div>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {quickActions.map(({ href, title, description, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="glass-card rounded-xl p-5 transition hover:border-white/25"
          >
            <div className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-zinc-900 text-zinc-200">
              <Icon className="h-4 w-4" aria-hidden="true" />
            </div>
            <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>
            <p className="mt-1 text-xs leading-5 text-zinc-400">{description}</p>
          </Link>
        ))}
      </section>

      {itemsError && <p className="text-sm text-amber-300">{itemsError}</p>}

      <CampusHeatmap
        foundLocations={campusFound.map((f) => f.found_location)}
        lostLocations={campusLost.map((l) => l.last_known_location)}
      />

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
              <p className="rounded-xl border border-dashed border-white/15 p-4 text-xs text-zinc-500">
                No found items reported yet.
              </p>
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
              <p className="rounded-xl border border-dashed border-white/15 p-4 text-xs text-zinc-500">
                No lost items reported yet.
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
