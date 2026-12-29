"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  Loader2,
  Lock,
  MessageSquareLock,
  ShieldAlert,
} from "lucide-react";
import {
  apiFetch,
  ApiError,
  type ClaimRecord,
  type VerificationAttemptResult,
} from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";

function ClaimsContent() {
  const { user, loading: authLoading } = useAuth();
  const searchParams = useSearchParams();
  const foundItemIdParam = searchParams.get("foundItemId");
  const matchIdParam = searchParams.get("matchId");

  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [statement, setStatement] = useState("");
  const [creating, setCreating] = useState(false);
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, Record<string, string>>>({});
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [resultBanner, setResultBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadClaims = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<ClaimRecord[]>("/claims/my");
      setClaims(data);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not load claims. Ensure the backend API is running."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      loadClaims();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [user, authLoading, loadClaims]);

  async function handleCreateClaim(e: React.FormEvent) {
    e.preventDefault();
    if (!foundItemIdParam) return;
    setCreating(true);
    setError(null);
    setResultBanner(null);
    try {
      await apiFetch<ClaimRecord>("/claims", {
        method: "POST",
        body: JSON.stringify({
          found_item_id: foundItemIdParam,
          match_id: matchIdParam || null,
          statement: statement.trim() || null,
        }),
      });
      setStatement("");
      setResultBanner("Claim created. Answer the verification questions below if required.");
      await loadClaims();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not submit claim.");
    } finally {
      setCreating(false);
    }
  }

  function updateAnswer(claimId: string, questionId: string, value: string) {
    setAnswerDrafts((prev) => ({
      ...prev,
      [claimId]: {
        ...(prev[claimId] ?? {}),
        [questionId]: value,
      },
    }));
  }

  async function handleVerify(claim: ClaimRecord) {
    const draft = answerDrafts[claim.id] ?? {};
    const answers = claim.questions.map((q) => ({
      question_id: q.id,
      answer: (draft[q.id] ?? "").trim(),
    }));

    if (answers.some((a) => !a.answer)) {
      setError("Please answer all verification questions before submitting.");
      return;
    }

    setVerifyingId(claim.id);
    setError(null);
    setResultBanner(null);
    try {
      const res = await apiFetch<VerificationAttemptResult>(
        `/claims/${claim.id}/verify`,
        {
          method: "POST",
          body: JSON.stringify({ answers }),
        }
      );
      setResultBanner(res.message);
      await loadClaims();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Verification request failed.");
    } finally {
      setVerifyingId(null);
    }
  }

  async function handleMarkReturned(claimId: string) {
    setError(null);
    try {
      await apiFetch(`/claims/${claimId}/mark-returned`, { method: "POST" });
      setResultBanner("Item marked as successfully returned!");
      await loadClaims();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update item status.");
    }
  }

  if (!authLoading && !user) {
    return (
      <section className="mx-auto max-w-xl px-4 py-16 text-center sm:px-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <h1 className="text-2xl font-bold text-slate-900">Sign in required</h1>
          <p className="mt-2 text-sm text-slate-600">
            Sign in to submit claims and complete ownership verification.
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
    <section className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Claims &amp; Ownership Verification
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Answers are checked against salted hashes on the backend. Private details
            are never exposed to the browser.
          </p>
        </div>

        {resultBanner && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          >
            {resultBanner}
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

        {foundItemIdParam && (
          <form
            onSubmit={handleCreateClaim}
            className="rounded-2xl border border-brand-200 bg-brand-50/40 p-6"
          >
            <h2 className="text-base font-semibold text-slate-900">
              Start a claim for this matched item
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Provide a brief statement describing why you believe this item is yours.
            </p>
            <textarea
              rows={2}
              value={statement}
              onChange={(e) => setStatement(e.target.value)}
              placeholder="Optional ownership statement…"
              className="mt-3 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
            />
            <button
              type="submit"
              disabled={creating}
              className="mt-3 inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {creating && <Loader2 className="h-4 w-4 animate-spin" />}
              Submit claim
            </button>
          </form>
        )}

        {loading ? (
          <p className="text-sm text-slate-500">Loading claims…</p>
        ) : claims.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <Lock className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-3 text-sm font-medium text-slate-700">No active claims</p>
            <p className="mt-1 text-xs text-slate-500">
              Visit{" "}
              <Link href="/matches" className="font-semibold text-brand-600 hover:underline">
                AI Matches
              </Link>{" "}
              to discover a candidate item and start a claim.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {claims.map((claim) => {
              const isClaimant = user?.id === claim.claimant_id;
              return (
                <article
                  key={claim.id}
                  className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                        {claim.status.replace("_", " ")}
                      </span>
                      <h2 className="mt-2 text-lg font-semibold text-slate-900">
                        {claim.found_item_title ?? "Found item claim"}
                      </h2>
                      <p className="mt-1 text-xs text-slate-500">
                        Attempts used: {claim.attempt_count} / {claim.max_attempts}
                        {claim.requires_admin_review && " · Admin review required"}
                      </p>
                    </div>

                    {(claim.status === "verified" || claim.status === "completed") && (
                      <div className="flex flex-wrap gap-2">
                        <Link
                          href={`/messages?claimId=${claim.id}`}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700"
                        >
                          <MessageSquareLock className="h-3.5 w-3.5" />
                          Open messages
                        </Link>
                        {claim.status !== "completed" && (
                          <button
                            type="button"
                            onClick={() => handleMarkReturned(claim.id)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Mark returned
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {claim.cooldown_until && new Date(claim.cooldown_until) > new Date() && (
                    <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                      <ShieldAlert className="h-4 w-4 shrink-0" />
                      <span>
                        Cooldown active until{" "}
                        {new Date(claim.cooldown_until).toLocaleTimeString()}.
                      </span>
                    </div>
                  )}

                  {isClaimant &&
                    claim.status === "pending_verification" &&
                    claim.questions.length > 0 && (
                      <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                        <p className="text-xs font-semibold text-slate-700">
                          Answer the verification questions to prove ownership:
                        </p>
                        {claim.questions.map((q) => (
                          <div key={q.id}>
                            <label className="block text-xs font-medium text-slate-700">
                              {q.prompt}
                            </label>
                            <input
                              type="text"
                              value={answerDrafts[claim.id]?.[q.id] ?? ""}
                              onChange={(e) => updateAnswer(claim.id, q.id, e.target.value)}
                              className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
                              placeholder="Your answer"
                            />
                          </div>
                        ))}
                        <button
                          type="button"
                          disabled={verifyingId === claim.id}
                          onClick={() => handleVerify(claim)}
                          className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
                        >
                          {verifyingId === claim.id && (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          )}
                          Submit answers for verification
                        </button>
                      </div>
                    )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

export default function ClaimsPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-4xl px-4 py-12 text-sm text-slate-500">Loading claims…</div>}>
      <ClaimsContent />
    </Suspense>
  );
}
