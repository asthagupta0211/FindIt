"use client";

import { useMemo } from "react";
import { MapPin } from "lucide-react";
import { cn } from "@/lib/utils";

export interface CampusZone {
  id: string;
  label: string;
  keywords: string[];
  x: number;
  y: number;
}

export const CAMPUS_ZONES: CampusZone[] = [
  { id: "library", label: "Central Library", keywords: ["library", "reading", "study"], x: 24, y: 28 },
  { id: "engineering", label: "Engineering Block", keywords: ["engineering", "lab", "block", "class", "lecture"], x: 52, y: 24 },
  { id: "admin", label: "Admin Block", keywords: ["admin", "office", "desk", "reception"], x: 78, y: 30 },
  { id: "canteen", label: "Main Canteen", keywords: ["canteen", "cafe", "cafeteria", "food", "mess"], x: 38, y: 56 },
  { id: "auditorium", label: "Auditorium", keywords: ["auditorium", "hall", "stage", "seminar"], x: 66, y: 54 },
  { id: "hostel", label: "Hostel Area", keywords: ["hostel", "dorm", "residence"], x: 20, y: 76 },
  { id: "sports", label: "Sports Complex", keywords: ["sports", "gym", "ground", "court", "field"], x: 52, y: 80 },
  { id: "parking", label: "Parking Lot", keywords: ["parking", "gate", "bike", "lot"], x: 80, y: 76 },
];

export function matchZoneForLocation(locationText: string | null | undefined): string | null {
  if (!locationText) return null;
  const lower = locationText.toLowerCase();
  for (const zone of CAMPUS_ZONES) {
    if (zone.keywords.some((kw) => lower.includes(kw))) return zone.id;
  }
  return null;
}

interface CampusZonePickerProps {
  selected?: string;
  onSelect: (zoneLabel: string) => void;
}

export function CampusZonePicker({ selected, onSelect }: CampusZonePickerProps) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {CAMPUS_ZONES.map((zone) => {
        const active = selected?.toLowerCase().includes(zone.label.toLowerCase());
        return (
          <button
            key={zone.id}
            type="button"
            onClick={() => onSelect(zone.label)}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition",
              active
                ? "border-white/50 bg-white text-zinc-950"
                : "border-white/15 bg-white/[0.04] text-zinc-300 hover:border-white/30 hover:bg-white/[0.08]"
            )}
          >
            <MapPin className="h-3 w-3" aria-hidden="true" />
            {zone.label}
          </button>
        );
      })}
    </div>
  );
}

interface CampusHeatmapProps {
  foundLocations: string[];
  lostLocations: string[];
  onSelectZone?: (zoneLabel: string) => void;
}

export function CampusHeatmap({
  foundLocations,
  lostLocations,
  onSelectZone,
}: CampusHeatmapProps) {
  const counts = useMemo(() => {
    const map: Record<string, { lost: number; found: number; total: number }> = {};
    for (const z of CAMPUS_ZONES) map[z.id] = { lost: 0, found: 0, total: 0 };

    for (const loc of foundLocations) {
      const id = matchZoneForLocation(loc);
      if (id && map[id]) {
        map[id].found += 1;
        map[id].total += 1;
      }
    }
    for (const loc of lostLocations) {
      const id = matchZoneForLocation(loc);
      if (id && map[id]) {
        map[id].lost += 1;
        map[id].total += 1;
      }
    }
    return map;
  }, [foundLocations, lostLocations]);

  const maxTotal = Math.max(1, ...Object.values(counts).map((c) => c.total));

  return (
    <div className="glass-card rounded-2xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
            Campus Lost &amp; Found Heatmap
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            Live hotspot density across campus zones (brighter pulse = more reports).
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.9)]" />
            High activity
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-zinc-600" />
            Quiet
          </span>
        </div>
      </div>

      <div className="relative mt-4 h-64 w-full overflow-hidden rounded-xl border border-white/10 bg-[#08080b]">
        {/* Architectural campus grid & pathways */}
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="h-full w-full opacity-40"
        >
          <defs>
            <pattern id="campus-grid" width="10" height="10" patternUnits="userSpaceOnUse">
              <path d="M 10 0 L 0 0 0 10" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="0.3" />
            </pattern>
          </defs>
          <rect width="100" height="100" fill="url(#campus-grid)" />
          {/* Campus walkways */}
          <path d="M 24 28 L 52 24 L 78 30 L 66 54 L 38 56 Z" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="0.4" />
          <path d="M 38 56 L 20 76 L 52 80 L 80 76 L 66 54" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="0.4" />
          <path d="M 52 24 L 52 80" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="0.35" strokeDasharray="1.5 1.5" />
        </svg>

        {CAMPUS_ZONES.map((zone) => {
          const stat = counts[zone.id];
          const intensity = stat.total / maxTotal;
          const ringSize = 24 + intensity * 44;

          return (
            <button
              key={zone.id}
              type="button"
              onClick={() => onSelectZone?.(zone.label)}
              style={{ left: `${zone.x}%`, top: `${zone.y}%` }}
              className="group absolute -translate-x-1/2 -translate-y-1/2 focus:outline-none"
              title={`${zone.label}: ${stat.lost} lost, ${stat.found} found`}
            >
              <span
                style={{ width: ringSize, height: ringSize }}
                className={cn(
                  "absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-all",
                  stat.total > 0
                    ? "bg-white/15 shadow-[0_0_24px_rgba(255,255,255,0.25)]"
                    : "bg-white/[0.03]"
                )}
              />
              <span
                className={cn(
                  "relative z-10 flex h-6 min-w-6 items-center justify-center rounded-full border px-1.5 text-[10px] font-bold transition group-hover:scale-110",
                  stat.total > 0
                    ? "border-white bg-white text-zinc-950 shadow-[0_0_12px_rgba(255,255,255,0.7)]"
                    : "border-white/25 bg-zinc-900 text-zinc-400"
                )}
              >
                {stat.total}
              </span>
              <span className="mt-1 block whitespace-nowrap rounded-md border border-white/10 bg-black/80 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200 backdrop-blur">
                {zone.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
