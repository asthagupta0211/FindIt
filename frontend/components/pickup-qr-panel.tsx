"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Check, CheckCircle2, Copy, KeyRound, Loader2, QrCode, ShieldCheck } from "lucide-react";
import { apiFetch, ApiError, type PickupCodeResponse } from "@/lib/api";

interface PickupQrPanelProps {
  claimId: string;
  isClaimant: boolean;
  onConfirmed?: () => void;
}

export function PickupQrPanel({ claimId, isClaimant, onConfirmed }: PickupQrPanelProps) {
  const [pickup, setPickup] = useState<PickupCodeResponse | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(isClaimant);
  const [codeInput, setCodeInput] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!isClaimant) return;
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<PickupCodeResponse>(`/claims/${claimId}/pickup-code`)
      .then(async (resp) => {
        if (!active) return;
        setPickup(resp);
        const url = await QRCode.toDataURL(resp.qr_payload, {
          width: 220,
          margin: 2,
          color: { dark: "#09090b", light: "#ffffff" },
        });
        if (active) setQrDataUrl(url);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : "Could not load Pickup QR.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [claimId, isClaimant]);

  async function handleCopy() {
    if (!pickup) return;
    try {
      await navigator.clipboard.writeText(pickup.otp_code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!codeInput.trim()) return;
    setConfirming(true);
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/claims/${claimId}/confirm-pickup`, {
        method: "POST",
        body: JSON.stringify({ otp_code: codeInput.trim() }),
      });
      setSuccess("Handover verified! Item is now marked as Returned.");
      setCodeInput("");
      onConfirmed?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Invalid handover code.");
    } finally {
      setConfirming(false);
    }
  }

  if (success) {
    return (
      <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-200">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        <span>{success}</span>
      </div>
    );
  }

  if (isClaimant) {
    return (
      <div className="mt-4 rounded-2xl border border-white/15 bg-black/40 p-5">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
          <QrCode className="h-4 w-4 text-zinc-100" />
          Your Verified Pickup QR &amp; Handover Code
        </div>
        <p className="mt-1 text-xs text-zinc-400">
          Show this QR or read the 6-digit code to the finder <strong>only</strong> when receiving your item in person.
        </p>

        {loading && (
          <div className="mt-4 inline-flex items-center gap-2 text-xs text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            Generating pickup QR…
          </div>
        )}

        {error && (
          <p role="alert" className="mt-3 text-xs text-red-300">
            {error}
          </p>
        )}

        {pickup && (
          <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row">
            {qrDataUrl && (
              <div className="rounded-xl bg-white p-2 shadow-lg">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrDataUrl}
                  alt={`Pickup QR code for claim ${claimId}`}
                  className="h-36 w-36"
                />
              </div>
            )}
            <div className="flex-1 text-center sm:text-left">
              <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                6-Digit Handover OTP
              </p>
              <p className="mt-1 font-mono text-3xl font-bold tracking-[0.28em] text-white">
                {pickup.otp_code.slice(0, 3)} {pickup.otp_code.slice(3)}
              </p>
              <button
                type="button"
                onClick={handleCopy}
                className="btn-outline-glass mt-3 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied!" : "Copy 6-digit code"}
              </button>
              <p className="mt-2 flex items-center justify-center gap-1 text-[11px] text-zinc-500 sm:justify-start">
                <ShieldCheck className="h-3.5 w-3.5" />
                HMAC-protected · Valid until handover is confirmed
              </p>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <form
      onSubmit={handleConfirm}
      className="mt-4 rounded-2xl border border-white/15 bg-black/40 p-4"
    >
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
        <KeyRound className="h-4 w-4 text-zinc-100" />
        Confirm In-Person Handover (Pickup QR / OTP)
      </div>
      <p className="mt-1 text-xs text-zinc-400">
        Ask the owner for their 6-digit handover code (or paste the scanned QR text) to verify return and log audit proof.
      </p>
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-300">
          {error}
        </p>
      )}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          value={codeInput}
          onChange={(e) => setCodeInput(e.target.value)}
          placeholder="Enter 6-digit code or scanned FINDIT:PICKUP:..."
          className="form-input flex-1 px-3 py-2 font-mono text-sm tracking-wider"
        />
        <button
          type="submit"
          disabled={confirming || codeInput.trim().length < 6}
          className="btn-gradient inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold"
        >
          {confirming && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Verify &amp; Mark Returned
        </button>
      </div>
    </form>
  );
}
