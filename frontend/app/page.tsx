import Link from "next/link";
import {
  Camera,
  Lock,
  MessageSquareLock,
  SearchCheck,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

const FEATURES = [
  {
    icon: Camera,
    title: "Photo-first reporting",
    description:
      "Finders upload a photo and Google Gemma 4 extracts structured attributes like category, colors, brand, and visible text.",
  },
  {
    icon: SearchCheck,
    title: "Smart campus matching",
    description:
      "Lost and found items are compared strictly within your college using attributes, location, dates, and visual similarity.",
  },
  {
    icon: Lock,
    title: "Private ownership verification",
    description:
      "Hidden identifying details are stored separately as salted hashes and never shown publicly before verification.",
  },
  {
    icon: MessageSquareLock,
    title: "Gated in-app messaging",
    description:
      "Contact details stay hidden. Messaging unlocks only after ownership verification or administrator approval.",
  },
];

export default function HomePage() {
  return (
    <div>
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 sm:py-24">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Powered by Google Gemma 4 &amp; Multi-College RLS
            </div>
            <h1 className="mt-6 text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">
              Return lost campus items to their rightful owners.
            </h1>
            <p className="mt-4 text-lg leading-7 text-slate-600">
              FindIt uses AI-assisted attribute extraction and private ownership
              verification so students can report found belongings, discover
              matches, and coordinate safe handoffs without exposing personal
              contact info.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href="/register"
                className="rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-700"
              >
                Create student account
              </Link>
              <Link
                href="/login"
                className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
              >
                Sign in
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <article
                key={feature.title}
                className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
              >
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <h2 className="mt-4 text-base font-semibold text-slate-900">
                  {feature.title}
                </h2>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {feature.description}
                </p>
              </article>
            );
          })}
        </div>

        <div className="mt-12 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <ShieldCheck
                className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600"
                aria-hidden="true"
              />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Built for multiple colleges from day one
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Every listing, match, claim, and private image path is
                  isolated by college ID with PostgreSQL Row Level Security.
                </p>
              </div>
            </div>
            <Link
              href="/dashboard"
              className="shrink-0 rounded-xl border border-slate-300 px-4 py-2 text-center text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              Open dashboard
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
