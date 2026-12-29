"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Loader2, SearchCheck, Sparkles, X } from "lucide-react";
import {
  apiFetch,
  ApiError,
  type MatchCandidate,
  type MyItemsResponse,
  type RunMatchingResponse,
} from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";

function ScoreBar({ label, value }: { label: string; value: number }) {
  const pct = Math.round(value * 100);
  return (
    <div>
      <div className="flex justify-between text-[11px] text-slate-600">
        <span>{label}</span>
        <span className="font-semibold text-slate-800">{pct}%</span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-full rounded-full bg-brand-600 transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default function MatchesPage() {
  const { user, loading: authLoading } = useAuth();
  const [myItems, setMyItems] = useState<MyItemsResponse | null>(null);
  const [matches, setMatches] = useState<MatchCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [itemsResp, matchesResp] = await Promise.all([
        apiFetch<MyItemsResponse>("/items/mine"),
        apiFetch<MatchCandidate[]>("/matches/my"),
      ]);
      setMyItems(itemsResp);
      setMatches(matchesResp);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not load matches. Ensure the backend API is running."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      loadData();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [user, authLoading, loadData]);

  async function runMatching(kind: "lost" | "found", itemId: string) {
    setRunningId(itemId);
    setMessage(null);
    setError(null);
    try {
      const resp = await apiFetch<RunMatchingResponse>(
        `/matches/run-for-${kind}/${itemId}`,
        { method: "POST" }
      );
      setMessage(
        `Evaluated ${resp.candidates_evaluated} campus item(s) and found ${resp.matches_saved} potential match(es).`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Matching failed.");
    } finally {
      setRunningId(null);
    }
  }

  async function dismissMatch(matchId: string) {
    try {
      await apiFetch(`/matches/${matchId}/status?new_status=dismissed`, {
        method: "PATCH",
      });
      setMatches((prev) => prev.filter((m) => m.id !== matchId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not dismiss match.");
    }
  }

  if (!authLoading && !user) {
    return (
      <section className="mx-auto max-w-xl px-4 py-16 text-center sm:px-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <h1 className="text-2xl font-bold text-slate-900">Sign in required</h1>
          <p className="mt-2 text-sm text-slate-600">
            Sign in to run AI matching and view candidate matches for your campus.
          </p>
          <Link
            href="/login"
            className="mt-6 inline-block rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"
          >
            Go to sign in
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            AI Candidate Matches
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Matches are compared strictly within your college using attributes,
            campus location, dates, and visual embeddings when available.
          </p>
        </div>

        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            <strong>Important:</strong> Similarity scores only suggest potential
            candidates — they are <strong>not proof of ownership</strong>. Claims
            always require private ownership verification or admin review.
          </p>
        </div>

        {message && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          >
            {message}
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

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <Sparkles className="h-4 w-4 text-brand-600" aria-hidden="true" />
            Run matching for one of your reports
          </h2>
          {loading ? (
            <p className="mt-3 text-sm text-slate-500">Loading your reports…</p>
          ) : (
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Lost reports
                </p>
                <div className="mt-2 space-y-2">
                  {myItems?.lost_items.length ? (
                    myItems.lost_items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5"
                      >
                        <span className="truncate text-sm font-medium text-slate-800">
                          {item.title}
                        </span>
                        <button
                          type="button"
                          disabled={runningId === item.id}
                          onClick={() => runMatching("lost", item.id)}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
                        >
                          {runningId === item.id && (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          )}
                          Find matches
                        </button>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-slate-500">No lost reports yet.</p>
                  )}
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Found reports
                </p>
                <div className="mt-2 space-y-2">
                  {myItems?.found_items.length ? (
                    myItems.found_items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5"
                      >
                        <span className="truncate text-sm font-medium text-slate-800">
                          {item.title}
                        </span>
                        <button
                          type="button"
                          disabled={runningId === item.id}
                          onClick={() => runMatching("found", item.id)}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                        >
                          {runningId === item.id && (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          )}
                          Find matches
                        </button>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-slate-500">No found reports yet.</p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="space-y-4">
          <h2 className="text-base font-semibold text-slate-900">
            Ranked potential matches ({matches.length})
          </h2>

          {!loading && matches.length === 0 && (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <SearchCheck className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-3 text-sm font-medium text-slate-700">
                No candidate matches yet
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Click &ldquo;Find matches&rdquo; on one of your reports above to scan
                open listings from your campus.
              </p>
            </div>
          )}

          {matches.map((match) => (
            <article
              key={match.id}
              className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <span className="inline-flex items-center rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
                    {Math.round(match.overall_score * 100)}% similarity
                  </span>
                  <h3 className="mt-2 text-lg font-semibold text-slate-900">
                    {match.lost_item?.title ?? "Lost item"}{" "}
                    <span className="font-normal text-slate-400">↔</span>{" "}
                    {match.found_item?.title ?? "Found item"}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Lost at: {match.lost_item?.location ?? "Unknown"} · Found at:{" "}
                    {match.found_item?.location ?? "Unknown"}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Link
                    href={`/claims?foundItemId=${match.found_item_id}&matchId=${match.id}`}
                    className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700"
                  >
                    Verify &amp; claim
                  </Link>
                  <button
                    type="button"
                    aria-label="Dismiss match"
                    onClick={() => dismissMatch(match.id)}
                    className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-slate-50 hover:text-red-600"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <ScoreBar label="Attributes" value={match.attribute_score} />
                <ScoreBar label="Location" value={match.location_score} />
                <ScoreBar label="Date proximity" value={match.temporal_score} />
                {match.visual_score !== null && match.visual_score !== undefined && (
                  <ScoreBar label="Visual similarity" value={match.visual_score} />
                )}
              </div>

              <ul className="mt-4 space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-700">
                {match.explanation.map((reason) => (
                  <li key={reason} className="flex items-start gap-2">
                    <span
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500"
                      aria-hidden="true"
                    />
                    <span>{reason}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
