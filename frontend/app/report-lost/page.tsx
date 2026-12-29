"use client";

import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { CheckCircle2, Loader2 } from "lucide-react";
import { apiFetch, ApiError, ITEM_CATEGORIES, type LostItem } from "@/lib/api";
import { ItemImageUpload } from "@/components/item-image-upload";
import { useAuth } from "@/hooks/use-auth";

const lostItemSchema = z.object({
  title: z.string().min(2, "Enter a short item title.").max(120),
  category: z.string().min(2, "Select a category."),
  color: z.string().max(60).optional(),
  brand: z.string().max(80).optional(),
  distinctive_features: z.string().max(600).optional(),
  description: z.string().max(1000).optional(),
  last_known_location: z.string().min(2, "Enter last known campus location.").max(160),
  lost_date: z.string().optional(),
  lost_time_approx: z.string().max(60).optional(),
  estimated_value_tier: z.enum(["low", "standard", "high"]),
});

type LostItemFormValues = z.infer<typeof lostItemSchema>;

export default function ReportLostPage() {
  const { user, loading: authLoading } = useAuth();
  const [imagePath, setImagePath] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [createdItem, setCreatedItem] = useState<LostItem | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<LostItemFormValues>({
    resolver: zodResolver(lostItemSchema),
    defaultValues: {
      category: "unknown",
      estimated_value_tier: "standard",
    },
  });

  async function onSubmit(values: LostItemFormValues) {
    setServerError(null);
    try {
      const created = await apiFetch<LostItem>("/items/lost", {
        method: "POST",
        body: JSON.stringify({
          ...values,
          lost_date: values.lost_date || null,
          image_path: imagePath,
        }),
      });
      setCreatedItem(created);
      reset();
      setImagePath(null);
    } catch (err) {
      setServerError(
        err instanceof ApiError
          ? err.message
          : "Could not submit lost item report. Check that the backend API is running."
      );
    }
  }

  if (!authLoading && !user) {
    return (
      <section className="mx-auto max-w-xl px-4 py-16 text-center sm:px-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <h1 className="text-2xl font-bold text-slate-900">Sign in required</h1>
          <p className="mt-2 text-sm text-slate-600">
            Please sign in with your college account to report a lost item.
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

  if (createdItem) {
    return (
      <section className="mx-auto max-w-xl px-4 py-16 sm:px-6">
        <div className="rounded-2xl border border-emerald-200 bg-white p-8 text-center shadow-sm">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
          <h1 className="mt-4 text-2xl font-bold text-slate-900">
            Lost item reported
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            <strong>{createdItem.title}</strong> is now saved. Once AI matching is
            enabled in Phase 4, we will compare it against found items from your
            college.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              href="/dashboard"
              className="rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"
            >
              View dashboard
            </Link>
            <button
              type="button"
              onClick={() => setCreatedItem(null)}
              className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Report another item
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Report a lost item
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          A reference photo is optional — describing color, brand, and unique
          features helps FindIt match your item.
        </p>

        {serverError && (
          <div
            role="alert"
            className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-6" noValidate>
          <ItemImageUpload
            label="Reference photograph (optional)"
            helperText="You can submit this report even without a photograph."
            onUploaded={(path) => setImagePath(path)}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="title" className="block text-sm font-medium text-slate-700">
                Item title *
              </label>
              <input
                id="title"
                type="text"
                {...register("title")}
                placeholder="e.g., Navy blue laptop backpack"
                className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
              />
              {errors.title && (
                <p className="mt-1 text-xs text-red-600">{errors.title.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="category" className="block text-sm font-medium text-slate-700">
                Category *
              </label>
              <select
                id="category"
                {...register("category")}
                className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
              >
                {ITEM_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat.replace("_", " ").replace(/\b\w/g, (l) => l.toUpperCase())}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="color" className="block text-sm font-medium text-slate-700">
                Color
              </label>
              <input
                id="color"
                type="text"
                {...register("color")}
                placeholder="e.g., Navy blue"
                className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
              />
            </div>

            <div>
              <label htmlFor="brand" className="block text-sm font-medium text-slate-700">
                Brand
              </label>
              <input
                id="brand"
                type="text"
                {...register("brand")}
                placeholder="e.g., Wildcraft, Samsung"
                className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
              />
            </div>

            <div>
              <label htmlFor="estimated_value_tier" className="block text-sm font-medium text-slate-700">
                Estimated value tier
              </label>
              <select
                id="estimated_value_tier"
                {...register("estimated_value_tier")}
                className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
              >
                <option value="low">Low</option>
                <option value="standard">Standard</option>
                <option value="high">High</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="last_known_location" className="block text-sm font-medium text-slate-700">
                Last known campus location *
              </label>
              <input
                id="last_known_location"
                type="text"
                {...register("last_known_location")}
                placeholder="e.g., Engineering Block Canteen"
                className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
              />
              {errors.last_known_location && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.last_known_location.message}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="lost_date" className="block text-sm font-medium text-slate-700">
                Approximate date lost
              </label>
              <input
                id="lost_date"
                type="date"
                {...register("lost_date")}
                className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
              />
            </div>

            <div>
              <label htmlFor="lost_time_approx" className="block text-sm font-medium text-slate-700">
                Approximate time
              </label>
              <input
                id="lost_time_approx"
                type="text"
                {...register("lost_time_approx")}
                placeholder="e.g., Morning lecture"
                className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="distinctive_features" className="block text-sm font-medium text-slate-700">
                Distinctive features
              </label>
              <input
                id="distinctive_features"
                type="text"
                {...register("distinctive_features")}
                placeholder="e.g., Small tear on left pocket, keychain attached"
                className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="description" className="block text-sm font-medium text-slate-700">
                Additional description
              </label>
              <textarea
                id="description"
                rows={3}
                {...register("description")}
                placeholder="Any extra context that helps identify your item."
                className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
          >
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Submit lost item report
          </button>
        </form>
      </div>
    </section>
  );
}
