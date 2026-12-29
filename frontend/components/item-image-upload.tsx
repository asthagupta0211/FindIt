"use client";

import { useState } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { ApiError, uploadItemImage } from "@/lib/api";

interface ItemImageUploadProps {
  label: string;
  helperText?: string;
  required?: boolean;
  onUploaded: (imagePath: string | null, previewUrl: string | null) => void;
  onFileSelected?: (file: File | null) => void;
}

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 5 * 1024 * 1024;

export function ItemImageUpload({
  label,
  helperText = "JPEG, PNG, or WebP up to 5 MB. Stored privately inside your campus folder.",
  required = false,
  onUploaded,
  onFileSelected,
}: ItemImageUploadProps) {
  const [preview, setPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploadedPath, setUploadedPath] = useState<string | null>(null);

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    setError(null);
    if (!ALLOWED_TYPES.includes(file.type)) {
      setError("Please select a JPEG, PNG, or WebP image.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("Image must be 5 MB or smaller.");
      return;
    }

    const localUrl = URL.createObjectURL(file);
    setPreview(localUrl);
    setUploading(true);
    onFileSelected?.(file);

    try {
      const result = await uploadItemImage(file);
      setUploadedPath(result.image_path);
      onUploaded(result.image_path, result.signed_url ?? localUrl);
    } catch (err) {
      setPreview(null);
      setUploadedPath(null);
      onUploaded(null, null);
      setError(
        err instanceof ApiError
          ? err.message
          : "Upload failed. Check that you are signed in and the backend is running."
      );
    } finally {
      setUploading(false);
    }
  }

  function handleClear() {
    setPreview(null);
    setUploadedPath(null);
    setError(null);
    onUploaded(null, null);
    onFileSelected?.(null);
  }

  return (
    <div>
      <label className="block text-xs font-medium text-zinc-300">
        {label} {required && <span className="text-zinc-100">*</span>}
      </label>
      <p className="mt-1 text-xs text-zinc-500">{helperText}</p>

      {!preview ? (
        <label className="mt-2 flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-white/20 bg-black/35 px-6 py-8 text-center transition hover:border-white/40 hover:bg-white/[0.03]">
          <ImagePlus className="h-8 w-8 text-zinc-400" aria-hidden="true" />
          <span className="mt-2 text-sm font-medium text-zinc-200">
            Click to upload a photograph
          </span>
          <span className="mt-1 text-xs text-zinc-500">JPEG, PNG, or WebP</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={handleFileChange}
          />
        </label>
      ) : (
        <div className="mt-2 overflow-hidden rounded-2xl border border-white/15 bg-black/40">
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={preview}
              alt="Uploaded item preview"
              className="h-56 w-full bg-zinc-950 object-contain"
            />
            {uploading && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/70 backdrop-blur-sm">
                <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-100">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Uploading securely…
                </span>
              </div>
            )}
          </div>
          <div className="flex items-center justify-between border-t border-white/10 px-4 py-2.5 text-xs">
            <span className="truncate text-zinc-400">
              {uploading
                ? "Uploading to private storage…"
                : uploadedPath
                ? "Uploaded to private storage"
                : "Pending upload"}
            </span>
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1 font-medium text-red-300 hover:text-red-200"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Remove
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-1.5 text-xs text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}
