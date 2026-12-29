import Link from "next/link";
import { ArrowRight, Building2, MessageSquareLock, ShieldCheck, Sparkles } from "lucide-react";
import { ApiStatusBadge } from "@/components/api-status-badge";

const highlights = [
  {
    icon: Sparkles,
    title: "Google Gemma 4 Analysis",
    description:
      "Extracts category, color, brand, shape, material, and visible text automatically without inventing missing details.",
  },
  {
    icon: ShieldCheck,
    title: "Private Ownership Verification",
    description:
      "Secret identifying details are stored separately as salted hashes. Claimants verify ownership before messaging unlocks.",
  },
  {
    icon: MessageSquareLock,
    title: "Verified In-App Messaging",
    description:
      "Finders and owners coordinate safe campus pickup and mark items returned or received without exposing contact info.",
  },
  {
    icon: Building2,
    title: "Multi-College Architecture",
    description:
      "Strict college-level isolation via Supabase Row Level Security so every campus operates independently on FindIt.",
  },
];

const pillars = [
  { label: "AI Vision", value: "Gemma 4", note: "Structured JSON extraction" },
  { label: "Verification", value: "Salted Hash", note: "Zero plaintext secrets" },
  { label: "Tenancy", value: "RLS Scoped", note: "Multi-college isolated" },
  { label: "Handoff", value: "Verified Chat", note: "Returned & received tracking" },
];

export default function HomePage() {
  return (
    <div className="space-y-6 py-4 sm:py-8">
      <section className="glass-card relative overflow-hidden rounded-2xl p-7 sm:p-10 lg:p-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 h-56 w-[520px] -translate-x-1/2 rounded-full bg-white/[0.045] blur-3xl"
        />

        <div className="relative max-w-3xl space-y-6">
          <ApiStatusBadge />

          <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl">
            Report. Verify.{" "}
            <span className="bg-gradient-to-b from-zinc-200 via-zinc-400 to-zinc-600 bg-clip-text text-transparent">
              Recover.
            </span>
          </h1>

          <p className="max-w-xl text-sm leading-7 text-zinc-400 sm:text-base">
            A precision lost-and-found platform for college campuses. Powered by Google Gemma 4
            image understanding, same-college similarity matching, and salted-hash ownership
            verification.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/report-found"
              className="btn-gradient inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold"
            >
              Report Found Item
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="/report-lost"
              className="btn-outline-glass rounded-lg px-5 py-2.5 text-sm font-medium"
            >
              Report Lost Item
            </Link>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {pillars.map((item) => (
          <div key={item.label} className="glass-card rounded-xl p-5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              {item.label}
            </p>
            <p className="mt-2 text-xl font-semibold tracking-tight text-zinc-100">{item.value}</p>
            <p className="mt-1 text-xs text-zinc-500">{item.note}</p>
          </div>
        ))}
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        {highlights.map(({ icon: Icon, title, description }) => (
          <article
            key={title}
            className="glass-card rounded-xl p-6 transition hover:border-white/20"
          >
            <div className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-zinc-900 text-zinc-200">
              <Icon className="h-4 w-4" aria-hidden="true" />
            </div>
            <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>
            <p className="mt-1.5 text-sm leading-6 text-zinc-400">{description}</p>
          </article>
        ))}
      </section>
    </div>
  );
}
