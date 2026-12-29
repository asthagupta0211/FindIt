"use client";

import { useEffect, useState } from "react";
import { Activity } from "lucide-react";
import { API_BASE_URL } from "@/lib/api";

interface HealthPayload {
  status: string;
  supabase?: { configured?: boolean; connected?: boolean };
  gemma?: { configured?: boolean; model?: string };
}

export function ApiStatusBadge() {
  const [status, setStatus] = useState<"loading" | "online" | "offline">("loading");
  const [health, setHealth] = useState<HealthPayload | null>(null);

  useEffect(() => {
    let active = true;
    const healthUrl = API_BASE_URL.replace(/\/api\/v1\/?$/, "") + "/health";
    fetch(healthUrl)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        if (data) {
          setHealth(data);
          setStatus("online");
        } else {
          setStatus("offline");
        }
      })
      .catch(() => {
        if (active) setStatus("offline");
      });
    return () => {
      active = false;
    };
  }, []);

  if (status === "loading") {
    return (
      <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-zinc-400">
        <Activity className="h-3.5 w-3.5 animate-pulse text-zinc-200" aria-hidden="true" />
        Checking API status...
      </div>
    );
  }

  if (status === "offline") {
    return (
      <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/[0.07] px-3 py-1 text-xs font-medium text-zinc-200">
        <span className="h-2 w-2 rounded-full bg-zinc-400" />
        Backend API offline (start port 8000)
      </div>
    );
  }

  return (
    <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-white/20 bg-white/[0.07] px-3 py-1 text-xs font-medium text-zinc-200">
      <span className="h-2 w-2 rounded-full bg-zinc-100 shadow-[0_0_8px_rgba(255,255,255,0.75)]" />
      Live · Supabase {health?.supabase?.configured ? "connected" : "pending"} · Gemma 4{" "}
      {health?.gemma?.configured ? "ready" : "pending"}
    </div>
  );
}
