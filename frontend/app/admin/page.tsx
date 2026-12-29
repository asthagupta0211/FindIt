"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Building2, CheckCircle2, Loader2, Shield, XCircle } from "lucide-react";
import {
  apiFetch,
  ApiError,
  type AdminOverviewStats,
  type AuditLogItem,
  type ClaimReviewItem,
  type CollegeAdminRecord,
} from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";

export default function AdminPage() {
  const { user, loading: authLoading } = useAuth();
  const isAdmin = user?.role === "college_admin" || user?.role === "super_admin";
  const isSuperAdmin = user?.role === "super_admin";

  const [stats, setStats] = useState<AdminOverviewStats | null>(null);
  const [queue, setQueue] = useState<ClaimReviewItem[]>([]);
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [colleges, setColleges] = useState<CollegeAdminRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // New college form (super admin)
  const [collegeName, setCollegeName] = useState("");
  const [collegeSlug, setCollegeSlug] = useState("");
  const [collegeDomain, setCollegeDomain] = useState("");
  const [collegeCity, setCollegeCity] = useState("");
  const [creatingCollege, setCreatingCollege] = useState(false);

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statsResp, queueResp, logsResp] = await Promise.all([
        apiFetch<AdminOverviewStats>("/admin/overview"),
        apiFetch<ClaimReviewItem[]>("/admin/claims/review-queue"),
        apiFetch<AuditLogItem[]>("/admin/audit-logs"),
      ]);
      setStats(statsResp);
      setQueue(queueResp);
      setLogs(logsResp);
      if (isSuperAdmin) {
        const collegesResp = await apiFetch<CollegeAdminRecord[]>("/admin/colleges");
        setColleges(collegesResp);
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not load admin dashboard. Check backend permissions."
      );
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    if (isAdmin) {
      loadAdminData();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [isAdmin, authLoading, loadAdminData]);

  async function decideClaim(claimId: string, decision: "approved" | "rejected") {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/admin/claims/${claimId}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      setNotice(`Claim ${decision} and recorded in audit log.`);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update claim.");
    }
  }

  async function handleCreateCollege(e: React.FormEvent) {
    e.preventDefault();
    setCreatingCollege(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/admin/colleges", {
        method: "POST",
        body: JSON.stringify({
          name: collegeName.trim(),
          slug: collegeSlug.trim().toLowerCase(),
          domain: collegeDomain.trim() || null,
          city: collegeCity.trim() || null,
        }),
      });
      setCollegeName("");
      setCollegeSlug("");
      setCollegeDomain("");
      setCollegeCity("");
      setNotice("New college registered.");
      await loadAdminData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not register college.");
    } finally {
      setCreatingCollege(false);
    }
  }

  async function toggleCollege(collegeId: string, nextActive: boolean) {
    setError(null);
    try {
      await apiFetch(`/admin/colleges/${collegeId}/status?is_active=${nextActive}`, {
        method: "PATCH",
      });
      await loadAdminData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update college.");
    }
  }

  if (!authLoading && (!user || !isAdmin)) {
    return (
      <section className="mx-auto max-w-xl px-4 py-16 text-center sm:px-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <Shield className="mx-auto h-10 w-10 text-slate-300" />
          <h1 className="mt-4 text-2xl font-bold text-slate-900">
            Administrator access required
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            This dashboard is restricted to college administrators and platform super
            administrators.
          </p>
          <Link
            href="/dashboard"
            className="mt-6 inline-block rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"
          >
            Back to dashboard
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <div className="space-y-8">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
            <Shield className="h-3.5 w-3.5" />
            {isSuperAdmin ? "Platform Super Admin" : "College Administrator"}
          </span>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            Administration Console
          </h1>
        </div>

        {notice && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          >
            {notice}
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        {loading ? (
          <p className="text-sm text-slate-500">Loading metrics…</p>
        ) : (
          <>
            {stats && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                {[
                  { label: "Users", value: stats.users_count },
                  { label: "Lost items", value: stats.lost_items_count },
                  { label: "Found items", value: stats.found_items_count },
                  { label: "Claims to review", value: stats.claims_under_review_count },
                  { label: "Items returned", value: stats.returned_items_count },
                ].map((metric) => (
                  <div
                    key={metric.label}
                    className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                  >
                    <p className="text-xs font-medium text-slate-500">{metric.label}</p>
                    <p className="mt-1 text-2xl font-bold text-slate-900">
                      {metric.value}
                    </p>
                  </div>
                ))}
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-base font-semibold text-slate-900">
                Claims review queue ({queue.length})
              </h2>
              {queue.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">
                  No claims currently awaiting manual review.
                </p>
              ) : (
                <div className="mt-4 divide-y divide-slate-100">
                  {queue.map((claim) => (
                    <div
                      key={claim.id}
                      className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {claim.found_item_title ?? "Found item"}{" "}
                          <span className="font-normal text-slate-400">·</span>{" "}
                          {claim.claimant_name ?? "Student"}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-600">
                          Status: {claim.status.replace("_", " ")} · Attempts:{" "}
                          {claim.attempt_count}
                        </p>
                        {claim.statement && (
                          <p className="mt-1 text-xs italic text-slate-500">
                            &ldquo;{claim.statement}&rdquo;
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <button
                          type="button"
                          onClick={() => decideClaim(claim.id, "approved")}
                          className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => decideClaim(claim.id, "rejected")}
                          className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Reject
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {isSuperAdmin && (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                  <Building2 className="h-4 w-4 text-brand-600" />
                  Registered colleges ({colleges.length})
                </h2>

                <form
                  onSubmit={handleCreateCollege}
                  className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
                >
                  <input
                    required
                    value={collegeName}
                    onChange={(e) => setCollegeName(e.target.value)}
                    placeholder="College name"
                    className="rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-600"
                  />
                  <input
                    required
                    value={collegeSlug}
                    onChange={(e) => setCollegeSlug(e.target.value)}
                    placeholder="slug (e.g. rvce)"
                    className="rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-600"
                  />
                  <input
                    value={collegeDomain}
                    onChange={(e) => setCollegeDomain(e.target.value)}
                    placeholder="domain (optional)"
                    className="rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-600"
                  />
                  <input
                    value={collegeCity}
                    onChange={(e) => setCollegeCity(e.target.value)}
                    placeholder="city (optional)"
                    className="rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-600"
                  />
                  <button
                    type="submit"
                    disabled={creatingCollege}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
                  >
                    {creatingCollege && <Loader2 className="h-4 w-4 animate-spin" />}
                    Add college
                  </button>
                </form>

                <div className="mt-4 divide-y divide-slate-100">
                  {colleges.map((c) => (
                    <div key={c.id} className="flex items-center justify-between py-3">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{c.name}</p>
                        <p className="text-xs text-slate-500">
                          {c.slug}
                          {c.domain ? ` · ${c.domain}` : ""}
                          {c.city ? ` · ${c.city}` : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleCollege(c.id, !c.is_active)}
                        className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {c.is_active ? "Deactivate" : "Activate"}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-base font-semibold text-slate-900">
                Recent audit logs ({logs.length})
              </h2>
              {logs.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">No audit records yet.</p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-4 font-medium">Action</th>
                        <th className="py-2 pr-4 font-medium">Entity</th>
                        <th className="py-2 font-medium">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {logs.map((log) => (
                        <tr key={log.id}>
                          <td className="py-2 pr-4 font-medium">{log.action}</td>
                          <td className="py-2 pr-4">{log.entity_type}</td>
                          <td className="py-2 text-slate-500">
                            {new Date(log.created_at).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
