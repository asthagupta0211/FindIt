"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { apiFetch, ApiError, type CollegeSummary } from "@/lib/api";

const registerSchema = z.object({
  full_name: z.string().min(2, "Enter your full name."),
  email: z.string().email("Enter a valid college email address."),
  college_id: z.string().uuid("Select your college."),
  student_id: z.string().max(64).optional(),
  department: z.string().max(100).optional(),
  password: z.string().min(8, "Password must be at least 8 characters."),
});

type RegisterFormValues = z.infer<typeof registerSchema>;

export default function RegisterPage() {
  const [colleges, setColleges] = useState<CollegeSummary[]>([]);
  const [collegesError, setCollegesError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
  });

  useEffect(() => {
    let active = true;
    apiFetch<CollegeSummary[]>("/auth/colleges")
      .then((data) => {
        if (active) setColleges(data);
      })
      .catch((err) => {
        if (!active) return;
        setCollegesError(
          err instanceof ApiError
            ? err.message
            : "Could not load colleges. Ensure the backend API is running."
        );
      });
    return () => {
      active = false;
    };
  }, []);

  async function onSubmit(values: RegisterFormValues) {
    setServerError(null);
    setSuccessMessage(null);
    try {
      const resp = await apiFetch<{ message: string }>("/auth/register", {
        method: "POST",
        body: JSON.stringify(values),
      });
      setSuccessMessage(resp.message);
    } catch (err) {
      setServerError(
        err instanceof ApiError
          ? err.message
          : "Could not reach the FindIt API. Ensure the backend server is running."
      );
    }
  }

  return (
    <section className="glass-card relative mx-auto my-8 max-w-lg overflow-hidden rounded-2xl p-8 sm:p-10">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-16 left-1/2 h-32 w-64 -translate-x-1/2 rounded-full bg-white/[0.04] blur-3xl"
      />
      <div className="relative">
        <h1 className="text-3xl font-bold tracking-tight text-white">Create account</h1>
        <p className="mt-2 text-sm text-zinc-400">
          Join your campus network to report and recover lost items.
        </p>

        {collegesError && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3.5 text-sm text-amber-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{collegesError}</span>
          </div>
        )}

        {serverError && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-red-400/30 bg-red-500/10 p-3.5 text-sm text-red-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{serverError}</span>
          </div>
        )}

        {successMessage && (
          <div
            role="status"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3.5 text-sm text-emerald-200"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{successMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-7 space-y-5" noValidate>
          <div>
            <label htmlFor="full_name" className="mb-1.5 block text-xs font-medium text-zinc-400">
              Full Name *
            </label>
            <input
              id="full_name"
              type="text"
              autoComplete="name"
              {...register("full_name")}
              className="form-input px-3.5 py-2.5 text-sm"
              placeholder="Aarav Sharma"
            />
            {errors.full_name && (
              <p className="mt-1 text-xs text-red-300">{errors.full_name.message}</p>
            )}
          </div>

          <div>
            <label htmlFor="college_id" className="mb-1.5 block text-xs font-medium text-zinc-400">
              College *
            </label>
            <select
              id="college_id"
              {...register("college_id")}
              defaultValue=""
              className="form-input px-3.5 py-2.5 text-sm"
            >
              <option value="" disabled>
                {colleges.length ? "Select your college" : "No colleges loaded yet"}
              </option>
              {colleges.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.city ? ` — ${c.city}` : ""}
                </option>
              ))}
            </select>
            {errors.college_id && (
              <p className="mt-1 text-xs text-red-300">{errors.college_id.message}</p>
            )}
          </div>

          <div>
            <label htmlFor="email" className="mb-1.5 block text-xs font-medium text-zinc-400">
              College Email *
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              {...register("email")}
              className="form-input px-3.5 py-2.5 text-sm"
              placeholder="you@college.edu"
            />
            {errors.email && <p className="mt-1 text-xs text-red-300">{errors.email.message}</p>}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="student_id" className="mb-1.5 block text-xs font-medium text-zinc-400">
                Student ID (optional)
              </label>
              <input
                id="student_id"
                type="text"
                {...register("student_id")}
                className="form-input px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label htmlFor="department" className="mb-1.5 block text-xs font-medium text-zinc-400">
                Department (optional)
              </label>
              <input
                id="department"
                type="text"
                {...register("department")}
                className="form-input px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="password" className="mb-1.5 block text-xs font-medium text-zinc-400">
              Password *
            </label>
            <input
              id="password"
              type="password"
              autoComplete="new-password"
              {...register("password")}
              className="form-input px-3.5 py-2.5 text-sm"
              placeholder="Minimum 8 characters"
            />
            {errors.password && (
              <p className="mt-1 text-xs text-red-300">{errors.password.message}</p>
            )}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="btn-gradient inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"
          >
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Create account
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-zinc-400">
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-white hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </section>
  );
}
