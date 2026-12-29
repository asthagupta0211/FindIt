"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Bell, CheckCheck, CheckCircle2, Loader2, MessageSquareLock, QrCode, Send } from "lucide-react";
import {
  apiFetch,
  ApiError,
  getCachedData,
  setCachedData,
  type ConversationSummary,
  type MessageRecord,
  type NotificationItem,
} from "@/lib/api";
import { useAuth } from "@/hooks/use-auth";
import { PickupQrPanel } from "@/components/pickup-qr-panel";
import { cn } from "@/lib/utils";

function MessagesContent() {
  const { user, loading: authLoading } = useAuth();
  const isAdmin = user?.role === "college_admin" || user?.role === "super_admin";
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
  const [showQrPanel, setShowQrPanel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, activeClaimId]);

  const loadInbox = useCallback(async () => {
    const cachedConvs = getCachedData<ConversationSummary[]>("convs");
    const cachedNotifs = getCachedData<NotificationItem[]>("notifs");
    if (cachedConvs) {
      setConversations(cachedConvs);
      if (!activeClaimId && cachedConvs.length > 0) setActiveClaimId(cachedConvs[0].claim_id);
      setLoading(false);
    } else {
      setLoading(true);
    }
    if (cachedNotifs) setNotifications(cachedNotifs);

    setError(null);
    try {
      const [convs, notifs] = await Promise.all([
        apiFetch<ConversationSummary[]>("/notifications/conversations"),
        apiFetch<NotificationItem[]>("/notifications"),
      ]);
      setConversations(convs);
      setNotifications(notifs);
      setCachedData("convs", convs);
      setCachedData("notifs", notifs);
      if (!activeClaimId && convs.length > 0) setActiveClaimId(convs[0].claim_id);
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
    const cachedMsgs = getCachedData<MessageRecord[]>(`msgs:${claimId}`);
    if (cachedMsgs) setMessages(cachedMsgs);
    try {
      const msgs = await apiFetch<MessageRecord[]>(
        `/notifications/conversations/${claimId}/messages`
      );
      setMessages(msgs);
      setCachedData(`msgs:${claimId}`, msgs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load messages.");
    }
  }, []);

  useEffect(() => {
    if (user && !isAdmin) loadInbox();
    else if (!authLoading) setLoading(false);
  }, [user, isAdmin, authLoading, loadInbox]);

  useEffect(() => {
    if (user && activeClaimId) loadThread(activeClaimId);
  }, [user, activeClaimId, loadThread]);

  // Real-time visibility-aware polling (pauses automatically when tab is hidden)
  useEffect(() => {
    if (!user || isAdmin) return;
    const msgTimer = setInterval(() => {
      if (document.visibilityState !== "visible" || !activeClaimId) return;
      apiFetch<MessageRecord[]>(`/notifications/conversations/${activeClaimId}/messages`)
        .then((msgs) => {
          setMessages((prev) => {
            const hasPending = prev.some((m) => m.id.startsWith("temp-"));
            if (hasPending) return prev;
            setCachedData(`msgs:${activeClaimId}`, msgs);
            return msgs;
          });
        })
        .catch(() => {
          // ignore background poll errors
        });
    }, 3000);

    const inboxTimer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      Promise.all([
        apiFetch<ConversationSummary[]>("/notifications/conversations"),
        apiFetch<NotificationItem[]>("/notifications"),
      ])
        .then(([convs, notifs]) => {
          setConversations(convs);
          setNotifications(notifs);
          setCachedData("convs", convs);
          setCachedData("notifs", notifs);
        })
        .catch(() => {
          // ignore background poll errors
        });
    }, 6000);

    return () => {
      clearInterval(msgTimer);
      clearInterval(inboxTimer);
    };
  }, [user, isAdmin, activeClaimId]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!activeClaimId || !draft.trim() || !user) return;
    const text = draft.trim();
    const tempId = `temp-${Date.now()}`;
    const optimistic: MessageRecord = {
      id: tempId,
      claim_id: activeClaimId,
      sender_id: user.id,
      sender_name: user.full_name,
      is_mine: true,
      body: text,
      is_read: false,
      created_at: new Date().toISOString(),
    };

    // Show message instantly (optimistic UI)
    setMessages((prev) => [...prev, optimistic]);
    setDraft("");
    setSending(true);
    setError(null);
    try {
      const created = await apiFetch<MessageRecord>(
        `/notifications/conversations/${activeClaimId}/messages`,
        { method: "POST", body: JSON.stringify({ body: text }) }
      );
      setMessages((prev) => {
        const next = prev.map((m) => (m.id === tempId ? created : m));
        setCachedData(`msgs:${activeClaimId}`, next);
        return next;
      });
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setDraft(text);
      setError(err instanceof ApiError ? err.message : "Could not send message.");
    } finally {
      setSending(false);
    }
  }

  async function handleMarkReturned(claimId: string, isClaimant: boolean) {
    setError(null);
    try {
      await apiFetch(`/claims/${claimId}/mark-returned`, { method: "POST" });
      setNotice(
        isClaimant
          ? "Item marked as received!"
          : "Item marked as returned!"
      );
      await loadInbox();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not mark item.");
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

  if (!authLoading && isAdmin) {
    return (
      <section className="glass-card mx-auto my-12 max-w-xl rounded-2xl p-10 text-center">
        <h1 className="text-2xl font-bold text-white">Student page</h1>
        <p className="mt-2 text-sm text-zinc-400">
          Secure messaging is for verified claim participants. Use the Admin Console to manage claims, users, and listings.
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
          Sign in to access verified in-app messages and notifications.
        </p>
        <Link href="/login" className="btn-gradient mt-6 inline-block rounded-lg px-5 py-2.5 text-sm font-semibold">
          Go to sign in
        </Link>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Secure Messages &amp; Notifications
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Unlocked only for verified claims. Phone numbers and emails are never shared.
          </p>
        </div>
        <div className="inline-flex rounded-full border border-white/10 bg-white/[0.03] p-1">
          <button
            type="button"
            onClick={() => setTab("messages")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition",
              tab === "messages" ? "bg-white/15 text-white" : "text-zinc-400 hover:text-zinc-100"
            )}
          >
            <MessageSquareLock className="h-3.5 w-3.5" />
            Messages ({conversations.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("notifications")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition",
              tab === "notifications"
                ? "bg-white/15 text-white"
                : "text-zinc-400 hover:text-zinc-100"
            )}
          >
            <Bell className="h-3.5 w-3.5" />
            Notifications{unreadCount > 0 ? ` (${unreadCount})` : ""}
          </button>
        </div>
      </div>

      {notice && (
        <div role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="mt-6 grid gap-4 md:grid-cols-[300px_1fr]">
          <div className="glass-card h-80 animate-pulse rounded-2xl p-4">
            <div className="h-3 w-28 rounded bg-white/10" />
            <div className="mt-4 space-y-3">
              <div className="h-14 rounded-xl bg-white/[0.06]" />
              <div className="h-14 rounded-xl bg-white/[0.06]" />
              <div className="h-14 rounded-xl bg-white/[0.06]" />
            </div>
          </div>
          <div className="glass-card flex h-[440px] items-center justify-center rounded-2xl">
            <span className="inline-flex items-center gap-2 text-sm text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading messages…
            </span>
          </div>
        </div>
      ) : tab === "messages" ? (
        <div className="grid gap-4 md:grid-cols-[300px_1fr]">
          <aside className="glass-card rounded-2xl p-3">
            <h2 className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Verified conversations
            </h2>
            {conversations.length === 0 ? (
              <p className="px-2 py-4 text-xs text-zinc-500">
                No verified claims yet. Messaging unlocks automatically once ownership is verified.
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
                        ? "border border-white/20 bg-white/[0.08]"
                        : "hover:bg-white/[0.04]"
                    )}
                  >
                    <p className="truncate text-sm font-semibold text-white">
                      {conv.found_item_title}
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-400">With: {conv.counterpart_name}</p>
                    {conv.last_message && (
                      <p className="mt-1 truncate text-[11px] text-zinc-500">{conv.last_message}</p>
                    )}
                  </button>
                ))}
              </div>
            )}
          </aside>

          <div className="glass-card flex min-h-[440px] flex-col rounded-2xl">
            {activeConv ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-5 py-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-semibold text-white">
                        {activeConv.found_item_title}
                      </h2>
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-300" />
                        Live
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400">
                      {activeConv.counterpart_name} · Item status:{" "}
                      <span className="capitalize">
                        {activeConv.item_status === "returned"
                          ? activeConv.is_claimant
                            ? "Received"
                            : "Returned"
                          : activeConv.item_status}
                      </span>
                    </p>
                  </div>
                  {activeConv.item_status !== "returned" ? (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setShowQrPanel((prev) => !prev)}
                        className="btn-gradient inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        {activeConv.is_claimant
                          ? showQrPanel
                            ? "Hide Pickup QR"
                            : "Show Pickup QR"
                          : showQrPanel
                          ? "Hide Verify Code"
                          : "Verify Pickup Code"}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleMarkReturned(activeConv.claim_id, Boolean(activeConv.is_claimant))
                        }
                        className="btn-outline-glass inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {activeConv.is_claimant ? "Mark received" : "Mark returned"}
                      </button>
                    </div>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-200">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {activeConv.is_claimant ? "Received" : "Returned"}
                    </span>
                  )}
                </div>

                {showQrPanel && activeConv.item_status !== "returned" && (
                  <div className="border-b border-white/10 px-5 pb-4">
                    <PickupQrPanel
                      claimId={activeConv.claim_id}
                      isClaimant={Boolean(activeConv.is_claimant)}
                      onConfirmed={() => {
                        setShowQrPanel(false);
                        setNotice("Handover QR verified — item marked as returned!");
                        void loadInbox();
                      }}
                    />
                  </div>
                )}

                <div className="max-h-[420px] flex-1 space-y-3 overflow-y-auto p-5">
                  {messages.length === 0 ? (
                    <p className="py-12 text-center text-xs text-zinc-500">
                      Say hello to coordinate a safe pickup on campus.
                    </p>
                  ) : (
                    messages.map((m) => (
                      <div
                        key={m.id}
                        className={cn("flex flex-col", m.is_mine ? "items-end" : "items-start")}
                      >
                        <div
                          className={cn(
                            "max-w-[80%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed",
                            m.is_mine
                              ? "bg-gradient-to-b from-white to-zinc-300 text-zinc-950"
                              : "border border-white/10 bg-white/[0.06] text-zinc-100"
                          )}
                        >
                          {m.body}
                        </div>
                        <span className="mt-1 px-1 text-[10px] text-zinc-500">
                          {m.is_mine ? "You" : m.sender_name} ·{" "}
                          {new Date(m.created_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                    ))
                  )}
                  <div ref={messagesEndRef} />
                </div>

                <form
                  onSubmit={handleSend}
                  className="flex items-center gap-2 border-t border-white/10 p-4"
                >
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Coordinate campus pickup location and time…"
                    className="form-input flex-1 px-3.5 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={sending || !draft.trim()}
                    className="btn-gradient inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold"
                  >
                    {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    Send
                  </button>
                </form>
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center p-10 text-center">
                <MessageSquareLock className="h-10 w-10 text-zinc-600" />
                <p className="mt-3 text-sm font-medium text-zinc-300">
                  Select a verified conversation
                </p>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="glass-card rounded-2xl p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Recent notifications</h2>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="btn-outline-glass inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark all read
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <p className="mt-4 text-sm text-zinc-500">No notifications yet.</p>
          ) : (
            <ul className="mt-4 divide-y divide-white/10">
              {notifications.map((n) => (
                <li key={n.id} className="py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className={cn("text-sm", n.is_read ? "font-medium text-zinc-300" : "font-semibold text-white")}>
                        {n.title}
                      </p>
                      <p className="mt-0.5 text-xs text-zinc-400">{n.body}</p>
                    </div>
                    <span className="shrink-0 text-[10px] text-zinc-500">
                      {new Date(n.created_at).toLocaleDateString()}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export default function MessagesPage() {
  return (
    <Suspense fallback={<div className="py-12 text-sm text-zinc-500">Loading messages…</div>}>
      <MessagesContent />
    </Suspense>
  );
}
