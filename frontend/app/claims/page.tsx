"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2, Lock, MessageSquareLock, ShieldAlert } from "lucide-react";
import {
  apiFetch,
  ApiError,
  getCachedData,
  setCachedData,
  type ClaimRecord,
  type FoundItem,
  type VerificationAttemptResult,
} from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";
import { PickupQrPanel } from "@/components/pickup-qr-panel";

function ClaimsContent() {
  const { user, loading: authLoading } = useAuth();
  const isAdmin = user?.role === "college_admin" || user?.role === "super_admin";
  const searchParams = useSearchParams();
  const foundItemIdParam = searchParams.get("foundItemId");
  const matchIdParam = searchParams.get("matchId");

  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [targetItem, setTargetItem] = useState<FoundItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [statement, setStatement] = useState("");
  const [creating, setCreating] = useState(false);
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, Record<string, string>>>({});
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [resultBanner, setResultBanner] = useState<string | null>(null);
  const [filter, setFilter] = useState<"active" | "past" | "all">("active");
  const [error, setError] = useState<string | null>(null);

  const loadClaims = useCallback(async () => {
    const cached = getCachedData<ClaimRecord[]>("my_claims");
    if (cached) {
      setClaims(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const data = await apiFetch<ClaimRecord[]>("/claims/my");
      setClaims(data);
      setCachedData("my_claims", data);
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
    if (user && !isAdmin) loadClaims();
    else if (!authLoading) setLoading(false);
  }, [user, isAdmin, authLoading, loadClaims]);

  useEffect(() => {
    if (!user || !foundItemIdParam) {
      setTargetItem(null);
      return;
    }
    let active = true;
    apiFetch<FoundItem>(`/items/found/${foundItemIdParam}`)
      .then((item) => {
        if (active) setTargetItem(item);
      })
      .catch(() => {
        if (active) setTargetItem(null);
      });
    return () => {
      active = false;
    };
  }, [user, foundItemIdParam]);

  async function handleCreateClaim(e: React.FormEvent) {
    e.preventDefault();
    if (!foundItemIdParam) return;
    setCreating(true);
    setError(null);
    setResultBanner(null);
    try {
      const created = await apiFetch<ClaimRecord>("/claims", {
        method: "POST",
        body: JSON.stringify({
          found_item_id: foundItemIdParam,
          match_id: matchIdParam || null,
          statement: statement.trim() || null,
        }),
      });
      setStatement("");
      setResultBanner(
        created.status === "verified"
          ? "Claim created! Messaging and your Pickup QR / 6-digit handover code are now unlocked."
          : "Claim created. Answer the verification questions below to unlock messaging & Pickup QR."
      );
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
      [claimId]: { ...(prev[claimId] ?? {}), [questionId]: value },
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
      const res = await apiFetch<VerificationAttemptResult>(`/claims/${claim.id}/verify`, {
        method: "POST",
        body: JSON.stringify({ answers }),
      });
      setResultBanner(res.message);
      await loadClaims();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Verification request failed.");
    } finally {
      setVerifyingId(null);
    }
  }

  async function handleMarkReturned(claimId: string, isClaimant: boolean) {
    setError(null);
    try {
      await apiFetch(`/claims/${claimId}/mark-returned`, { method: "POST" });
      setResultBanner(
        isClaimant
          ? "Item marked as received! Glad you got it back."
          : "Item marked as returned! Thank you for returning it."
      );
      await loadClaims();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update item status.");
    }
  }

  if (!authLoading && isAdmin) {
    return (
      <section className="glass-card mx-auto my-12 max-w-xl rounded-2xl p-10 text-center">
        <h1 className="text-2xl font-bold text-white">Student page</h1>
        <p className="mt-2 text-sm text-zinc-400">
          Use the Claims Queue inside the Admin Console to review, approve, or reject student claims.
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
          Sign in to submit claims and complete ownership verification.
        </p>
        <Link href="/login" className="btn-gradient mt-6 inline-block rounded-lg px-5 py-2.5 text-sm font-semibold">
          Go to sign in
        </Link>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="section-eyebrow">Ownership verification</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Claims &amp; Handover
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Verify ownership with salted-hash answers, then complete handoff using Pickup QR / OTP.
          </p>
        </div>
        {claims.length > 0 && (
          <div className="inline-flex rounded-full border border-white/10 bg-white/[0.03] p-1">
            {(
              [
                { id: "active", label: "Active" },
                { id: "past", label: "Completed" },
                { id: "all", label: "All" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  filter === opt.id
                    ? "bg-white/15 text-white"
                    : "text-zinc-400 hover:text-zinc-100"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {resultBanner && (
        <div role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          {resultBanner}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      {foundItemIdParam &&
        !claims.some(
          (c) => c.found_item_id === foundItemIdParam && c.claimant_id === user?.id
        ) && (
        <form onSubmit={handleCreateClaim} className="glass-card rounded-2xl border-white/25 p-6">
          <h2 className="text-base font-semibold text-white">
            Start a claim{targetItem ? `: ${targetItem.title}` : " for this matched item"}
          </h2>
          <p className="mt-1 text-xs text-zinc-400">
            {targetItem
              ? `Found at ${targetItem.found_location} · Click Submit claim below to load its verification questions.`
              : "Provide a brief statement describing why you believe this item is yours."}
          </p>
          <textarea
            rows={2}
            value={statement}
            onChange={(e) => setStatement(e.target.value)}
            placeholder="Optional ownership statement…"
            className="form-input mt-3 px-3.5 py-2.5 text-sm"
          />
          <button
            type="submit"
            disabled={creating}
            className="btn-gradient mt-3 inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold"
          >
            {creating && <Loader2 className="h-4 w-4 animate-spin" />}
            Submit claim
          </button>
        </form>
      )}

      {loading ? (
        <p className="text-sm text-zinc-500">Loading claims…</p>
      ) : claims.length === 0 ? (
        <div className="glass-card rounded-2xl border-dashed p-10 text-center">
          <Lock className="mx-auto h-10 w-10 text-zinc-600" />
          <p className="mt-3 text-sm font-medium text-zinc-200">No active claims</p>
          <p className="mt-1 text-xs text-zinc-500">
            Visit{" "}
            <Link href="/matches" className="font-semibold text-white hover:underline">
              AI Matches
            </Link>{" "}
            to discover a candidate item and start a claim.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {[
            {
              heading: "Active claims",
              visible: filter === "active" || filter === "all",
              list: claims.filter(
                (c) => !["completed", "rejected", "cancelled"].includes(c.status)
              ),
            },
            {
              heading: "Past / completed claims",
              visible: filter === "past" || filter === "all",
              list: claims.filter((c) =>
                ["completed", "rejected", "cancelled"].includes(c.status)
              ),
            },
          ]
            .filter((group) => group.visible && group.list.length > 0)
            .map((group) => (
              <div key={group.heading} className="space-y-3">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  {group.heading} ({group.list.length})
                </h2>
                {group.list.map((claim) => {
                  const isClaimant = user?.id === claim.claimant_id;
                  return (
                    <article
                      key={claim.id}
                      className={`glass-card rounded-2xl p-6 ${
                        claim.status === "completed" ? "opacity-80" : ""
                      }`}
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <span
                            className={`status-pill ${
                              claim.status === "completed" || claim.status === "verified"
                                ? "status-pill-success"
                                : claim.status === "rejected" || claim.status === "cancelled"
                                ? "status-pill-danger"
                                : "status-pill-warn"
                            }`}
                          >
                            {claim.status === "completed"
                              ? isClaimant
                                ? "Received"
                                : "Returned"
                              : claim.status.replace("_", " ")}
                          </span>
                          <h2 className="mt-2.5 text-lg font-semibold text-white">
                            {claim.found_item_title ?? "Found item claim"}
                          </h2>
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
                            <span className="text-zinc-200">1. Claimed</span>
                            <span className="text-zinc-600">→</span>
                            <span className={claim.status === "verified" || claim.status === "completed" ? "text-emerald-300" : "text-zinc-200"}>
                              2. Verify
                            </span>
                            <span className="text-zinc-600">→</span>
                            <span className={claim.status === "completed" ? "text-emerald-300" : claim.status === "verified" ? "text-zinc-200" : "text-zinc-600"}>
                              3. Handover QR
                            </span>
                            <span className="text-zinc-700">|</span>
                            <span>
                              Attempts: {claim.attempt_count}/{claim.max_attempts}
                            </span>
                          </div>
                        </div>

                        {(claim.status === "verified" || claim.status === "completed") && (
                          <div className="flex flex-wrap gap-2">
                            <Link
                              href={`/messages?claimId=${claim.id}`}
                              className="btn-gradient inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold"
                            >
                              <MessageSquareLock className="h-3.5 w-3.5" />
                              Open messages
                            </Link>
                            {claim.status !== "completed" && (
                              <button
                                type="button"
                                onClick={() => handleMarkReturned(claim.id, isClaimant)}
                                className="btn-outline-glass inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {isClaimant ? "Mark received" : "Mark returned"}
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {claim.status === "verified" && (
                        <PickupQrPanel
                          claimId={claim.id}
                          isClaimant={isClaimant}
                          onConfirmed={() => {
                            setResultBanner(
                              isClaimant
                                ? "Item marked as received!"
                                : "Handover code verified — item marked as returned!"
                            );
                            void loadClaims();
                          }}
                        />
                      )}

                      {claim.cooldown_until && new Date(claim.cooldown_until) > new Date() && (
                        <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                          <ShieldAlert className="h-4 w-4 shrink-0" />
                          <span>
                            Cooldown active until {new Date(claim.cooldown_until).toLocaleTimeString()}.
                          </span>
                        </div>
                      )}

                      {isClaimant &&
                        claim.status === "pending_verification" &&
                        claim.questions.length > 0 && (
                          <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
                            <p className="text-xs font-semibold text-zinc-200">
                              Answer the verification questions to prove ownership:
                            </p>
                            {claim.questions.map((q) => (
                              <div key={q.id}>
                                <label className="mb-1 block text-xs font-medium text-zinc-400">
                                  {q.prompt}
                                </label>
                                <input
                                  type="text"
                                  value={answerDrafts[claim.id]?.[q.id] ?? ""}
                                  onChange={(e) => updateAnswer(claim.id, q.id, e.target.value)}
                                  className="form-input px-3 py-2 text-sm"
                                  placeholder="Your answer"
                                />
                              </div>
                            ))}
                            <button
                              type="button"
                              disabled={verifyingId === claim.id}
                              onClick={() => handleVerify(claim)}
                              className="btn-gradient inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold"
                            >
                              {verifyingId === claim.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                              Submit answers for verification
                            </button>
                          </div>
                        )}
                    </article>
                  );
                })}
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

export default function ClaimsPage() {
  return (
    <Suspense fallback={<div className="py-12 text-sm text-zinc-500">Loading claims…</div>}>
      <ClaimsContent />
    </Suspense>
  );
}
