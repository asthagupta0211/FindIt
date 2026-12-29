"use client";

import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { CheckCircle2, Loader2 } from "lucide-react";
import { apiFetch, ApiError, invalidateCachedData, ITEM_CATEGORIES, type LostItem } from "@/lib/api";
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
  const isAdmin = user?.role === "college_admin" || user?.role === "super_admin";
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
      invalidateCachedData(["my_items", "my_matches", "admin_bootstrap"]);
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

  if (!authLoading && isAdmin) {
    return (
      <section className="glass-card mx-auto my-12 max-w-xl rounded-2xl p-10 text-center">
        <h1 className="text-2xl font-bold text-white">Student page</h1>
        <p className="mt-2 text-sm text-zinc-400">
          Reporting lost items is part of the student workspace. Manage listings and claims from the Admin Console.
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
          Please sign in with your college account to report a lost item.
        </p>
        <Link href="/login" className="btn-gradient mt-6 inline-block rounded-lg px-5 py-2.5 text-sm font-semibold">
          Go to sign in
        </Link>
      </section>
    );
  }

  if (createdItem) {
    return (
      <section className="glass-card mx-auto my-12 max-w-xl rounded-2xl p-10 text-center">
        <CheckCircle2 className="mx-auto h-12 w-12 text-zinc-100" />
        <h1 className="mt-4 text-2xl font-bold text-white">Lost item reported</h1>
        <p className="mt-2 text-sm text-zinc-400">
          <strong className="text-zinc-100">{createdItem.title}</strong> is now saved. Automatic
          AI matching is running in the background and will notify you if strong candidates appear.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href="/matches" className="btn-gradient rounded-lg px-5 py-2.5 text-sm font-semibold">
            Find matches
          </Link>
          <button
            type="button"
            onClick={() => setCreatedItem(null)}
            className="btn-outline-glass rounded-lg px-5 py-2.5 text-sm font-medium"
          >
            Report another item
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="glass-card mx-auto my-4 max-w-3xl rounded-2xl p-6 sm:p-9">
      <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">Report a lost item</h1>
      <p className="mt-1.5 text-sm text-zinc-400">
        A reference photo is optional — describing color, brand, and unique features helps FindIt
        match your item.
      </p>

      {serverError && (
        <div role="alert" className="mt-5 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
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
            <label htmlFor="title" className="mb-1.5 block text-xs font-medium text-zinc-300">
              Item title *
            </label>
            <input id="title" type="text" {...register("title")} placeholder="e.g., Navy blue laptop backpack" className="form-input px-3.5 py-2.5 text-sm" />
            {errors.title && <p className="mt-1 text-xs text-red-300">{errors.title.message}</p>}
          </div>

          <div>
            <label htmlFor="category" className="mb-1.5 block text-xs font-medium text-zinc-300">
              Category *
            </label>
            <select id="category" {...register("category")} className="form-input px-3.5 py-2.5 text-sm">
              {ITEM_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat.replace("_", " ").replace(/\b\w/g, (l) => l.toUpperCase())}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="color" className="mb-1.5 block text-xs font-medium text-zinc-300">
              Color
            </label>
            <input id="color" type="text" {...register("color")} placeholder="e.g., Navy blue" className="form-input px-3.5 py-2.5 text-sm" />
          </div>

          <div>
            <label htmlFor="brand" className="mb-1.5 block text-xs font-medium text-zinc-300">
              Brand
            </label>
            <input id="brand" type="text" {...register("brand")} placeholder="e.g., Wildcraft, Samsung" className="form-input px-3.5 py-2.5 text-sm" />
          </div>

          <div>
            <label htmlFor="estimated_value_tier" className="mb-1.5 block text-xs font-medium text-zinc-300">
              Estimated value tier
            </label>
            <select id="estimated_value_tier" {...register("estimated_value_tier")} className="form-input px-3.5 py-2.5 text-sm">
              <option value="low">Low</option>
              <option value="standard">Standard</option>
              <option value="high">High</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="last_known_location" className="mb-1.5 block text-xs font-medium text-zinc-300">
              Last known campus location *
            </label>
            <input id="last_known_location" type="text" {...register("last_known_location")} placeholder="e.g., Engineering Block Canteen" className="form-input px-3.5 py-2.5 text-sm" />
            {errors.last_known_location && <p className="mt-1 text-xs text-red-300">{errors.last_known_location.message}</p>}
          </div>

          <div>
            <label htmlFor="lost_date" className="mb-1.5 block text-xs font-medium text-zinc-300">
              Approximate date lost
            </label>
            <input id="lost_date" type="date" {...register("lost_date")} className="form-input px-3.5 py-2.5 text-sm" />
          </div>

          <div>
            <label htmlFor="lost_time_approx" className="mb-1.5 block text-xs font-medium text-zinc-300">
              Approximate time
            </label>
            <input id="lost_time_approx" type="text" {...register("lost_time_approx")} placeholder="e.g., Morning lecture" className="form-input px-3.5 py-2.5 text-sm" />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="distinctive_features" className="mb-1.5 block text-xs font-medium text-zinc-300">
              Distinctive features
            </label>
            <input id="distinctive_features" type="text" {...register("distinctive_features")} placeholder="e.g., Small tear on left pocket, keychain attached" className="form-input px-3.5 py-2.5 text-sm" />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="description" className="mb-1.5 block text-xs font-medium text-zinc-300">
              Additional description
            </label>
            <textarea id="description" rows={3} {...register("description")} placeholder="Any extra context that helps identify your item." className="form-input px-3.5 py-2.5 text-sm" />
          </div>
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="btn-gradient inline-flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold"
        >
          {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
          Submit lost item report
        </button>
      </form>
    </section>
  );
}
