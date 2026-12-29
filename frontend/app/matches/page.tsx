"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Loader2, SearchCheck, Sparkles, X } from "lucide-react";
import {
  apiFetch,
  ApiError,
  getCachedData,
  setCachedData,
  type MatchCandidate,
  type MyItemsResponse,
  type RunMatchingResponse,
} from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";

function ScoreBar({ label, value }: { label: string; value: number }) {
  const pct = Math.round(value * 100);
  return (
    <div>
      <div className="flex justify-between text-[11px] text-zinc-400">
        <span>{label}</span>
        <span className="font-semibold text-zinc-100">{pct}%</span>
      </div>
      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full bg-gradient-to-r from-zinc-400 to-white transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default function MatchesPage() {
  const { user, loading: authLoading } = useAuth();
  const isAdmin = user?.role === "college_admin" || user?.role === "super_admin";
  const [myItems, setMyItems] = useState<MyItemsResponse | null>(null);
  const [matches, setMatches] = useState<MatchCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const cachedItems = getCachedData<MyItemsResponse>("my_items");
    const cachedMatches = getCachedData<MatchCandidate[]>("my_matches");
    if (cachedItems) setMyItems(cachedItems);
    if (cachedMatches) setMatches(cachedMatches);
    setLoading(!(cachedItems || cachedMatches));
    setError(null);
    try {
      const [itemsResp, matchesResp] = await Promise.all([
        apiFetch<MyItemsResponse>("/items/mine"),
        apiFetch<MatchCandidate[]>("/matches/my"),
      ]);
      setMyItems(itemsResp);
      setMatches(matchesResp);
      setCachedData("my_items", itemsResp);
      setCachedData("my_matches", matchesResp);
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
    if (user && !isAdmin) loadData();
    else if (!authLoading) setLoading(false);
  }, [user, isAdmin, authLoading, loadData]);

  async function runMatching(kind: "lost" | "found", itemId: string) {
    setRunningId(itemId);
    setMessage(null);
    setError(null);
    try {
      const resp = await apiFetch<RunMatchingResponse>(`/matches/run-for-${kind}/${itemId}`, {
        method: "POST",
      });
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
      await apiFetch(`/matches/${matchId}/status?new_status=dismissed`, { method: "PATCH" });
      setMatches((prev) => prev.filter((m) => m.id !== matchId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not dismiss match.");
    }
  }

  if (!authLoading && isAdmin) {
    return (
      <section className="glass-card mx-auto my-12 max-w-xl rounded-2xl p-10 text-center">
        <h1 className="text-2xl font-bold text-white">Student page</h1>
        <p className="mt-2 text-sm text-zinc-400">
          AI match review is for student reports. Use the Admin Console to moderate claims and listings.
        </p>
        <Link href="/admin" className="btn-gradient mt-6 inline-block rounded-lg px-5 py-2.5 text-sm font-semibold">
          Go to Admin Console
        </Link>
      </section>
    );
  }

  if (!authLoading && !user) {
    return (
      <section className="glass-card mx-auto my-12 max-w-xl rounded-2xl p-10 text-center">
        <h1 className="text-2xl font-bold text-white">Sign in required</h1>
        <p className="mt-2 text-sm text-zinc-400">
          Sign in to run AI matching and view candidate matches for your campus.
        </p>
        <Link href="/login" className="btn-gradient mt-6 inline-block rounded-lg px-5 py-2.5 text-sm font-semibold">
          Go to sign in
        </Link>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
          AI Candidate Matches
        </h1>
        <p className="mt-1 text-sm text-zinc-400">
          Matches are compared strictly within your college using attributes, campus location,
          dates, and visual embeddings when available.
        </p>
      </div>

      <div className="flex items-start gap-2.5 rounded-2xl border border-amber-400/25 bg-amber-500/10 p-4 text-xs text-amber-200">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          <strong>Important:</strong> Similarity scores only suggest potential candidates — they are{" "}
          <strong>not proof of ownership</strong>. Claims always require private verification or
          admin review.
        </p>
      </div>

      {message && (
        <div role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          {message}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      <div className="glass-card rounded-2xl p-6">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
          <Sparkles className="h-4 w-4 text-zinc-200" aria-hidden="true" />
          Run matching for one of your reports
        </h2>
        {loading ? (
          <p className="mt-3 text-sm text-zinc-500">Loading your reports…</p>
        ) : (
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Lost reports
              </p>
              <div className="mt-2 space-y-2">
                {myItems?.lost_items.length ? (
                  myItems.lost_items.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/35 px-3.5 py-2.5"
                    >
                      <span className="truncate text-sm font-medium text-zinc-200">{item.title}</span>
                      <button
                        type="button"
                        disabled={runningId === item.id}
                        onClick={() => runMatching("lost", item.id)}
                        className="btn-gradient inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
                      >
                        {runningId === item.id && <Loader2 className="h-3 w-3 animate-spin" />}
                        Find matches
                      </button>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-zinc-500">No lost reports yet.</p>
                )}
              </div>
            </div>

            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Found reports
              </p>
              <div className="mt-2 space-y-2">
                {myItems?.found_items.length ? (
                  myItems.found_items.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/35 px-3.5 py-2.5"
                    >
                      <span className="truncate text-sm font-medium text-zinc-200">{item.title}</span>
                      <button
                        type="button"
                        disabled={runningId === item.id}
                        onClick={() => runMatching("found", item.id)}
                        className="btn-outline-glass inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
                      >
                        {runningId === item.id && <Loader2 className="h-3 w-3 animate-spin" />}
                        Find matches
                      </button>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-zinc-500">No found reports yet.</p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
          Ranked potential matches ({matches.length})
        </h2>

        {!loading && matches.length === 0 && (
          <div className="glass-card rounded-2xl border-dashed p-10 text-center">
            <SearchCheck className="mx-auto h-10 w-10 text-zinc-600" />
            <p className="mt-3 text-sm font-medium text-zinc-200">No candidate matches yet</p>
            <p className="mt-1 text-xs text-zinc-500">
              Click &ldquo;Find matches&rdquo; on one of your reports above to scan open listings.
            </p>
          </div>
        )}

        {matches.map((match) => (
          <article key={match.id} className="glass-card rounded-2xl p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-2">
                <span className="status-pill status-pill-success">
                  {Math.round(match.overall_score * 100)}% similarity
                </span>
                <div className="grid gap-3 pt-1 sm:grid-cols-2">
                  <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-black/30 p-3">
                    {match.lost_item?.image_url && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={match.lost_item.image_url}
                        alt={match.lost_item.title}
                        className="h-12 w-12 shrink-0 rounded-lg bg-zinc-900 object-cover"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Lost report</p>
                      <p className="truncate text-sm font-semibold text-white">{match.lost_item?.title ?? "Lost item"}</p>
                      <p className="truncate text-[11px] text-zinc-400">{match.lost_item?.location ?? "Unknown"}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-black/30 p-3">
                    {match.found_item?.image_url && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={match.found_item.image_url}
                        alt={match.found_item.title}
                        className="h-12 w-12 shrink-0 rounded-lg bg-zinc-900 object-cover"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Found item</p>
                      <p className="truncate text-sm font-semibold text-white">{match.found_item?.title ?? "Found item"}</p>
                      <p className="truncate text-[11px] text-zinc-400">{match.found_item?.location ?? "Unknown"}</p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Link
                  href={`/claims?foundItemId=${match.found_item_id}&matchId=${match.id}`}
                  className="btn-gradient rounded-lg px-4 py-2 text-xs font-semibold"
                >
                  Verify &amp; claim
                </Link>
                <button
                  type="button"
                  aria-label="Dismiss match"
                  onClick={() => dismissMatch(match.id)}
                  className="btn-outline-glass rounded-lg p-2 text-zinc-400 hover:text-red-300"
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

            <ul className="mt-4 space-y-1 border-t border-white/10 pt-3 text-xs text-zinc-300">
              {match.explanation.map((reason) => (
                <li key={reason} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-200" aria-hidden="true" />
                  <span>{reason}</span>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </div>
  );
}
