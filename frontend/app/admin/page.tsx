"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Building2,
  CheckCircle2,
  ClipboardList,
  Eye,
  EyeOff,
  Loader2,
  Package,
  RefreshCw,
  Search,
  Shield,
  Users,
  XCircle,
} from "lucide-react";
import {
  apiFetch,
  ApiError,
  getCachedData,
  setCachedData,
  type AdminBootstrapResponse,
  type AdminItemModerationRow,
  type AdminOverviewStats,
  type AdminUserItem,
  type AuditLogItem,
  type ClaimReviewItem,
  type CollegeAdminRecord,
} from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";

type AdminTab = "claims" | "users" | "items" | "colleges" | "logs";

const ROLE_LABELS = {
  student: "Student",
  college_admin: "College Admin",
  super_admin: "Developer Super Admin",
} as const;

const MODERATION_STATUSES = [
  "open",
  "matched",
  "claim_pending",
  "returned",
  "closed",
  "removed",
] as const;

export default function AdminPage() {
  const { user, loading: authLoading } = useAuth();
  const isAdmin = user?.role === "college_admin" || user?.role === "super_admin";
  const isSuperAdmin = user?.role === "super_admin";

  const [tab, setTab] = useState<AdminTab>("claims");
  const [stats, setStats] = useState<AdminOverviewStats | null>(null);
  const [queue, setQueue] = useState<ClaimReviewItem[]>([]);
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [items, setItems] = useState<AdminItemModerationRow[]>([]);
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [colleges, setColleges] = useState<CollegeAdminRecord[]>([]);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [collegeName, setCollegeName] = useState("");
  const [collegeSlug, setCollegeSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [collegeDomain, setCollegeDomain] = useState("");
  const [collegeCity, setCollegeCity] = useState("");
  const [adminName, setAdminName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [creatingCollege, setCreatingCollege] = useState(false);
  const [userSearch, setUserSearch] = useState("");
  const [itemSearch, setItemSearch] = useState("");

  const applyBootstrap = useCallback((data: AdminBootstrapResponse) => {
    setStats(data.stats);
    setQueue(data.queue);
    setUsers(data.users);
    setItems(data.items);
    setLogs(data.logs);
    if (isSuperAdmin) setColleges(data.colleges);
  }, [isSuperAdmin]);

  const loadAdminData = useCallback(async (forceSpinner = false) => {
    const cached = getCachedData<AdminBootstrapResponse>("admin_bootstrap");
    if (cached && !forceSpinner) {
      applyBootstrap(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const data = await apiFetch<AdminBootstrapResponse>("/admin/bootstrap");
      applyBootstrap(data);
      setCachedData("admin_bootstrap", data);
    } catch (err) {
      if (!cached) {
        setError(
          err instanceof ApiError
            ? err.message
            : "Could not load admin dashboard. Check backend permissions."
        );
      }
    } finally {
      setLoading(false);
    }
  }, [applyBootstrap]);

  useEffect(() => {
    if (isAdmin) loadAdminData();
    else if (!authLoading) setLoading(false);
  }, [isAdmin, authLoading, loadAdminData]);

  async function decideClaim(claimId: string, decision: "approved" | "rejected") {
    setError(null);
    setNotice(null);
    setBusyId(claimId);
    const prevQueue = queue;
    setQueue((curr) => curr.filter((c) => c.id !== claimId));
    try {
      await apiFetch(`/admin/claims/${claimId}/decision`, {
        method: "POST",
        body: JSON.stringify({
          decision,
          review_notes: reviewNotes[claimId]?.trim() || null,
        }),
      });
      setReviewNotes((prev) => {
        const next = { ...prev };
        delete next[claimId];
        return next;
      });
      setNotice(`Claim ${decision} and recorded in audit log.`);
      void loadAdminData();
    } catch (err) {
      setQueue(prevQueue);
      setError(err instanceof ApiError ? err.message : "Could not update claim.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRoleChange(
    targetUser: AdminUserItem,
    nextRole: "student" | "college_admin" | "super_admin",
    nextCollegeId?: string | null
  ) {
    setError(null);
    setNotice(null);
    setBusyId(targetUser.id);
    const resolvedCollegeId =
      nextCollegeId !== undefined ? nextCollegeId : (targetUser.college_id ?? null);
    const prevUsers = users;
    setUsers((curr) =>
      curr.map((u) =>
        u.id === targetUser.id
          ? {
              ...u,
              role: nextRole,
              college_id: resolvedCollegeId,
              college_name:
                colleges.find((c) => c.id === resolvedCollegeId)?.name ?? u.college_name,
            }
          : u
      )
    );
    try {
      await apiFetch(`/admin/users/${targetUser.id}/role`, {
        method: "PATCH",
        body: JSON.stringify({
          role: nextRole,
          college_id: resolvedCollegeId,
        }),
      });
      setNotice(`Updated permissions for ${targetUser.full_name}.`);
      void loadAdminData();
    } catch (err) {
      setUsers(prevUsers);
      setError(err instanceof ApiError ? err.message : "Could not update user role.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleSuspend(targetUser: AdminUserItem) {
    setError(null);
    setNotice(null);
    setBusyId(targetUser.id);
    const nextSuspended = !targetUser.is_suspended;
    const prevUsers = users;
    setUsers((curr) =>
      curr.map((u) => (u.id === targetUser.id ? { ...u, is_suspended: nextSuspended } : u))
    );
    try {
      await apiFetch(`/admin/users/${targetUser.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ is_suspended: nextSuspended }),
      });
      setNotice(
        `${targetUser.full_name} ${nextSuspended ? "suspended" : "reactivated"}.`
      );
      void loadAdminData();
    } catch (err) {
      setUsers(prevUsers);
      setError(err instanceof ApiError ? err.message : "Could not update user status.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleItemStatus(item: AdminItemModerationRow, nextStatus: string) {
    setError(null);
    setNotice(null);
    setBusyId(`${item.kind}:${item.id}`);
    const prevItems = items;
    setItems((curr) =>
      curr.map((x) =>
        x.kind === item.kind && x.id === item.id ? { ...x, status: nextStatus } : x
      )
    );
    try {
      await apiFetch(`/admin/items/${item.kind}/${item.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setNotice(`Updated "${item.title}" to ${nextStatus.replace("_", " ")}.`);
      void loadAdminData();
    } catch (err) {
      setItems(prevItems);
      setError(err instanceof ApiError ? err.message : "Could not update item status.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreateCollege(e: React.FormEvent) {
    e.preventDefault();
    setCreatingCollege(true);
    setError(null);
    setNotice(null);
    try {
      const created = await apiFetch<CollegeAdminRecord>("/admin/colleges", {
        method: "POST",
        body: JSON.stringify({
          name: collegeName.trim(),
          slug: collegeSlug.trim().toLowerCase(),
          domain: collegeDomain.trim() || null,
          city: collegeCity.trim() || null,
          admin_name: adminName.trim() || null,
          admin_email: adminEmail.trim() || null,
          admin_password: adminPassword || null,
        }),
      });
      setCollegeName("");
      setCollegeSlug("");
      setSlugEdited(false);
      setCollegeDomain("");
      setCollegeCity("");
      setAdminName("");
      setAdminEmail("");
      setAdminPassword("");
      setNotice(
        created.admin_created && created.admin_email
          ? `Registered "${created.name}" and created College Admin login (${created.admin_email}).`
          : `Registered "${created.name}".`
      );
      await loadAdminData(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not register college.");
    } finally {
      setCreatingCollege(false);
    }
  }

  async function toggleCollege(collegeId: string, nextActive: boolean) {
    setError(null);
    const prev = colleges;
    setColleges((curr) =>
      curr.map((c) => (c.id === collegeId ? { ...c, is_active: nextActive } : c))
    );
    try {
      await apiFetch(`/admin/colleges/${collegeId}/status?is_active=${nextActive}`, {
        method: "PATCH",
      });
      void loadAdminData();
    } catch (err) {
      setColleges(prev);
      setError(err instanceof ApiError ? err.message : "Could not update college.");
    }
  }

  if (!authLoading && (!user || !isAdmin)) {
    return (
      <section className="glass-card mx-auto my-12 max-w-xl rounded-2xl p-10 text-center">
        <Shield className="mx-auto h-10 w-10 text-zinc-600" />
        <h1 className="mt-4 text-2xl font-bold text-white">Administrator access required</h1>
        <p className="mt-2 text-sm text-zinc-400">
          This dashboard is restricted to college administrators and platform super administrators.
        </p>
        <Link href="/dashboard" className="btn-gradient mt-6 inline-block rounded-lg px-5 py-2.5 text-sm font-semibold">
          Back to dashboard
        </Link>
      </section>
    );
  }

  const tabs: { id: AdminTab; label: string; count?: number; icon: typeof Shield }[] = [
    { id: "claims", label: "Claims Queue", count: queue.length, icon: Shield },
    { id: "users", label: "Users & Roles", count: users.length, icon: Users },
    { id: "items", label: "Listings", count: items.length, icon: Package },
    ...(isSuperAdmin
      ? [{ id: "colleges" as AdminTab, label: "Colleges", count: colleges.length, icon: Building2 }]
      : []),
    { id: "logs", label: "Audit Logs", count: logs.length, icon: ClipboardList },
  ];

  const analytics = useMemo(() => {
    const recoveryRate = stats && stats.found_items_count > 0
      ? Math.round((stats.returned_items_count / stats.found_items_count) * 100)
      : 0;
    const catCounts = new Map<string, number>();
    const locCounts = new Map<string, number>();
    for (const item of items) {
      const cat = (item.category || "unknown").replace("_", " ");
      catCounts.set(cat, (catCounts.get(cat) ?? 0) + 1);
      const loc = (item.location || "").trim();
      if (loc) locCounts.set(loc, (locCounts.get(loc) ?? 0) + 1);
    }
    const topCategories = Array.from(catCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
    const topLocations = Array.from(locCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
    return {
      recoveryRate,
      topCategories,
      topLocations,
      maxCat: topCategories[0]?.[1] ?? 1,
      maxLoc: topLocations[0]?.[1] ?? 1,
    };
  }, [stats, items]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 text-xs font-semibold text-zinc-200">
            <Shield className="h-3.5 w-3.5" />
            {isSuperAdmin ? "Developer Super Admin" : "College Admin"}
          </span>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Administration Console
          </h1>
        </div>
        <button
          type="button"
          onClick={() => loadAdminData(true)}
          disabled={loading}
          className="btn-outline-glass inline-flex items-center gap-1.5 self-start rounded-lg px-3.5 py-2 text-xs font-medium sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {notice && (
        <div role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      {stats && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {[
              { label: "Users", value: stats.users_count },
              { label: "Lost items", value: stats.lost_items_count },
              { label: "Found items", value: stats.found_items_count },
              { label: "Claims to review", value: stats.claims_under_review_count },
              { label: "Items returned", value: stats.returned_items_count },
            ].map((metric) => (
              <div key={metric.label} className="glass-card rounded-xl p-5">
                <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                  {metric.label}
                </p>
                <p className="mt-2 text-2xl font-bold text-white">{metric.value}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div className="glass-card rounded-xl p-5">
              <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Recovery rate
              </p>
              <div className="mt-2 flex items-end justify-between">
                <p className="text-2xl font-bold text-white">{analytics.recoveryRate}%</p>
                <p className="text-xs text-zinc-400">
                  {stats.returned_items_count} of {stats.found_items_count} found
                </p>
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-emerald-200 transition-all"
                  style={{ width: `${analytics.recoveryRate}%` }}
                />
              </div>
            </div>

            <div className="glass-card rounded-xl p-5">
              <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Top categories
              </p>
              <div className="mt-2.5 space-y-2">
                {analytics.topCategories.length === 0 ? (
                  <p className="text-xs text-zinc-500">No item data yet.</p>
                ) : (
                  analytics.topCategories.map(([cat, count]) => (
                    <div key={cat}>
                      <div className="flex justify-between text-[11px]">
                        <span className="capitalize text-zinc-300">{cat}</span>
                        <span className="font-semibold text-white">{count}</span>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-zinc-400 to-white"
                          style={{ width: `${Math.round((count / analytics.maxCat) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="glass-card rounded-xl p-5">
              <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Campus hotspots
              </p>
              <div className="mt-2.5 space-y-2">
                {analytics.topLocations.length === 0 ? (
                  <p className="text-xs text-zinc-500">No location data yet.</p>
                ) : (
                  analytics.topLocations.map(([loc, count]) => (
                    <div key={loc}>
                      <div className="flex justify-between gap-2 text-[11px]">
                        <span className="truncate text-zinc-300">{loc}</span>
                        <span className="shrink-0 font-semibold text-white">{count}</span>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-zinc-400 to-white"
                          style={{ width: `${Math.round((count / analytics.maxLoc) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
        {tabs.map(({ id, label, count, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              tab === id
                ? "border border-white/20 bg-white/[0.12] text-white"
                : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
            {typeof count === "number" && (
              <span className="ml-0.5 rounded-full bg-white/10 px-1.5 py-0.5 text-[10px]">
                {count}
              </span>
            )}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-8 text-sm text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading administration data…
        </div>
      ) : (
        <>
          {tab === "claims" && (
            <div className="glass-card rounded-2xl p-6">
              <h2 className="text-base font-semibold text-white">
                Claims review queue ({queue.length})
              </h2>
              {queue.length === 0 ? (
                <p className="mt-3 text-sm text-zinc-500">
                  No claims currently awaiting manual review.
                </p>
              ) : (
                <div className="mt-4 divide-y divide-white/10">
                  {queue.map((claim) => (
                    <div key={claim.id} className="space-y-3 py-4">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <p className="text-sm font-semibold text-white">
                            {claim.found_item_title ?? "Found item"}{" "}
                            <span className="font-normal text-zinc-500">·</span>{" "}
                            {claim.claimant_name ?? "Student"}
                          </p>
                          <p className="mt-0.5 text-xs text-zinc-400">
                            Status: {claim.status.replace("_", " ")} · Attempts: {claim.attempt_count}
                            {claim.college_name ? ` · ${claim.college_name}` : ""}
                            {claim.found_item_status ? ` · Item: ${claim.found_item_status}` : ""}
                          </p>
                          {claim.statement && (
                            <p className="mt-1.5 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs italic text-zinc-300">
                              Claimant statement: &ldquo;{claim.statement}&rdquo;
                            </p>
                          )}
                        </div>
                        <div className="flex shrink-0 gap-2">
                          <button
                            type="button"
                            disabled={busyId === claim.id}
                            onClick={() => decideClaim(claim.id, "approved")}
                            className="btn-gradient inline-flex items-center gap-1 rounded-lg px-3.5 py-1.5 text-xs font-semibold"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={busyId === claim.id}
                            onClick={() => decideClaim(claim.id, "rejected")}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-400/30 bg-red-500/10 px-3.5 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-500/20"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Reject
                          </button>
                        </div>
                      </div>
                      <input
                        type="text"
                        value={reviewNotes[claim.id] ?? ""}
                        onChange={(e) =>
                          setReviewNotes((prev) => ({ ...prev, [claim.id]: e.target.value }))
                        }
                        placeholder="Optional review note (saved in audit log & sent on rejection)…"
                        className="form-input px-3 py-2 text-xs"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === "users" && (
            <div className="glass-card rounded-2xl p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Users &amp; Permissions ({users.length})
                  </h2>
                  <p className="mt-1 text-xs text-zinc-400">
                    {isSuperAdmin
                      ? "Hierarchy: Developer Super Admin → College Admin → Student. You can assign roles and suspend or reactivate accounts."
                      : "Hierarchy: Developer Super Admin → College Admin → Student. You can suspend or reactivate student accounts in your college."}
                  </p>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="search"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Filter users by name/email…"
                    className="form-input py-1.5 pl-8 pr-3 text-xs"
                  />
                </div>
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/10 text-zinc-500">
                    <tr>
                      <th className="py-2 pr-4 font-medium">User</th>
                      <th className="py-2 pr-4 font-medium">College</th>
                      <th className="py-2 pr-4 font-medium">Role</th>
                      <th className="py-2 pr-4 font-medium">Status</th>
                      <th className="py-2 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 text-zinc-300">
                    {users
                      .filter((u) => {
                        const q = userSearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          u.full_name.toLowerCase().includes(q) ||
                          u.email.toLowerCase().includes(q) ||
                          (u.college_name ?? "").toLowerCase().includes(q)
                        );
                      })
                      .map((u) => {
                      const isSelf = u.id === user?.id;
                      const canToggleSuspend =
                        !isSelf && (isSuperAdmin || u.role === "student");
                      return (
                        <tr key={u.id}>
                          <td className="py-3 pr-4">
                            <p className="font-semibold text-white">{u.full_name}</p>
                            <p className="text-[11px] text-zinc-500">{u.email}</p>
                          </td>
                          <td className="py-3 pr-4 text-zinc-400">
                            {isSuperAdmin && colleges.length > 1 ? (
                              <select
                                aria-label={`College for ${u.full_name}`}
                                disabled={busyId === u.id}
                                value={u.college_id ?? ""}
                                onChange={(e) =>
                                  handleRoleChange(u, u.role, e.target.value || null)
                                }
                                className="form-input py-1 pl-2 pr-6 text-xs"
                              >
                                {colleges.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              u.college_name ?? "Unassigned"
                            )}
                          </td>
                          <td className="py-3 pr-4">
                            {isSuperAdmin && !isSelf ? (
                              <select
                                aria-label={`Role for ${u.full_name}`}
                                disabled={busyId === u.id}
                                value={u.role}
                                onChange={(e) =>
                                  handleRoleChange(
                                    u,
                                    e.target.value as "student" | "college_admin" | "super_admin"
                                  )
                                }
                                className="form-input py-1 pl-2 pr-6 text-xs"
                              >
                                <option value="super_admin">Developer Super Admin</option>
                                <option value="college_admin">College Admin</option>
                                <option value="student">Student</option>
                              </select>
                            ) : (
                              <span className="rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-zinc-200">
                                {ROLE_LABELS[u.role]}
                              </span>
                            )}
                          </td>
                          <td className="py-3 pr-4">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                u.is_suspended
                                  ? "border border-red-400/30 bg-red-500/10 text-red-200"
                                  : "border border-emerald-400/30 bg-emerald-500/10 text-emerald-200"
                              }`}
                            >
                              {u.is_suspended ? "Suspended" : "Active"}
                            </span>
                          </td>
                          <td className="py-3">
                            {canToggleSuspend ? (
                              <button
                                type="button"
                                disabled={busyId === u.id}
                                onClick={() => handleToggleSuspend(u)}
                                className="btn-outline-glass rounded-lg px-3 py-1 text-xs font-medium"
                              >
                                {u.is_suspended ? "Reactivate" : "Suspend"}
                              </button>
                            ) : (
                              <span className="text-[11px] text-zinc-600">
                                {isSelf ? "You" : "Protected"}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "items" && (
            <div className="glass-card rounded-2xl p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="text-base font-semibold text-white">
                  Listings moderation ({items.length})
                </h2>
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="search"
                    value={itemSearch}
                    onChange={(e) => setItemSearch(e.target.value)}
                    placeholder="Filter listings by title/reporter…"
                    className="form-input py-1.5 pl-8 pr-3 text-xs"
                  />
                </div>
              </div>
              {items.length === 0 ? (
                <p className="mt-3 text-sm text-zinc-500">No items found in scope.</p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/10 text-zinc-500">
                      <tr>
                        <th className="py-2 pr-4 font-medium">Item</th>
                        <th className="py-2 pr-4 font-medium">Type</th>
                        <th className="py-2 pr-4 font-medium">Reporter</th>
                        <th className="py-2 pr-4 font-medium">College</th>
                        <th className="py-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5 text-zinc-300">
                      {items
                        .filter((item) => {
                          const q = itemSearch.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            item.title.toLowerCase().includes(q) ||
                            item.category.toLowerCase().includes(q) ||
                            (item.reporter_name ?? "").toLowerCase().includes(q)
                          );
                        })
                        .map((item) => (
                        <tr key={`${item.kind}-${item.id}`}>
                          <td className="py-3 pr-4">
                            <p className="font-semibold text-white">{item.title}</p>
                            <p className="text-[11px] capitalize text-zinc-500">
                              {item.category.replace("_", " ")}
                            </p>
                          </td>
                          <td className="py-3 pr-4 capitalize">{item.kind}</td>
                          <td className="py-3 pr-4 text-zinc-400">
                            {item.reporter_name ?? "Member"}
                          </td>
                          <td className="py-3 pr-4 text-zinc-400">
                            {item.college_name ?? "—"}
                          </td>
                          <td className="py-3">
                            <select
                              aria-label={`Status for ${item.title}`}
                              disabled={busyId === `${item.kind}:${item.id}`}
                              value={item.status}
                              onChange={(e) => handleItemStatus(item, e.target.value)}
                              className="form-input py-1 pl-2 pr-6 text-xs capitalize"
                            >
                              {MODERATION_STATUSES.map((st) => (
                                <option key={st} value={st}>
                                  {st.replace("_", " ")}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === "colleges" && isSuperAdmin && (
            <div className="glass-card rounded-2xl p-6">
              <h2 className="flex items-center gap-2 text-base font-semibold text-white">
                <Building2 className="h-4 w-4 text-zinc-200" />
                Registered colleges ({colleges.length})
              </h2>

              <form
                onSubmit={handleCreateCollege}
                className="mt-4 space-y-3 rounded-xl border border-white/10 bg-black/25 p-4"
              >
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  1. College details
                </p>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <input
                    required
                    value={collegeName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCollegeName(val);
                      if (!slugEdited) {
                        setCollegeSlug(
                          val
                            .toLowerCase()
                            .replace(/[^a-z0-9]+/g, "-")
                            .replace(/^-+|-+$/g, "")
                            .slice(0, 80)
                        );
                      }
                    }}
                    placeholder="College name *"
                    className="form-input px-3 py-2 text-sm"
                  />
                  <input
                    required
                    value={collegeSlug}
                    onChange={(e) => {
                      setSlugEdited(true);
                      setCollegeSlug(e.target.value);
                    }}
                    placeholder="slug (auto-generated) *"
                    className="form-input px-3 py-2 text-sm"
                  />
                  <input
                    value={collegeDomain}
                    onChange={(e) => setCollegeDomain(e.target.value)}
                    placeholder="domain (optional)"
                    className="form-input px-3 py-2 text-sm"
                  />
                  <input
                    value={collegeCity}
                    onChange={(e) => setCollegeCity(e.target.value)}
                    placeholder="city (optional)"
                    className="form-input px-3 py-2 text-sm"
                  />
                </div>

                <div className="border-t border-white/10 pt-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    2. Initial College Admin account (optional)
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-500">
                    Provide email and password (min 8 characters) to create this college&apos;s admin login immediately — auto-confirmed with no email verification required.
                  </p>
                  <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <input
                      value={adminName}
                      onChange={(e) => setAdminName(e.target.value)}
                      placeholder="Admin full name"
                      className="form-input px-3 py-2 text-sm"
                    />
                    <input
                      type="email"
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="Admin email (e.g. admin@college.ac.in)"
                      className="form-input px-3 py-2 text-sm"
                    />
                    <div className="relative">
                      <input
                        type={showAdminPassword ? "text" : "password"}
                        minLength={8}
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        placeholder="Admin password (min 8 chars)"
                        className="form-input w-full py-2 pl-3 pr-9 text-sm"
                      />
                      <button
                        type="button"
                        aria-label={showAdminPassword ? "Hide password" : "Show password"}
                        onClick={() => setShowAdminPassword((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
                      >
                        {showAdminPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    <button
                      type="submit"
                      disabled={creatingCollege}
                      className="btn-gradient inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold"
                    >
                      {creatingCollege && <Loader2 className="h-4 w-4 animate-spin" />}
                      Add college
                    </button>
                  </div>
                </div>
              </form>

              <div className="mt-4 divide-y divide-white/10">
                {colleges.map((c) => (
                  <div key={c.id} className="flex items-center justify-between py-3">
                    <div>
                      <p className="text-sm font-semibold text-white">{c.name}</p>
                      <p className="text-xs text-zinc-400">
                        {c.slug}
                        {c.domain ? ` · ${c.domain}` : ""}
                        {c.city ? ` · ${c.city}` : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleCollege(c.id, !c.is_active)}
                      className="btn-outline-glass rounded-lg px-3 py-1 text-xs font-medium"
                    >
                      {c.is_active ? "Deactivate" : "Activate"}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "logs" && (
            <div className="glass-card rounded-2xl p-6">
              <h2 className="text-base font-semibold text-white">Recent audit logs ({logs.length})</h2>
              {logs.length === 0 ? (
                <p className="mt-3 text-sm text-zinc-500">No audit records yet.</p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/10 text-zinc-500">
                      <tr>
                        <th className="py-2 pr-4 font-medium">Action</th>
                        <th className="py-2 pr-4 font-medium">Actor</th>
                        <th className="py-2 pr-4 font-medium">Entity</th>
                        <th className="py-2 pr-4 font-medium">Details</th>
                        <th className="py-2 font-medium">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5 text-zinc-300">
                      {logs.map((log) => (
                        <tr key={log.id}>
                          <td className="py-2 pr-4 font-medium text-white">{log.action}</td>
                          <td className="py-2 pr-4 text-zinc-300">{log.actor_name ?? "System"}</td>
                          <td className="py-2 pr-4">{log.entity_type}</td>
                          <td className="max-w-xs truncate py-2 pr-4 text-zinc-500">
                            {Object.keys(log.details ?? {}).length
                              ? JSON.stringify(log.details)
                              : "—"}
                          </td>
                          <td className="py-2 text-zinc-500">
                            {new Date(log.created_at).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
