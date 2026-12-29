import Link from "next/link";
import { ArrowLeft, Clock } from "lucide-react";

interface PhasePlaceholderProps {
  title: string;
  phase: string;
  description: string;
  features: string[];
}

export function PhasePlaceholder({
  title,
  phase,
  description,
  features,
}: PhasePlaceholderProps) {
  return (
    <section className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="inline-flex items-center gap-2 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          Scheduled for {phase}
        </div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">
          {title}
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
        <ul className="mt-6 space-y-2 border-t border-slate-100 pt-6 text-sm text-slate-700">
          {features.map((item) => (
            <li key={item} className="flex items-start gap-2">
              <span
                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-600"
                aria-hidden="true"
              />
              <span>{item}</span>
            </li>
          ))}
        </ul>
        <div className="mt-8">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to home
          </Link>
        </div>
      </div>
    </section>
  );
}
