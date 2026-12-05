"use client";

import { ReactNode, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import type { BadgeVariant } from "@/components/ui/Badge";
import type { KpiTone } from "@/components/admin/KpiCard";
import { FALLBACK_FILTER_OPTIONS, fetchLogFilterOptions } from "@/lib/logsApi";
import type { LogFilterOptions, TimeFrame } from "@/lib/logsApi";
import { cn } from "@/lib/utils";

export function useDebounced<T>(value: T, ms = 350): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

// ─── STATUS ───────────────────────────────────────────────────────────────────
export const STATUS_META: Record<string, { label: string; variant: BadgeVariant; tone: KpiTone; icon: ReactNode; text: string; bg: string }> = {
  INFO: { label: "Info", variant: "info", tone: "info", icon: <Info size={18} />, text: "text-info", bg: "bg-info-bg" },
  SUCCESS: { label: "Success", variant: "success", tone: "success", icon: <CheckCircle2 size={18} />, text: "text-success", bg: "bg-success-bg" },
  WARNING: { label: "Warning", variant: "warning", tone: "warning", icon: <AlertTriangle size={18} />, text: "text-warning", bg: "bg-warning-bg" },
  ERROR: { label: "Error", variant: "error", tone: "error", icon: <XCircle size={18} />, text: "text-error", bg: "bg-error-bg" },
};

export const PRIMARY_STATUSES = ["INFO", "SUCCESS", "WARNING", "ERROR"] as const;

export function statusMeta(status: string) {
  return (
    STATUS_META[status] ?? {
      label: status ? status[0] + status.slice(1).toLowerCase() : "—",
      variant: "neutral" as BadgeVariant,
      tone: "primary" as KpiTone,
      icon: <Info size={18} />,
      text: "text-muted-foreground",
      bg: "bg-surface-muted",
    }
  );
}

export function StatusDot({ status, className }: { status: string; className?: string }) {
  const m = statusMeta(status);
  return (
    <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg [&>svg]:h-4 [&>svg]:w-4", m.bg, m.text, className)}>
      {m.icon}
    </span>
  );
}

// ─── FILTER OPTIONS ───────────────────────────────────────────────────────────
/** Type/status/time-frame options from GET /super-admin/log-filter-options. */
export function useLogFilterOptions(): LogFilterOptions {
  const [opts, setOpts] = useState<LogFilterOptions>(FALLBACK_FILTER_OPTIONS);
  useEffect(() => {
    let alive = true;
    fetchLogFilterOptions().then((o) => alive && setOpts(o));
    return () => {
      alive = false;
    };
  }, []);
  return opts;
}

// Friendly labels for the backend's enum values (the value itself is what we send).
const TYPE_LABELS: Record<string, string> = {
  SUBSCRIPTION: "Subscribe",
  API_REQUEST: "API Request",
  API_KEY: "API Key",
  WABA: "WABA",
  AUTH: "Auth / Login",
};

export const prettyEnum = (v: string) =>
  TYPE_LABELS[v] ??
  v
    .toLowerCase()
    .split(/[_.]/)
    .map((w) => (w === "api" ? "API" : w === "waba" ? "WABA" : (w[0]?.toUpperCase() ?? "") + w.slice(1)))
    .join(" ");

const FRAME_LABELS: Record<string, string> = {
  today: "Today",
  yesterday: "Yesterday",
  "7days": "Last 7 days",
  "30days": "Last 30 days",
  "90days": "Last 90 days",
};

/** Time-range dropdown options built from the backend's time_frames. */
export function rangeOptions(timeFrames: string[]): { value: RangeValue; label: string }[] {
  return [
    ...timeFrames.map((f) => ({ value: f as RangeValue, label: FRAME_LABELS[f] ?? f })),
    { value: "all", label: "All time" },
    { value: "custom", label: "Custom range…" },
  ];
}

export type RangeValue = "all" | TimeFrame | "custom";

// ─── DETAIL ROW ───────────────────────────────────────────────────────────────
export function DetailRow({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="grid grid-cols-[8rem_1fr] gap-3 border-b border-border-subtle py-2.5 text-sm last:border-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("min-w-0 break-words text-foreground", mono && "font-mono text-xs leading-5")}>
        {children || <span className="text-muted-foreground">—</span>}
      </dd>
    </div>
  );
}
