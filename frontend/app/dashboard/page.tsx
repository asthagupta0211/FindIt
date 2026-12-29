"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { LogOut, MapPin, PlusCircle, UserCircle2 } from "lucide-react";
import { apiFetch, type MyItemsResponse } from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";

export default function DashboardPage() {
  const { user, loading, logout } = useAuth();
  const [items, setItems] = useState<MyItemsResponse | null>(null);
  const [itemsError, setItemsError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    apiFetch<MyItemsResponse>("/items/mine")
      .then((data) => {
        if (active) setItems(data);
      })
      .catch(() => {
        if (active) setItemsError("Could not load your reported items yet.");
      });
    return () => {
      active = false;
    };
  }, [user]);

  return (
    <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        {loading ? (
          <p className="text-sm text-slate-500">Checking session…</p>
        ) : user ? (
          <div className="space-y-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <UserCircle2 className="h-10 w-10 text-brand-600" aria-hidden="true" />
                <div>
                  <h1 className="text-2xl font-bold text-slate-900">
                    Welcome, {user.full_name}
                  </h1>
                  <p className="text-sm text-slate-600">
                    {user.email} · Role:{" "}
                    <span className="font-medium capitalize">
                      {user.role.replace("_", " ")}
                    </span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={logout}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sign out
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Link
                href="/report-found"
                className="flex items-start gap-3 rounded-xl border border-slate-200 p-5 transition hover:border-brand-300 hover:bg-brand-50/40"
              >
                <PlusCircle className="mt-0.5 h-5 w-5 text-brand-600" aria-hidden="true" />
                <div>
                  <h2 className="font-semibold text-slate-900">Report Found Item</h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Upload photo &amp; private verification details.
                  </p>
                </div>
              </Link>
              <Link
                href="/report-lost"
                className="flex items-start gap-3 rounded-xl border border-slate-200 p-5 transition hover:border-brand-300 hover:bg-brand-50/40"
              >
                <PlusCircle className="mt-0.5 h-5 w-5 text-brand-600" aria-hidden="true" />
                <div>
                  <h2 className="font-semibold text-slate-900">Report Lost Item</h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Submit a description or optional reference photo.
                  </p>
                </div>
              </Link>
              <Link
                href="/matches"
                className="rounded-xl border border-slate-200 p-5 transition hover:border-brand-300 hover:bg-brand-50/40"
              >
                <h2 className="font-semibold text-slate-900">View Matches</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Phase 4: Review ranked candidate matches for your campus.
                </p>
              </Link>
            </div>

            {itemsError && (
              <p className="text-sm text-amber-700">{itemsError}</p>
            )}

            <div className="grid gap-6 md:grid-cols-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Your found reports ({items?.found_items.length ?? 0})
                </h2>
                <div className="mt-3 space-y-3">
                  {items?.found_items.length ? (
                    items.found_items.map((item) => (
                      <div
                        key={item.id}
                        className="flex gap-3 rounded-xl border border-slate-200 p-3.5"
                      >
                        {item.image_url && (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={item.image_url}
                            alt={item.title}
                            className="h-16 w-16 shrink-0 rounded-lg object-cover bg-slate-100"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="truncate text-sm font-semibold text-slate-900">
                              {item.title}
                            </h3>
                            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-700">
                              {item.status.replace("_", " ")}
                            </span>
                          </div>
                          <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                            <MapPin className="h-3 w-3" aria-hidden="true" />
                            {item.found_location}
                          </p>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-500">
                      No found items reported yet.
                    </p>
                  )}
                </div>
              </div>

              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Your lost reports ({items?.lost_items.length ?? 0})
                </h2>
                <div className="mt-3 space-y-3">
                  {items?.lost_items.length ? (
                    items.lost_items.map((item) => (
                      <div
                        key={item.id}
                        className="flex gap-3 rounded-xl border border-slate-200 p-3.5"
                      >
                        {item.image_url && (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={item.image_url}
                            alt={item.title}
                            className="h-16 w-16 shrink-0 rounded-lg object-cover bg-slate-100"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="truncate text-sm font-semibold text-slate-900">
                              {item.title}
                            </h3>
                            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-700">
                              {item.status.replace("_", " ")}
                            </span>
                          </div>
                          <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                            <MapPin className="h-3 w-3" aria-hidden="true" />
                            {item.last_known_location}
                          </p>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-500">
                      No lost items reported yet.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="text-center">
            <h1 className="text-2xl font-bold text-slate-900">Student Dashboard</h1>
            <p className="mt-2 text-sm text-slate-600">
              Sign in with your college account to access your FindIt workspace.
            </p>
            <div className="mt-6 flex justify-center gap-3">
              <Link
                href="/login"
                className="rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"
              >
                Sign in
              </Link>
              <Link
                href="/register"
                className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Register
              </Link>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
