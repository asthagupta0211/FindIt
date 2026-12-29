"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import QRCode from "react-qr-code";
import { CheckCircle2, Loader2, Lock, MessageSquareLock, QrCode, ShieldAlert } from "lucide-react";
import {
  apiFetch,
  ApiError,
  type ClaimRecord,
  type HandoverCodeResponse,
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
  const [handoverCodes, setHandoverCodes] = useState<Record<string, HandoverCodeResponse>>({});
  const [confirmInputs, setConfirmInputs] = useState<Record<string, string>>({});
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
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
    if (user) loadClaims();
    else if (!authLoading) setLoading(false);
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

  async function handleShowHandoverCode(claimId: string) {
    setError(null);
    try {
      const code = await apiFetch<HandoverCodeResponse>(`/claims/${claimId}/handover-code`);
      setHandoverCodes((prev) => ({ ...prev, [claimId]: code }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load pickup QR code.");
    }
  }

  async function handleConfirmHandover(claimId: string) {
    const code = (confirmInputs[claimId] ?? "").trim();
    if (!code) {
      setError("Enter the 6-digit pickup code shown by the verified owner.");
      return;
    }
    setConfirmingId(claimId);
    setError(null);
    setResultBanner(null);
    try {
      await apiFetch(`/claims/${claimId}/confirm-handover`, {
        method: "POST",
        body: JSON.stringify({ code }),
      });
      setResultBanner("Handover QR code verified — item return officially completed!");
      await loadClaims();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Invalid pickup code.");
    } finally {
      setConfirmingId(null);
    }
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
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
          Claims &amp; Ownership Verification
        </h1>
        <p className="mt-1 text-sm text-zinc-400">
          Answers are checked against salted hashes on the backend. Private details are never
          exposed to the browser.
        </p>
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

      {foundItemIdParam && (
        <form onSubmit={handleCreateClaim} className="glass-card rounded-2xl p-6">
          <h2 className="text-base font-semibold text-white">Start a claim for this matched item</h2>
          <p className="mt-1 text-xs text-zinc-400">
            Provide a brief statement describing why you believe this item is yours.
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
        <div className="space-y-4">
          {claims.map((claim) => {
            const isClaimant = user?.id === claim.claimant_id;
            return (
              <article key={claim.id} className="glass-card rounded-2xl p-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <span className="inline-flex items-center rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-200">
                      {claim.status.replace("_", " ")}
                    </span>
                    <h2 className="mt-2 text-lg font-semibold text-white">
                      {claim.found_item_title ?? "Found item claim"}
                    </h2>
                    <p className="mt-1 text-xs text-zinc-400">
                      Attempts used: {claim.attempt_count} / {claim.max_attempts}
                      {claim.requires_admin_review && " · Admin review required"}
                    </p>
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
                      {claim.status === "verified" && isClaimant && (
                        <button
                          type="button"
                          onClick={() => handleShowHandoverCode(claim.id)}
                          className="btn-outline-glass inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                          Pickup QR
                        </button>
                      )}
                      {claim.status !== "completed" && !isClaimant && (
                        <button
                          type="button"
                          onClick={() => handleMarkReturned(claim.id)}
                          className="btn-outline-glass inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Mark returned
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {claim.status === "verified" && isClaimant && handoverCodes[claim.id] && (
                  <div className="mt-4 flex flex-col items-center gap-4 rounded-2xl border border-white/15 bg-black/40 p-5 sm:flex-row">
                    <div className="rounded-xl bg-white p-3">
                      <QRCode value={handoverCodes[claim.id].qr_payload} size={112} />
                    </div>
                    <div className="text-center sm:text-left">
                      <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        Zero-Trust Pickup Handover Code
                      </p>
                      <p className="mt-1 font-mono text-3xl font-bold tracking-[0.25em] text-white">
                        {handoverCodes[claim.id].code}
                      </p>
                      <p className="mt-1 text-xs text-zinc-400">
                        Show this QR or 6-digit code to the finder when collecting your item.
                      </p>
                    </div>
                  </div>
                )}

                {claim.status === "verified" && !isClaimant && (
                  <div className="mt-4 rounded-2xl border border-white/15 bg-black/35 p-4">
                    <p className="text-xs font-semibold text-zinc-200">
                      Verify owner&rsquo;s pickup code to complete return
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <input
                        type="text"
                        maxLength={64}
                        value={confirmInputs[claim.id] ?? ""}
                        onChange={(e) =>
                          setConfirmInputs((prev) => ({ ...prev, [claim.id]: e.target.value }))
                        }
                        placeholder="Enter 6-digit code or scanned QR payload"
                        className="form-input min-w-[200px] flex-1 px-3 py-2 font-mono text-sm"
                      />
                      <button
                        type="button"
                        disabled={confirmingId === claim.id}
                        onClick={() => handleConfirmHandover(claim.id)}
                        className="btn-gradient inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold"
                      >
                        {confirmingId === claim.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        Confirm handover
                      </button>
                    </div>
                  </div>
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
