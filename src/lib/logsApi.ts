import { axiosInstance } from "@/lib/axiosInstance";

// ─── ENDPOINTS ────────────────────────────────────────────────────────────────
const SA = "/v1/super-admin";
const u = (id: string) => `${SA}/users/${encodeURIComponent(id)}`;

export const LOGS_API = {
  activity: `${SA}/activity-logs`,
  activitySummary: `${SA}/activity-logs/summary`,
  audits: `${SA}/audit-logs`,
  userActivity: (id: string) => `${u(id)}/activity-logs`,
  userActivitySummary: (id: string) => `${u(id)}/activity-logs/summary`,
  userContacts: (id: string) => `${u(id)}/contacts/activity-logs`,
  userCampaigns: (id: string) => `${u(id)}/campaigns/activity-logs`,
  userApiLogs: (id: string) => `${u(id)}/api-logs`,
  userAudits: (id: string) => `${u(id)}/audit-logs`,
  filterOptions: `${SA}/log-filter-options`,
};

export const MAX_LIMIT = 100;

// ─── TYPES ────────────────────────────────────────────────────────────────────
export interface Paged<T> {
  rows: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ActivityLog {
  id: string;
  description: string;
  userId: string;
  userName: string;
  userEmail: string;
  companyId: string;
  /** entity_type — the column the backend's `type` filter matches (AUTH, CONTACT, WALLET…). */
  type: string;
  entityType: string;
  action: string;
  status: string;
  entityId: string;
  createdAt: string;
  requestMethod: string;
  apiEndpoint: string;
  ipAddress: string;
  userAgent: string;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorName: string;
  actorEmail: string;
  companyId: string;
  targetId: string;
  targetName: string;
  targetEmail: string;
  /** Derived from the action: AUTH, WALLET, SUBSCRIPTION, USER, COMPANY… */
  type: string;
  status: string;
  action: string;
  reason: string;
  description: string;
  createdAt: string;
}

export type TimeFrame = "today" | "yesterday" | "7days" | "30days" | "90days";

export interface ActivityFilters {
  page: number;
  limit: number;
  user_id?: string;
  company_id?: string;
  type?: string;
  action?: string;
  status?: string;
  entity_id?: string;
  search?: string;
  date_from?: string;
  date_to?: string;
  time_frame?: TimeFrame;
}

export interface AuditFilters {
  page: number;
  limit: number;
  actor_id?: string;
  target_id?: string;
  company_id?: string;
  /** Derived audit type (AUTH, WALLET, SUBSCRIPTION, USER, COMPANY…). */
  type?: string;
  action?: string;
  search?: string;
  date_from?: string;
  date_to?: string;
  time_frame?: TimeFrame;
}

export type StatusCounts = Record<string, number>;

export interface FilterOption {
  value: string;
  description: string;
}

export interface LogFilterOptions {
  types: FilterOption[];
  statuses: FilterOption[];
  timeFrames: string[];
}

/** Used until /log-filter-options answers (or if it's unavailable). Mirrors the backend list. */
export const FALLBACK_FILTER_OPTIONS: LogFilterOptions = {
  types: [
    { value: "USER", description: "User account and profile changes" },
    { value: "AUTH", description: "Sign-ins and delegated login sessions" },
    { value: "MESSAGE", description: "Message operations" },
    { value: "SUBSCRIPTION", description: "Plan assignments and subscription changes" },
    { value: "CAMPAIGN", description: "Campaign creation, updates and execution" },
    { value: "WALLET", description: "Credit and wallet operations" },
    { value: "CONTACT", description: "Contact creation, edits, imports and deletion" },
    { value: "CHATBOT", description: "Chatbot operations" },
    { value: "WABA", description: "WhatsApp Business account operations" },
    { value: "COMPANY", description: "Company configuration changes" },
    { value: "API_REQUEST", description: "Authenticated API requests with HTTP result and duration" },
    { value: "TEAM", description: "Team and permission operations" },
    { value: "TEMPLATE", description: "Message template operations" },
    { value: "SUPPORT", description: "Support ticket operations" },
    { value: "WEBHOOK", description: "Recorded webhook events" },
    { value: "API_KEY", description: "API key management" },
  ],
  statuses: [
    { value: "INFO", description: "Informational events explicitly recorded as INFO." },
    { value: "SUCCESS", description: "Successful operations and API responses below HTTP 400." },
    { value: "WARNING", description: "Warnings and HTTP 4xx API responses." },
    { value: "ERROR", description: "Errors and HTTP 5xx API responses." },
  ],
  timeFrames: ["today", "yesterday", "7days", "30days", "90days"],
};

let filterOptionsPromise: Promise<LogFilterOptions> | null = null;

/** Fetched once per page load and shared by every log view. */
export function fetchLogFilterOptions(): Promise<LogFilterOptions> {
  if (!filterOptionsPromise) {
    filterOptionsPromise = axiosInstance
      .get(LOGS_API.filterOptions)
      .then(({ data }) => {
        const d = data?.data ?? data ?? {};
        const opts = (list: any): FilterOption[] =>
          Array.isArray(list)
            ? list
                .map((x: any) =>
                  typeof x === "string"
                    ? { value: x.toUpperCase(), description: "" }
                    : { value: str(x.value).toUpperCase(), description: str(x.description) },
                )
                .filter((x: FilterOption) => x.value)
            : [];
        const types = opts(d.types);
        const statuses = opts(d.statuses);
        const timeFrames: string[] = Array.isArray(d.time_frames) ? d.time_frames.map(str).filter(Boolean) : [];
        return {
          types: types.length ? types : FALLBACK_FILTER_OPTIONS.types,
          statuses: statuses.length ? statuses : FALLBACK_FILTER_OPTIONS.statuses,
          timeFrames: timeFrames.length ? timeFrames : FALLBACK_FILTER_OPTIONS.timeFrames,
        };
      })
      .catch(() => {
        filterOptionsPromise = null; // retry on next mount
        return FALLBACK_FILTER_OPTIONS;
      });
  }
  return filterOptionsPromise;
}

// ─── HELPERS ──────────────────────────────────────────────────────────────────
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/** Drop empty values so we never send `type=` etc. */
function clean<T extends object>(params: T): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") out[k] = v as string | number;
  });
  return out;
}

function paged<T>(json: any, map: (raw: any) => T, page: number, limit: number): Paged<T> {
  const d = json?.data;
  const rows: any[] = Array.isArray(d?.data) ? d.data : Array.isArray(d?.items) ? d.items : Array.isArray(d) ? d : [];
  const p = d?.pagination ?? json?.pagination ?? {};
  const total = Number(p.total ?? rows.length) || 0;
  const lim = Number(p.limit ?? limit) || limit;
  return {
    rows: rows.map(map),
    page: Number(p.page ?? page) || page,
    limit: lim,
    total,
    totalPages: Math.max(1, Number(p.totalPages ?? Math.ceil(total / lim)) || 1),
  };
}

function mapActivity(r: any): ActivityLog {
  return {
    id: str(r.id),
    description: str(r.description),
    userId: str(r.user_id),
    userName: str(r.user_name),
    userEmail: str(r.user_email),
    companyId: str(r.company_id),
    type: str(r.entity_type || r.type).toUpperCase(),
    entityType: str(r.entity_type || r.type).toUpperCase(),
    action: str(r.action),
    status: str(r.status).toUpperCase(),
    entityId: str(r.entity_id),
    createdAt: str(r.created_at),
    requestMethod: str(r.request_method),
    apiEndpoint: str(r.api_endpoint),
    ipAddress: str(r.ip_address),
    userAgent: str(r.user_agent),
  };
}

function mapAudit(r: any): AuditLog {
  return {
    id: str(r.id),
    actorId: str(r.actor_id),
    actorName: str(r.actor_name),
    actorEmail: str(r.actor_email),
    companyId: str(r.company_id),
    targetId: str(r.target_id),
    targetName: str(r.target_name),
    targetEmail: str(r.target_email),
    type: str(r.entity_type || r.type).toUpperCase(),
    status: str(r.status || "SUCCESS").toUpperCase(),
    action: str(r.action),
    reason: str(r.reason),
    description: str(r.description),
    createdAt: str(r.created_at),
  };
}

// ─── API CALLS ────────────────────────────────────────────────────────────────
export async function fetchActivity(endpoint: string, filters: ActivityFilters): Promise<Paged<ActivityLog>> {
  const limit = Math.min(MAX_LIMIT, filters.limit);
  const { data } = await axiosInstance.get(endpoint, { params: clean({ ...filters, limit }) });
  return paged(data, mapActivity, filters.page, limit);
}

/** Status counts for all rows matching the filters (not just one page). */
export async function fetchActivitySummary(
  endpoint: string,
  filters: Omit<ActivityFilters, "page" | "limit">,
): Promise<StatusCounts> {
  const { data } = await axiosInstance.get(endpoint, { params: clean(filters) });
  const d = data?.data ?? data ?? {};
  const counts: StatusCounts = {};
  const source = Array.isArray(d) ? d : Array.isArray(d.statuses) ? d.statuses : null;
  if (source) {
    source.forEach((x: any) => {
      const k = str(x.status ?? x.key).toUpperCase();
      if (k) counts[k] = Number(x.count ?? x.total ?? 0) || 0;
    });
  } else {
    const obj = d.counts && typeof d.counts === "object" ? d.counts : d;
    Object.entries(obj).forEach(([k, v]) => {
      if (typeof v === "number" || (typeof v === "string" && v !== "" && !isNaN(Number(v)))) {
        counts[k.toUpperCase()] = Number(v);
      }
    });
  }
  return counts;
}

export async function fetchAudits(endpoint: string, filters: AuditFilters): Promise<Paged<AuditLog>> {
  const limit = Math.min(MAX_LIMIT, filters.limit);
  const { data } = await axiosInstance.get(endpoint, { params: clean({ ...filters, limit }) });
  return paged(data, mapAudit, filters.page, limit);
}

/**
 * Pages through every matching row (100 per request). Not an atomic snapshot —
 * rows written while exporting may be skipped or repeated.
 */
export async function fetchAllPages<T, F extends { page: number; limit: number }>(
  fetcher: (filters: F) => Promise<Paged<T>>,
  filters: F,
  maxRows = 10_000,
): Promise<{ rows: T[]; truncated: boolean }> {
  const rows: T[] = [];
  for (let page = 1; ; page++) {
    const res = await fetcher({ ...filters, page, limit: MAX_LIMIT });
    rows.push(...res.rows);
    if (rows.length >= maxRows) return { rows: rows.slice(0, maxRows), truncated: true };
    if (page >= res.totalPages || res.rows.length === 0) return { rows, truncated: false };
  }
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const esc = (v: string | number) => {
    let s = String(v ?? "");
    // Neutralise spreadsheet formula injection from user-controlled text.
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [headers, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ─── DISPLAY ──────────────────────────────────────────────────────────────────
export function formatDateTime(raw: string): string {
  if (!raw) return "—";
  const d = new Date(raw);
  if (isNaN(d.getTime())) return raw;
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function relativeTime(raw: string): string {
  if (!raw) return "—";
  const t = new Date(raw).getTime();
  if (isNaN(t)) return raw;
  const mins = Math.floor((Date.now() - t) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr${hrs > 1 ? "s" : ""} ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days} day${days > 1 ? "s" : ""} ago`;
  return formatDateTime(raw);
}

export function shortId(id: string): string {
  if (!id) return "—";
  return id.length <= 14 ? id : `${id.slice(0, 8)}…${id.slice(-4)}`;
}
