export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";

export interface CollegeSummary {
  id: string;
  name: string;
  slug: string;
  domain?: string | null;
  city?: string | null;
  state?: string | null;
  country: string;
}

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  role: "student" | "college_admin" | "super_admin";
  college_id?: string | null;
  student_id?: string | null;
  department?: string | null;
  is_verified: boolean;
  is_active: boolean;
}

export interface AuthSession {
  access_token: string;
  refresh_token?: string | null;
  token_type: string;
  expires_in?: number | null;
  user: UserProfile;
}

export interface ImageUploadResult {
  image_path: string;
  signed_url?: string | null;
  content_type: string;
  size_bytes: number;
}

export interface ExtractedItemAttributes {
  model_name: string;
  category: string;
  title_suggestion?: string | null;
  colors: string[];
  brand: string;
  shape: string;
  material: string;
  visible_text: string;
  distinguishing_marks: string[];
  summary?: string | null;
  confidence?: number | null;
  suggested_questions?: string[];
  privacy_warning?: string | null;
  raw_attributes: Record<string, unknown>;
}

export interface FoundItem {
  id: string;
  college_id: string;
  finder_id: string;
  title: string;
  description?: string | null;
  category: string;
  color?: string | null;
  brand?: string | null;
  material?: string | null;
  shape?: string | null;
  found_location: string;
  found_date: string;
  found_time_approx?: string | null;
  contact_preference: string;
  image_path?: string | null;
  image_url?: string | null;
  status: string;
  ai_analyzed: boolean;
  created_at: string;
  updated_at: string;
}

export interface LostItem {
  id: string;
  college_id: string;
  owner_id: string;
  title: string;
  description?: string | null;
  category: string;
  color?: string | null;
  brand?: string | null;
  distinctive_features?: string | null;
  last_known_location: string;
  lost_date?: string | null;
  lost_time_approx?: string | null;
  image_path?: string | null;
  image_url?: string | null;
  status: string;
  ai_analyzed: boolean;
  created_at: string;
  updated_at: string;
}

export interface MyItemsResponse {
  found_items: FoundItem[];
  lost_items: LostItem[];
}

export interface MatchItemSummary {
  id: string;
  title: string;
  category: string;
  color?: string | null;
  brand?: string | null;
  location: string;
  item_date?: string | null;
  status: string;
  image_url?: string | null;
}

export interface MatchCandidate {
  id: string;
  college_id: string;
  lost_item_id: string;
  found_item_id: string;
  attribute_score: number;
  visual_score?: number | null;
  location_score: number;
  temporal_score: number;
  overall_score: number;
  explanation: string[];
  status: string;
  disclaimer: string;
  lost_item?: MatchItemSummary | null;
  found_item?: MatchItemSummary | null;
  created_at?: string | null;
}

export interface RunMatchingResponse {
  item_id: string;
  item_kind: "lost" | "found";
  candidates_evaluated: number;
  matches_saved: number;
  matches: MatchCandidate[];
}

export interface VerificationQuestionPrompt {
  id: string;
  prompt: string;
  question_order: number;
}

export interface ClaimRecord {
  id: string;
  college_id: string;
  found_item_id: string;
  found_item_title?: string | null;
  lost_item_id?: string | null;
  claimant_id: string;
  match_id?: string | null;
  status: string;
  statement?: string | null;
  requires_admin_review: boolean;
  attempt_count: number;
  max_attempts: number;
  cooldown_until?: string | null;
  verified_at?: string | null;
  questions: VerificationQuestionPrompt[];
  created_at: string;
  updated_at: string;
}

export interface VerificationAttemptResult {
  passed: boolean;
  matched_count: number;
  total_questions: number;
  claim_status: string;
  requires_admin_review: boolean;
  attempt_count: number;
  max_attempts: number;
  cooldown_until?: string | null;
  message: string;
}

export interface PickupCodeResponse {
  claim_id: string;
  found_item_title?: string | null;
  otp_code: string;
  qr_payload: string;
  status: string;
}

export interface NotificationItem {
  id: string;
  college_id?: string | null;
  user_id: string;
  type: string;
  title: string;
  body: string;
  metadata: Record<string, unknown>;
  is_read: boolean;
  created_at: string;
}

export interface ConversationSummary {
  claim_id: string;
  found_item_id: string;
  found_item_title: string;
  counterpart_name: string;
  is_claimant?: boolean;
  item_status: string;
  claim_status: string;
  last_message?: string | null;
  last_message_at?: string | null;
}

export interface MessageRecord {
  id: string;
  claim_id: string;
  sender_id: string;
  sender_name: string;
  is_mine: boolean;
  body: string;
  is_read: boolean;
  created_at: string;
}

export interface AdminOverviewStats {
  scope: string;
  users_count: number;
  lost_items_count: number;
  found_items_count: number;
  claims_under_review_count: number;
  returned_items_count: number;
}

export interface ClaimReviewItem {
  id: string;
  college_id: string;
  college_name?: string | null;
  found_item_id: string;
  found_item_title?: string | null;
  found_item_status?: string | null;
  claimant_id: string;
  claimant_name?: string | null;
  status: string;
  statement?: string | null;
  review_notes?: string | null;
  attempt_count: number;
  requires_admin_review: boolean;
  created_at: string;
}

export interface AuditLogItem {
  id: string;
  college_id?: string | null;
  actor_id?: string | null;
  actor_name?: string | null;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface AdminUserItem {
  id: string;
  email: string;
  full_name: string;
  role: "student" | "college_admin" | "super_admin";
  college_id?: string | null;
  college_name?: string | null;
  student_id?: string | null;
  department?: string | null;
  email_verified: boolean;
  is_suspended: boolean;
  created_at?: string | null;
}

export interface AdminItemModerationRow {
  id: string;
  kind: "lost" | "found";
  college_id: string;
  college_name?: string | null;
  reporter_id: string;
  reporter_name?: string | null;
  title: string;
  category: string;
  location?: string | null;
  status: string;
  created_at: string;
}

export interface CollegeAdminRecord {
  id: string;
  name: string;
  slug: string;
  domain?: string | null;
  city?: string | null;
  state?: string | null;
  country: string;
  is_active: boolean;
  created_at: string;
  admin_email?: string | null;
  admin_created?: boolean;
}

export interface AdminBootstrapResponse {
  stats: AdminOverviewStats;
  queue: ClaimReviewItem[];
  users: AdminUserItem[];
  items: AdminItemModerationRow[];
  logs: AuditLogItem[];
  colleges: CollegeAdminRecord[];
}

export const ITEM_CATEGORIES = [
  "electronics",
  "wallet",
  "keys",
  "id_card",
  "bag",
  "bottle",
  "clothing",
  "books",
  "accessories",
  "other",
  "unknown",
] as const;

export async function uploadItemImage(file: File): Promise<ImageUploadResult> {
  const token =
    typeof window !== "undefined"
      ? window.localStorage.getItem("findit_access_token")
      : null;

  const formData = new FormData();
  formData.append("file", file);

  const headers = new Headers();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE_URL}/items/upload-image`, {
    method: "POST",
    headers,
    body: formData,
  });

  if (!res.ok) {
    let message = `Image upload failed (${res.status})`;
    let code = "upload_error";
    try {
      const data = await res.json();
      if (data?.error?.message) message = data.error.message;
      if (data?.error?.code) code = data.error.code;
    } catch {
      // keep default
    }
    throw new ApiError(message, res.status, code);
  }

  return res.json() as Promise<ImageUploadResult>;
}

export async function analyzeItemImage(
  file: File
): Promise<ExtractedItemAttributes> {
  const token =
    typeof window !== "undefined"
      ? window.localStorage.getItem("findit_access_token")
      : null;

  const formData = new FormData();
  formData.append("file", file);

  const headers = new Headers();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE_URL}/items/analyze-image`, {
    method: "POST",
    headers,
    body: formData,
  });

  if (!res.ok) {
    let message = `AI analysis failed (${res.status})`;
    let code = "gemma_error";
    try {
      const data = await res.json();
      if (data?.error?.message) message = data.error.message;
      if (data?.error?.code) code = data.error.code;
    } catch {
      // keep default
    }
    throw new ApiError(message, res.status, code);
  }

  return res.json() as Promise<ExtractedItemAttributes>;
}

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code = "api_error") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function getCachedData<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`findit_cache:${key}`);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function setCachedData<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(`findit_cache:${key}`, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

export function invalidateCachedData(keys: string[]): void {
  if (typeof window === "undefined") return;
  try {
    for (const key of keys) {
      window.sessionStorage.removeItem(`findit_cache:${key}`);
    }
  } catch {
    // ignore storage errors
  }
}

const _PREFETCHED_AT = new Map<string, number>();

export function prefetchCachedEndpoint(path: string, cacheKey: string, ttlMs = 20_000): void {
  if (typeof window === "undefined") return;
  const token = window.localStorage.getItem("findit_access_token");
  if (!token) return;
  const now = Date.now();
  const last = _PREFETCHED_AT.get(cacheKey) ?? 0;
  if (now - last < ttlMs) return;
  _PREFETCHED_AT.set(cacheKey, now);
  void apiFetch(path)
    .then((data) => {
      setCachedData(cacheKey, data);
    })
    .catch(() => {
      _PREFETCHED_AT.delete(cacheKey);
    });
}

const _IN_FLIGHT_GET = new Map<string, Promise<unknown>>();

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token =
    typeof window !== "undefined"
      ? window.localStorage.getItem("findit_access_token")
      : null;

  const method = (options.method ?? "GET").toUpperCase();
  const dedupeKey = method === "GET" ? `${path}::${token ? token.slice(-12) : "anon"}` : null;
  if (dedupeKey && _IN_FLIGHT_GET.has(dedupeKey)) {
    return _IN_FLIGHT_GET.get(dedupeKey) as Promise<T>;
  }

  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const requestPromise = (async (): Promise<T> => {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
    });

    if (!res.ok) {
      let message = `Request failed (${res.status})`;
      let code = "api_error";
      try {
        const data = await res.json();
        if (data?.error?.message) message = data.error.message;
        if (data?.error?.code) code = data.error.code;
        else if (typeof data?.detail === "string") message = data.detail;
      } catch {
        // keep default message
      }
      throw new ApiError(message, res.status, code);
    }

    return res.json() as Promise<T>;
  })();

  if (dedupeKey) {
    _IN_FLIGHT_GET.set(dedupeKey, requestPromise);
    requestPromise.finally(() => {
      _IN_FLIGHT_GET.delete(dedupeKey);
    });
  }

  return requestPromise;
}
