"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, Eye, EyeOff, Loader2, Lock, LogIn, Mail } from "lucide-react";
import { apiFetch, ApiError, type AuthSession } from "@/lib/api";

const loginSchema = z.object({
  email: z.string().email("Enter a valid college email address."),
  password: z.string().min(1, "Password is required."),
});

type LoginFormValues = z.infer<typeof loginSchema>;

const DEMO_ACCOUNTS = [
  {
    label: "Demo Finder (Aarav)",
    email: "finder.demo@parul.edu",
    password: "FindItDemo@123",
    roleHint: "Report found items & confirm pickup QR",
  },
  {
    label: "Demo Owner (Priya)",
    email: "owner.demo@parul.edu",
    password: "FindItDemo@123",
    roleHint: "Report lost items, claim & show pickup QR",
  },
] as const;

export default function LoginPage() {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [demoLoading, setDemoLoading] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
  });

  async function handleDemoLogin(email: string, password: string) {
    setValue("email", email);
    setValue("password", password);
    setDemoLoading(email);
    await onSubmit({ email, password });
    setDemoLoading(null);
  }

  async function onSubmit(values: LoginFormValues) {
    setServerError(null);
    try {
      const session = await apiFetch<AuthSession>("/auth/login", {
        method: "POST",
        body: JSON.stringify(values),
      });
      window.localStorage.setItem("findit_access_token", session.access_token);
      if (session.refresh_token) {
        window.localStorage.setItem("findit_refresh_token", session.refresh_token);
      }
      window.dispatchEvent(new Event("findit-auth-changed"));
      if (session.user.role === "college_admin" || session.user.role === "super_admin") {
        router.push("/admin");
      } else {
        router.push("/dashboard");
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setServerError(err.message);
      } else {
        setServerError("Could not reach the FindIt API. Ensure the backend server is running.");
      }
    }
  }

  return (
    <section className="glass-card relative mx-auto my-8 max-w-md overflow-hidden rounded-2xl p-8 sm:p-10">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-16 left-1/2 h-32 w-64 -translate-x-1/2 rounded-full bg-white/[0.04] blur-3xl"
      />
      <div className="relative">
        <h1 className="text-3xl font-bold tracking-tight text-white">Welcome back</h1>
        <p className="mt-2 text-sm text-zinc-400">
          Sign in with your registered college email and password.
        </p>

        {serverError && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-red-400/30 bg-red-500/10 p-3.5 text-sm text-red-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{serverError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-7 space-y-6" noValidate>
          <div>
            <label htmlFor="email" className="mb-1 block text-xs font-medium text-zinc-400">
              College Email *
            </label>
            <div className="relative">
              <Mail
                className="pointer-events-none absolute left-0 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500"
                aria-hidden="true"
              />
              <input
                id="email"
                type="email"
                autoComplete="email"
                {...register("email")}
                className="underline-field w-full py-2.5 pl-7 text-sm"
                placeholder="you@college.edu"
              />
            </div>
            {errors.email && <p className="mt-1 text-xs text-red-300">{errors.email.message}</p>}
          </div>

          <div>
            <label htmlFor="password" className="mb-1 block text-xs font-medium text-zinc-400">
              Password *
            </label>
            <div className="relative">
              <Lock
                className="pointer-events-none absolute left-0 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500"
                aria-hidden="true"
              />
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                {...register("password")}
                className="underline-field w-full py-2.5 pl-7 pr-8 text-sm"
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-0 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {errors.password && (
              <p className="mt-1 text-xs text-red-300">{errors.password.message}</p>
            )}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="btn-gradient inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <LogIn className="h-4 w-4" aria-hidden="true" />
            )}
            Sign in
          </button>
        </form>

        <div className="mt-6 border-t border-white/10 pt-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Instant Demo Accounts (Parul University)
          </p>
          <div className="mt-3 grid gap-2">
            {DEMO_ACCOUNTS.map((acct) => (
              <button
                key={acct.email}
                type="button"
                disabled={isSubmitting || demoLoading !== null}
                onClick={() => handleDemoLogin(acct.email, acct.password)}
                className="btn-outline-glass flex items-center justify-between rounded-xl px-3.5 py-2.5 text-left"
              >
                <div>
                  <p className="text-xs font-semibold text-zinc-100">{acct.label}</p>
                  <p className="text-[11px] text-zinc-500">{acct.roleHint}</p>
                </div>
                {demoLoading === acct.email ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-zinc-200" />
                ) : (
                  <span className="shrink-0 rounded-full border border-white/15 bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold text-zinc-200">
                    Sign in
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        <p className="mt-6 text-center text-sm text-zinc-400">
          New to FindIt?{" "}
          <Link href="/register" className="font-semibold text-white hover:underline">
            Create an account
          </Link>
        </p>
      </div>
    </section>
  );
}
