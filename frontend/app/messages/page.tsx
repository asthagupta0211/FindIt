"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Bell,
  CheckCheck,
  CheckCircle2,
  Loader2,
  MessageSquareLock,
  Send,
} from "lucide-react";
import {
  apiFetch,
  ApiError,
  type ConversationSummary,
  type MessageRecord,
  type NotificationItem,
} from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";

function MessagesContent() {
  const { user, loading: authLoading } = useAuth();
  const searchParams = useSearchParams();
  const initialClaimId = searchParams.get("claimId");

  const [tab, setTab] = useState<"messages" | "notifications">("messages");
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeClaimId, setActiveClaimId] = useState<string | null>(initialClaimId);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadInbox = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [convs, notifs] = await Promise.all([
        apiFetch<ConversationSummary[]>("/notifications/conversations"),
        apiFetch<NotificationItem[]>("/notifications"),
      ]);
      setConversations(convs);
      setNotifications(notifs);
      if (!activeClaimId && convs.length > 0) {
        setActiveClaimId(convs[0].claim_id);
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not load messages. Ensure the backend API is running."
      );
    } finally {
      setLoading(false);
    }
  }, [activeClaimId]);

  const loadThread = useCallback(async (claimId: string) => {
    try {
      const msgs = await apiFetch<MessageRecord[]>(
        `/notifications/conversations/${claimId}/messages`
      );
      setMessages(msgs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load messages.");
    }
  }, []);

  useEffect(() => {
    if (user) {
      loadInbox();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [user, authLoading, loadInbox]);

  useEffect(() => {
    if (user && activeClaimId) {
      loadThread(activeClaimId);
    }
  }, [user, activeClaimId, loadThread]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!activeClaimId || !draft.trim()) return;
    setSending(true);
    setError(null);
    try {
      const created = await apiFetch<MessageRecord>(
        `/notifications/conversations/${activeClaimId}/messages`,
        {
          method: "POST",
          body: JSON.stringify({ body: draft.trim() }),
        }
      );
      setMessages((prev) => [...prev, created]);
      setDraft("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not send message.");
    } finally {
      setSending(false);
    }
  }

  async function handleMarkReturned(claimId: string) {
    setError(null);
    try {
      await apiFetch(`/claims/${claimId}/mark-returned`, { method: "POST" });
      setNotice("Item marked as returned!");
      await loadInbox();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not mark item returned.");
    }
  }

  async function handleMarkAllRead() {
    try {
      await apiFetch("/notifications/read-all", { method: "POST" });
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    } catch {
      // ignore
    }
  }

  const activeConv = conversations.find((c) => c.claim_id === activeClaimId) ?? null;
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  if (!authLoading && !user) {
    return (
      <section className="mx-auto max-w-xl px-4 py-16 text-center sm:px-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <h1 className="text-2xl font-bold text-slate-900">Sign in required</h1>
          <p className="mt-2 text-sm text-slate-600">
            Sign in to access verified in-app messages and notifications.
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

  return (
    <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Secure Messages &amp; Notifications
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Messaging is unlocked only for verified claims. Phone numbers and email
            addresses are never shared.
          </p>
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setTab("messages")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition",
              tab === "messages"
                ? "bg-brand-600 text-white"
                : "text-slate-600 hover:bg-slate-50"
            )}
          >
            <MessageSquareLock className="h-3.5 w-3.5" />
            Messages ({conversations.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("notifications")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition",
              tab === "notifications"
                ? "bg-brand-600 text-white"
                : "text-slate-600 hover:bg-slate-50"
            )}
          >
            <Bell className="h-3.5 w-3.5" />
            Notifications{unreadCount > 0 ? ` (${unreadCount})` : ""}
          </button>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {loading ? (
        <p className="mt-6 text-sm text-slate-500">Loading inbox…</p>
      ) : tab === "messages" ? (
        <div className="mt-6 grid gap-4 md:grid-cols-[300px_1fr]">
          <aside className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
            <h2 className="px-2 pb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Verified conversations
            </h2>
            {conversations.length === 0 ? (
              <p className="px-2 py-4 text-xs text-slate-500">
                No approved claims yet. Messaging unlocks automatically once a claim is
                verified.
              </p>
            ) : (
              <div className="space-y-1">
                {conversations.map((conv) => (
                  <button
                    key={conv.claim_id}
                    type="button"
                    onClick={() => setActiveClaimId(conv.claim_id)}
                    className={cn(
                      "w-full rounded-xl p-3 text-left transition",
                      activeClaimId === conv.claim_id
                        ? "bg-brand-50 ring-1 ring-brand-200"
                        : "hover:bg-slate-50"
                    )}
                  >
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {conv.found_item_title}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      With: {conv.counterpart_name}
                    </p>
                    {conv.last_message && (
                      <p className="mt-1 truncate text-[11px] text-slate-400">
                        {conv.last_message}
                      </p>
                    )}
                  </button>
                ))}
              </div>
            )}
          </aside>

          <div className="flex min-h-[420px] flex-col rounded-2xl border border-slate-200 bg-white shadow-sm">
            {activeConv ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      {activeConv.found_item_title}
                    </h2>
                    <p className="text-xs text-slate-500">
                      {activeConv.counterpart_name} · Item status:{" "}
                      <span className="capitalize">{activeConv.item_status}</span>
                    </p>
                  </div>
                  {activeConv.item_status !== "returned" && (
                    <button
                      type="button"
                      onClick={() => handleMarkReturned(activeConv.claim_id)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Mark returned
                    </button>
                  )}
                </div>

                <div className="flex-1 space-y-3 overflow-y-auto p-5">
                  {messages.length === 0 ? (
                    <p className="text-center text-xs text-slate-500">
                      Say hello to coordinate a safe pickup on campus.
                    </p>
                  ) : (
                    messages.map((m) => (
                      <div
                        key={m.id}
                        className={cn(
                          "flex flex-col",
                          m.is_mine ? "items-end" : "items-start"
                        )}
                      >
                        <div
                          className={cn(
                            "max-w-[80%] rounded-2xl px-4 py-2.5 text-sm",
                            m.is_mine
                              ? "bg-brand-600 text-white"
                              : "bg-slate-100 text-slate-900"
                          )}
                        >
                          {m.body}
                        </div>
                        <span className="mt-1 px-1 text-[10px] text-slate-400">
                          {m.is_mine ? "You" : m.sender_name} ·{" "}
                          {new Date(m.created_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                <form
                  onSubmit={handleSend}
                  className="flex items-center gap-2 border-t border-slate-200 p-4"
                >
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Coordinate campus pickup location and time…"
                    className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
                  />
                  <button
                    type="submit"
                    disabled={sending || !draft.trim()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
                  >
                    {sending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    Send
                  </button>
                </form>
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center p-10 text-center">
                <MessageSquareLock className="h-10 w-10 text-slate-300" />
                <p className="mt-3 text-sm font-medium text-slate-700">
                  Select a verified conversation
                </p>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Recent notifications
            </h2>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark all read
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">No notifications yet.</p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100">
              {notifications.map((n) => (
                <li key={n.id} className="py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p
                        className={cn(
                          "text-sm",
                          n.is_read
                            ? "font-medium text-slate-700"
                            : "font-semibold text-slate-900"
                        )}
                      >
                        {n.title}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600">{n.body}</p>
                    </div>
                    <span className="shrink-0 text-[10px] text-slate-400">
                      {new Date(n.created_at).toLocaleDateString()}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

export default function MessagesPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-6xl px-4 py-12 text-sm text-slate-500">Loading messages…</div>}>
      <MessagesContent />
    </Suspense>
  );
}
