"use client";

import Link from "next/link";
import { useState } from "react";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2, Lock, Plus, Sparkles, Trash2, CheckCircle2 } from "lucide-react";
import {
  analyzeItemImage,
  apiFetch,
  ApiError,
  ITEM_CATEGORIES,
  type ExtractedItemAttributes,
  type FoundItem,
} from "@/lib/api";
import { ItemImageUpload } from "@/components/item-image-upload";
import { useAuth } from "@/hooks/use-auth";

const foundItemSchema = z.object({
  title: z.string().min(2, "Enter a short item title.").max(120),
  category: z.string().min(2, "Select a category."),
  color: z.string().max(60).optional(),
  brand: z.string().max(80).optional(),
  material: z.string().max(80).optional(),
  shape: z.string().max(80).optional(),
  description: z.string().max(1000).optional(),
  found_location: z.string().min(2, "Enter where you found the item.").max(160),
  found_date: z.string().min(1, "Select the date found."),
  found_time_approx: z.string().max(60).optional(),
  contact_preference: z.enum(["in_app_only", "campus_desk"]),
  estimated_value_tier: z.enum(["low", "standard", "high"]),
  private_notes: z.string().max(1000).optional(),
  is_high_value: z.boolean().optional(),
  verification_questions: z
    .array(
      z.object({
        prompt: z.string().min(5, "Question must be at least 5 characters."),
        answer: z.string().min(1, "Provide the expected answer."),
      })
    )
    .max(5),
});

type FoundItemFormValues = z.infer<typeof foundItemSchema>;

export default function ReportFoundPage() {
  const { user, loading: authLoading } = useAuth();
  const [imagePath, setImagePath] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiAttributes, setAiAttributes] = useState<ExtractedItemAttributes | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [createdItem, setCreatedItem] = useState<FoundItem | null>(null);

  const today = new Date().toISOString().split("T")[0];

  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FoundItemFormValues>({
    resolver: zodResolver(foundItemSchema),
    defaultValues: {
      category: "unknown",
      found_date: today,
      contact_preference: "in_app_only",
      estimated_value_tier: "standard",
      is_high_value: false,
      verification_questions: [],
    },
  });

  const { fields, append, remove } = useFieldArray({
    control,
    name: "verification_questions",
  });

  async function handleAnalyzeWithGemma() {
    if (!selectedFile) return;
    setAiError(null);
    setAnalyzing(true);
    try {
      const extracted = await analyzeItemImage(selectedFile);
      setAiAttributes(extracted);
      // Pre-fill editable fields so the finder can review and correct before publishing
      if (extracted.title_suggestion) {
        setValue("title", extracted.title_suggestion);
      }
      if (extracted.category && extracted.category !== "unknown") {
        setValue("category", extracted.category);
      }
      if (extracted.colors?.length) {
        setValue("color", extracted.colors.join(", "));
      }
      if (extracted.brand && extracted.brand.toLowerCase() !== "unknown") {
        setValue("brand", extracted.brand);
      }
      if (extracted.material && extracted.material.toLowerCase() !== "unknown") {
        setValue("material", extracted.material);
      }
      if (extracted.shape && extracted.shape.toLowerCase() !== "unknown") {
        setValue("shape", extracted.shape);
      }
    } catch (err) {
      setAiError(
        err instanceof ApiError
          ? err.message
          : "Gemma 4 analysis failed. Check that GOOGLE_API_KEY is configured on the backend."
      );
    } finally {
      setAnalyzing(false);
    }
  }

  async function onSubmit(values: FoundItemFormValues) {
    setServerError(null);
    try {
      const created = await apiFetch<FoundItem>("/items/found", {
        method: "POST",
        body: JSON.stringify({
          ...values,
          image_path: imagePath,
          ai_features: aiAttributes,
        }),
      });
      setCreatedItem(created);
      reset();
      setImagePath(null);
      setSelectedFile(null);
      setAiAttributes(null);
    } catch (err) {
      setServerError(
        err instanceof ApiError
          ? err.message
          : "Could not submit found item report. Check that the backend API is running."
      );
    }
  }

  if (!authLoading && !user) {
    return (
      <section className="mx-auto max-w-xl px-4 py-16 text-center sm:px-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <h1 className="text-2xl font-bold text-slate-900">Sign in required</h1>
          <p className="mt-2 text-sm text-slate-600">
            Please sign in with your college account to report a found item.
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
            Found item reported
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            <strong>{createdItem.title}</strong> has been saved to your campus
            listings. Any private verification details and answers were stored
            separately and securely hashed.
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
          Report a found item
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Upload a clear photo and public details. Keep hidden marks in the
          private verification section below so only the real owner can claim it.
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
            label="Item photograph"
            helperText="Upload a clear photo (JPEG, PNG, or WebP, max 5 MB), then run Gemma 4 to pre-fill attributes."
            onUploaded={(path) => setImagePath(path)}
            onFileSelected={(file) => {
              setSelectedFile(file);
              setAiError(null);
              if (!file) setAiAttributes(null);
            }}
          />

          {selectedFile && (
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="flex items-center gap-2 text-sm font-semibold text-indigo-900">
                    <Sparkles className="h-4 w-4 text-brand-600" aria-hidden="true" />
                    Google Gemma 4 image analysis
                  </p>
                  <p className="mt-0.5 text-xs text-indigo-800">
                    Extract category, color, brand, shape, material, and visible text.
                    You can edit any field before publishing.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={handleAnalyzeWithGemma}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
                >
                  {analyzing ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Analyzing…
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      {aiAttributes ? "Re-analyze photo" : "Analyze with Gemma 4"}
                    </>
                  )}
                </button>
              </div>

              {aiError && (
                <div
                  role="alert"
                  className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
                >
                  {aiError}
                </div>
              )}

              {aiAttributes && (
                <div className="mt-3 rounded-xl border border-indigo-200 bg-white p-3.5 text-xs text-slate-700">
                  <p className="font-semibold text-slate-900">
                    Extracted by {aiAttributes.model_name}
                    {aiAttributes.confidence !== null &&
                    aiAttributes.confidence !== undefined
                      ? ` · Confidence: ${Math.round(aiAttributes.confidence * 100)}%`
                      : ""}
                  </p>
                  {aiAttributes.summary && aiAttributes.summary !== "unknown" && (
                    <p className="mt-1 text-slate-600">{aiAttributes.summary}</p>
                  )}
                  <dl className="mt-2 grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
                    <div>
                      <dt className="font-medium text-slate-500">Visible text</dt>
                      <dd className="text-slate-900">{aiAttributes.visible_text}</dd>
                    </div>
                    <div>
                      <dt className="font-medium text-slate-500">Shape</dt>
                      <dd className="text-slate-900">{aiAttributes.shape}</dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="font-medium text-slate-500">Distinguishing marks</dt>
                      <dd className="text-slate-900">
                        {aiAttributes.distinguishing_marks.length
                          ? aiAttributes.distinguishing_marks.join(", ")
                          : "None clearly visible"}
                      </dd>
                    </div>
                  </dl>
                  <p className="mt-2 text-[11px] text-slate-500">
                    Fields below have been pre-filled. Please verify or correct anything before publishing.
                  </p>
                </div>
              )}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="title" className="block text-sm font-medium text-slate-700">
                Item title *
              </label>
              <input
                id="title"
                type="text"
                {...register("title")}
                placeholder="e.g., Black leather wallet"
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
                Primary color
              </label>
              <input
                id="color"
                type="text"
                {...register("color")}
                placeholder="e.g., Black, Navy blue"
                className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
              />
            </div>

            <div>
              <label htmlFor="brand" className="block text-sm font-medium text-slate-700">
                Brand (if visible)
              </label>
              <input
                id="brand"
                type="text"
                {...register("brand")}
                placeholder="e.g., Apple, Fossil, Hydro Flask"
                className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
              />
            </div>

            <div>
              <label htmlFor="material" className="block text-sm font-medium text-slate-700">
                Material / Shape
              </label>
              <input
                id="material"
                type="text"
                {...register("material")}
                placeholder="e.g., Leather, metal, cylindrical"
                className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="found_location" className="block text-sm font-medium text-slate-700">
                Campus location found *
              </label>
              <input
                id="found_location"
                type="text"
                {...register("found_location")}
                placeholder="e.g., Central Library 2nd Floor Study Area"
                className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
              />
              {errors.found_location && (
                <p className="mt-1 text-xs text-red-600">{errors.found_location.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="found_date" className="block text-sm font-medium text-slate-700">
                Date found *
              </label>
              <input
                id="found_date"
                type="date"
                {...register("found_date")}
                className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
              />
            </div>

            <div>
              <label htmlFor="found_time_approx" className="block text-sm font-medium text-slate-700">
                Approximate time
              </label>
              <input
                id="found_time_approx"
                type="text"
                {...register("found_time_approx")}
                placeholder="e.g., Around 3:30 PM"
                className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
              />
            </div>

            <div>
              <label htmlFor="contact_preference" className="block text-sm font-medium text-slate-700">
                Contact preference
              </label>
              <select
                id="contact_preference"
                {...register("contact_preference")}
                className="mt-1.5 block w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
              >
                <option value="in_app_only">Secure in-app messaging after verification</option>
                <option value="campus_desk">Handed over to campus lost &amp; found desk</option>
              </select>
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
                <option value="low">Low (stationery, bottle, umbrella)</option>
                <option value="standard">Standard (bag, keys, clothing)</option>
                <option value="high">High (phone, laptop, wallet — triggers admin review)</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="description" className="block text-sm font-medium text-slate-700">
                Public description (optional)
              </label>
              <textarea
                id="description"
                rows={3}
                {...register("description")}
                placeholder="General condition or context — do NOT include secret identifying marks here."
                className="mt-1.5 block w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
              <Lock className="h-4 w-4" aria-hidden="true" />
              Private identifying details (never shown publicly)
            </div>
            <p className="mt-1 text-xs text-amber-800">
              Stored in a restricted database table for ownership verification only.
            </p>

            <textarea
              rows={2}
              {...register("private_notes")}
              placeholder="e.g., Scratch on bottom-right corner, anime sticker inside lid, initials engraved on clasp"
              className="mt-3 block w-full rounded-xl border border-amber-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100"
            />

            <div className="mt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-amber-900">
                  Verification questions (answers hashed with scrypt)
                </span>
                <button
                  type="button"
                  disabled={fields.length >= 5}
                  onClick={() => append({ prompt: "", answer: "" })}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add question
                </button>
              </div>

              <div className="mt-3 space-y-3">
                {fields.map((field, index) => (
                  <div
                    key={field.id}
                    className="grid gap-2 rounded-xl border border-amber-200 bg-white p-3 sm:grid-cols-[1fr_1fr_auto]"
                  >
                    <input
                      type="text"
                      {...register(`verification_questions.${index}.prompt`)}
                      placeholder="Question (e.g., What sticker is inside?)"
                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-brand-600"
                    />
                    <input
                      type="text"
                      {...register(`verification_questions.${index}.answer`)}
                      placeholder="Expected exact answer"
                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-brand-600"
                    />
                    <button
                      type="button"
                      onClick={() => remove(index)}
                      aria-label="Remove question"
                      className="inline-flex items-center justify-center rounded-lg px-2 text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
          >
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Publish found item report
          </button>
        </form>
      </div>
    </section>
  );
}
