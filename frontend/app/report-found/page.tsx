"use client";

import Link from "next/link";
import { useState } from "react";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { CheckCircle2, Loader2, Lock, Plus, Sparkles, Trash2 } from "lucide-react";
import {
  analyzeItemImage,
  apiFetch,
  ApiError,
  ITEM_CATEGORIES,
  type ExtractedItemAttributes,
  type FoundItem,
} from "@/lib/api";
import { ItemImageUpload } from "@/components/item-image-upload";
import { CampusZonePicker } from "@/components/campus-zone-map";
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
  const [suggestingQuestions, setSuggestingQuestions] = useState(false);
  const [suggestError, setSuggestError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [createdItem, setCreatedItem] = useState<FoundItem | null>(null);

  const today = new Date().toISOString().split("T")[0];

  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    watch,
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

  const { fields, append, remove, replace } = useFieldArray({
    control,
    name: "verification_questions",
  });

  const currentLocation = watch("found_location");
  const currentPrivateNotes = watch("private_notes");
  const currentTitle = watch("title");
  const currentCategory = watch("category");
  const currentDescription = watch("description");

  async function handleSuggestQuestions() {
    if (!currentPrivateNotes || currentPrivateNotes.trim().length < 5) {
      setSuggestError("Enter at least a short private identifying detail above first.");
      return;
    }
    setSuggestError(null);
    setSuggestingQuestions(true);
    try {
      const resp = await apiFetch<{ model_name: string; questions: { prompt: string; answer: string }[] }>(
        "/items/suggest-questions",
        {
          method: "POST",
          body: JSON.stringify({
            title: currentTitle || "item",
            category: currentCategory || "unknown",
            public_description: currentDescription || null,
            private_notes: currentPrivateNotes.trim(),
          }),
        }
      );
      if (resp.questions.length) {
        replace(resp.questions);
      }
    } catch (err) {
      setSuggestError(
        err instanceof ApiError
          ? err.message
          : "Could not suggest questions. Ensure Gemma 4 is available on the backend."
      );
    } finally {
      setSuggestingQuestions(false);
    }
  }

  async function handleAnalyzeWithGemma() {
    if (!selectedFile) return;
    setAiError(null);
    setAnalyzing(true);
    try {
      const extracted = await analyzeItemImage(selectedFile);
      setAiAttributes(extracted);
      if (extracted.title_suggestion) setValue("title", extracted.title_suggestion);
      if (extracted.category && extracted.category !== "unknown") setValue("category", extracted.category);
      if (extracted.colors?.length) setValue("color", extracted.colors.join(", "));
      if (extracted.brand && extracted.brand.toLowerCase() !== "unknown") setValue("brand", extracted.brand);
      if (extracted.material && extracted.material.toLowerCase() !== "unknown") setValue("material", extracted.material);
      if (extracted.shape && extracted.shape.toLowerCase() !== "unknown") setValue("shape", extracted.shape);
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
      <section className="glass-card mx-auto my-12 max-w-xl rounded-2xl p-10 text-center">
        <h1 className="text-2xl font-bold text-white">Sign in required</h1>
        <p className="mt-2 text-sm text-zinc-400">
          Please sign in with your college account to report a found item.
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
        <h1 className="mt-4 text-2xl font-bold text-white">Found item reported</h1>
        <p className="mt-2 text-sm text-zinc-400">
          <strong className="text-zinc-100">{createdItem.title}</strong> has been saved. Any private
          verification details and answers were hashed separately with scrypt.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href="/dashboard" className="btn-gradient rounded-lg px-5 py-2.5 text-sm font-semibold">
            View dashboard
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
      <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">Report a found item</h1>
      <p className="mt-1.5 text-sm text-zinc-400">
        Upload a clear photo for Gemma 4 analysis. Keep hidden marks in the private verification
        section below so only the real owner can claim it.
      </p>

      {serverError && (
        <div role="alert" className="mt-5 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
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
          <div className="rounded-2xl border border-white/15 bg-white/[0.03] p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                  <Sparkles className="h-4 w-4 text-zinc-200" aria-hidden="true" />
                  Google Gemma 4 image analysis
                </p>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Extract category, color, brand, shape, material, and visible text. Edit any field
                  before publishing.
                </p>
              </div>
              <button
                type="button"
                disabled={analyzing}
                onClick={handleAnalyzeWithGemma}
                className="btn-gradient inline-flex shrink-0 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold"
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
              <div role="alert" className="mt-3 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                {aiError}
              </div>
            )}

            {aiAttributes && (
              <div className="mt-3 rounded-xl border border-white/10 bg-black/40 p-3.5 text-xs text-zinc-300">
                <p className="font-semibold text-white">
                  Extracted by {aiAttributes.model_name}
                  {aiAttributes.confidence !== null && aiAttributes.confidence !== undefined
                    ? ` · Confidence: ${Math.round(aiAttributes.confidence * 100)}%`
                    : ""}
                </p>
                {aiAttributes.summary && aiAttributes.summary !== "unknown" && (
                  <p className="mt-1 text-zinc-400">{aiAttributes.summary}</p>
                )}
                <dl className="mt-2 grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
                  <div>
                    <dt className="font-medium text-zinc-500">Visible text</dt>
                    <dd className="text-zinc-200">{aiAttributes.visible_text}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-zinc-500">Shape</dt>
                    <dd className="text-zinc-200">{aiAttributes.shape}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="font-medium text-zinc-500">Distinguishing marks</dt>
                    <dd className="text-zinc-200">
                      {aiAttributes.distinguishing_marks.length
                        ? aiAttributes.distinguishing_marks.join(", ")
                        : "None clearly visible"}
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="title" className="mb-1.5 block text-xs font-medium text-zinc-300">
              Item title *
            </label>
            <input id="title" type="text" {...register("title")} placeholder="e.g., Black leather wallet" className="form-input px-3.5 py-2.5 text-sm" />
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
              Primary color
            </label>
            <input id="color" type="text" {...register("color")} placeholder="e.g., Black, Navy blue" className="form-input px-3.5 py-2.5 text-sm" />
          </div>

          <div>
            <label htmlFor="brand" className="mb-1.5 block text-xs font-medium text-zinc-300">
              Brand (if visible)
            </label>
            <input id="brand" type="text" {...register("brand")} placeholder="e.g., Apple, Fossil" className="form-input px-3.5 py-2.5 text-sm" />
          </div>

          <div>
            <label htmlFor="material" className="mb-1.5 block text-xs font-medium text-zinc-300">
              Material / Shape
            </label>
            <input id="material" type="text" {...register("material")} placeholder="e.g., Leather, metal" className="form-input px-3.5 py-2.5 text-sm" />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="found_location" className="mb-1.5 block text-xs font-medium text-zinc-300">
              Campus location found *
            </label>
            <div className="mb-2">
              <CampusZonePicker
                selected={currentLocation}
                onSelect={(zone) => setValue("found_location", zone, { shouldValidate: true })}
              />
            </div>
            <input id="found_location" type="text" {...register("found_location")} placeholder="e.g., Central Library 2nd Floor" className="form-input px-3.5 py-2.5 text-sm" />
            {errors.found_location && <p className="mt-1 text-xs text-red-300">{errors.found_location.message}</p>}
          </div>

          <div>
            <label htmlFor="found_date" className="mb-1.5 block text-xs font-medium text-zinc-300">
              Date found *
            </label>
            <input id="found_date" type="date" {...register("found_date")} className="form-input px-3.5 py-2.5 text-sm" />
          </div>

          <div>
            <label htmlFor="found_time_approx" className="mb-1.5 block text-xs font-medium text-zinc-300">
              Approximate time
            </label>
            <input id="found_time_approx" type="text" {...register("found_time_approx")} placeholder="e.g., Around 3:30 PM" className="form-input px-3.5 py-2.5 text-sm" />
          </div>

          <div>
            <label htmlFor="contact_preference" className="mb-1.5 block text-xs font-medium text-zinc-300">
              Contact preference
            </label>
            <select id="contact_preference" {...register("contact_preference")} className="form-input px-3.5 py-2.5 text-sm">
              <option value="in_app_only">Secure in-app messaging after verification</option>
              <option value="campus_desk">Handed over to campus lost &amp; found desk</option>
            </select>
          </div>

          <div>
            <label htmlFor="estimated_value_tier" className="mb-1.5 block text-xs font-medium text-zinc-300">
              Estimated value tier
            </label>
            <select id="estimated_value_tier" {...register("estimated_value_tier")} className="form-input px-3.5 py-2.5 text-sm">
              <option value="low">Low (stationery, bottle, umbrella)</option>
              <option value="standard">Standard (bag, keys, clothing)</option>
              <option value="high">High (phone, laptop, wallet — admin review)</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="description" className="mb-1.5 block text-xs font-medium text-zinc-300">
              Public description (optional)
            </label>
            <textarea id="description" rows={3} {...register("description")} placeholder="General condition — do NOT include secret identifying marks here." className="form-input px-3.5 py-2.5 text-sm" />
          </div>
        </div>

        <div className="rounded-2xl border border-white/15 bg-black/35 p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Lock className="h-4 w-4 text-zinc-300" aria-hidden="true" />
            Private identifying details (never shown publicly)
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            Stored separately as salted hashes for ownership verification only.
          </p>

          <textarea
            rows={2}
            {...register("private_notes")}
            placeholder="e.g., Scratch on bottom-right corner, sticker inside lid"
            className="form-input mt-3 px-3.5 py-2.5 text-sm"
          />

          <div className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-200">
                Verification questions (scrypt hashed)
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={suggestingQuestions}
                  onClick={handleSuggestQuestions}
                  className="btn-gradient inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold"
                >
                  {suggestingQuestions ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Suggest with Gemma 4
                </button>
                <button
                  type="button"
                  disabled={fields.length >= 5}
                  onClick={() => append({ prompt: "", answer: "" })}
                  className="btn-outline-glass inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add question
                </button>
              </div>
            </div>
            {suggestError && (
              <p role="alert" className="mt-2 text-xs text-amber-200">
                {suggestError}
              </p>
            )}

            <div className="mt-3 space-y-3">
              {fields.map((field, index) => (
                <div
                  key={field.id}
                  className="grid gap-2 rounded-xl border border-white/10 bg-zinc-950/60 p-3 sm:grid-cols-[1fr_1fr_auto]"
                >
                  <input
                    type="text"
                    {...register(`verification_questions.${index}.prompt`)}
                    placeholder="Question (e.g., What sticker is inside?)"
                    className="form-input px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    {...register(`verification_questions.${index}.answer`)}
                    placeholder="Expected exact answer"
                    className="form-input px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => remove(index)}
                    aria-label="Remove question"
                    className="inline-flex items-center justify-center rounded-lg px-2 text-red-300 hover:bg-red-500/10"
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
          className="btn-gradient inline-flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold"
        >
          {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
          Publish found item report
        </button>
      </form>
    </section>
  );
}
