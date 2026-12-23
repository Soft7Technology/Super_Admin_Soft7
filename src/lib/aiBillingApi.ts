import { axiosInstance } from "@/lib/axiosInstance";

/**
 * Superadmin managed-AI billing (/v1/super-admin/ai-billing).
 *
 * Units — never mix these up:
 *  - prices and model rates are integer INR paise
 *  - credits are stored as microcredits (1 credit = 1,000,000 microcredits)
 *  - cost_micropaise / 100,000,000 = estimated INR cost
 * PostgreSQL bigint columns and SUMs arrive as strings, so everything goes through num().
 */
const BASE = "/v1/super-admin/ai-billing";
const MICRO = 1_000_000;

export const AI_PAGE_SIZE = 25;
export const PROVIDER_MAX_DAYS = 31;

/** Backend validation limits, mirrored so the forms can explain them before submitting. */
export const LIMITS = {
  creditsPerPaise: 1000,
  ratePaise: 10_000_000,
  maxInputTokens: [64, 100_000],
  maxOutputTokens: [16, 16_384],
  models: 25,
  packCredits: 10_000_000,
  packPricePaise: 100_000_000,
  adjustCredits: 10_000_000,
  settleTokens: 2_000_000,
  reason: 500,
  resolveAfterMs: 120_000,
  freeTrialCredits: [1, 100_000],
} as const;

// ─── TYPES ────────────────────────────────────────────────────────────────────

export interface AiModelRate {
  model: string;
  input_paise_per_million_tokens: number;
  cached_input_paise_per_million_tokens: number;
  output_paise_per_million_tokens: number;
  max_input_tokens: number;
  max_output_tokens: number;
}

export interface AiSettings {
  version: number;
  enabled: boolean;
  credits_per_paise: number;
  models: AiModelRate[];
  /** Absent when the server predates the free AI trial; then they're left out of saves too. */
  free_trial_enabled?: boolean;
  free_trial_credits?: number;
}

export interface AiPackInput {
  name: string;
  credits: number;
  wholesale_price_paise: number;
  retail_price_paise: number;
  active: boolean;
}

export interface AiPack extends AiPackInput {
  id: string;
  version: number;
}

export interface AiWallet {
  total: number;
  reserved: number;
  available: number;
  blocked: boolean;
}

export type AiRequestStatus = "pending" | "review" | "completed" | "failed";

export interface AiUsageTotals {
  requests: number;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  costInr: number;
  credits: number;
}

export interface AiSummary {
  byStatus: ({ status: AiRequestStatus } & AiUsageTotals)[];
  totals: AiUsageTotals;
  walletTotal: number;
  walletReserved: number;
  /** Free AI trial grants in the period; null when the server predates the offer. */
  freeTrials: { accounts: number; credits: number } | null;
}

export interface AiRequest {
  id: string;
  companyId: string;
  userId: string;
  status: AiRequestStatus;
  source: string;
  model: string;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  reservedCredits: number;
  chargedCredits: number;
  costInr: number;
  providerRequestId: string;
  providerUsage: Record<string, any> | null;
  createdAt: string;
  updatedAt: string;
}

export interface AiLedgerEntry {
  id: string;
  companyId: string;
  userId: string;
  actorId: string;
  kind: string;
  credits: number;
  balanceAfter: number;
  details: Record<string, any>;
  createdAt: string;
}

export interface AiAuditEntry {
  id: string;
  actorId: string;
  action: string;
  details: Record<string, any>;
  createdAt: string;
}

export interface AiProvider {
  generationKey: boolean;
  reportingKey: boolean;
  /** null = the provider does not expose it. Never show as zero. */
  prepaidBalanceUsd: number | null;
  billingUrl: string;
}

export interface ProviderCostPage {
  scope: string;
  fetchedAt: string;
  amounts: { currency: string; value: number }[];
  nextPage: string | null;
}

export interface AiScope {
  companyId?: string;
  userId?: string;
}

export interface AiPeriod {
  /** inclusive UTC ISO timestamp */
  from?: string;
  /** exclusive UTC ISO timestamp */
  to?: string;
}

export interface AiPage<T> {
  rows: T[];
  total: number;
}

// ─── HELPERS ──────────────────────────────────────────────────────────────────

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const obj = (v: unknown): Record<string, any> => (v && typeof v === "object" ? (v as Record<string, any>) : {});
const credits = (micro: unknown) => num(micro) / MICRO;
const costInr = (micropaise: unknown) => num(micropaise) / 100_000_000;

const scopeParams = (s: AiScope) => ({
  ...(s.companyId ? { company_id: s.companyId } : {}),
  ...(s.userId ? { user_id: s.userId } : {}),
});

async function get(path: string, params?: Record<string, unknown>): Promise<any> {
  const { data } = await axiosInstance.get(`${BASE}${path}`, { params });
  return data?.data ?? {};
}

export function aiError(e: any, fallback: string): string {
  return e?.response?.data?.message || e?.message || fallback;
}

export const isVersionConflict = (e: any) => e?.response?.data?.error?.code === "AI_VERSION_CONFLICT";

/** True when we can't tell whether the server applied the change (network failure, timeout, 5xx). */
export function isUnknownOutcome(e: any): boolean {
  const status = e?.response?.status;
  return !status || status >= 500 || status === 408;
}

// ─── SETTINGS & PACKS ─────────────────────────────────────────────────────────

function toSettings(d: any): AiSettings {
  return {
    version: num(d.version),
    enabled: d.enabled === true,
    credits_per_paise: num(d.credits_per_paise),
    models: (Array.isArray(d.models) ? d.models : []).map((m: any) => ({
      model: str(m.model),
      input_paise_per_million_tokens: num(m.input_paise_per_million_tokens),
      cached_input_paise_per_million_tokens: num(m.cached_input_paise_per_million_tokens),
      output_paise_per_million_tokens: num(m.output_paise_per_million_tokens),
      max_input_tokens: num(m.max_input_tokens),
      max_output_tokens: num(m.max_output_tokens),
    })),
    ...(typeof d.free_trial_enabled === "boolean"
      ? { free_trial_enabled: d.free_trial_enabled, free_trial_credits: num(d.free_trial_credits) }
      : {}),
  };
}

export const fetchAiSettings = async () => toSettings(await get("/settings"));

/** Replaces the whole model list. `version` must be the one the form was loaded with. */
export async function saveAiSettings(settings: AiSettings): Promise<AiSettings> {
  const { data } = await axiosInstance.put(`${BASE}/settings`, settings);
  return toSettings(data?.data ?? {});
}

export async function fetchAiPacks(): Promise<AiPack[]> {
  const d = await get("/catalog");
  return (Array.isArray(d.packs) ? d.packs : []).map((p: any) => ({
    id: str(p.id),
    version: num(p.version),
    name: str(p.name),
    credits: num(p.credits),
    wholesale_price_paise: num(p.wholesale_price_paise),
    retail_price_paise: num(p.retail_price_paise),
    active: p.active === true,
  }));
}

export async function createAiPack(input: AiPackInput) {
  await axiosInstance.post(`${BASE}/packs`, input);
}

export async function updateAiPack(id: string, version: number, input: AiPackInput) {
  await axiosInstance.put(`${BASE}/packs/${encodeURIComponent(id)}`, { ...input, version });
}

// ─── WALLETS ──────────────────────────────────────────────────────────────────

export async function fetchAiWallet(companyId: string, userId: string): Promise<AiWallet> {
  const d = await get("/wallet", { company_id: companyId, user_id: userId });
  return {
    total: num(d.balance_credits),
    reserved: num(d.reserved_credits),
    available: num(d.available_credits),
    blocked: d.blocked === true,
  };
}

/** Reuse the SAME idempotencyKey (and payload) when retrying after an unknown outcome. */
export async function adjustAiWallet(
  input: { companyId: string; userId: string; credits: number; reason: string },
  idempotencyKey: string,
) {
  await axiosInstance.post(
    `${BASE}/adjustments`,
    { company_id: input.companyId, user_id: input.userId, credits: input.credits, reason: input.reason },
    { headers: { "Idempotency-Key": idempotencyKey } },
  );
}

export async function setAiWalletBlocked(input: {
  companyId: string;
  userId: string;
  blocked: boolean;
  reason: string;
}) {
  await axiosInstance.put(`${BASE}/wallet-status`, {
    company_id: input.companyId,
    user_id: input.userId,
    blocked: input.blocked,
    reason: input.reason,
  });
}

// ─── REPORTS ──────────────────────────────────────────────────────────────────

const EMPTY_TOTALS: AiUsageTotals = {
  requests: 0,
  inputTokens: 0,
  cachedTokens: 0,
  outputTokens: 0,
  costInr: 0,
  credits: 0,
};

export async function fetchAiSummary(scope: AiScope, period: AiPeriod): Promise<AiSummary> {
  const d = await get("/summary", { ...scopeParams(scope), ...period });
  const byStatus = (Array.isArray(d.usage) ? d.usage : []).map((u: any) => ({
    status: str(u.status) as AiRequestStatus,
    requests: num(u.requests),
    inputTokens: num(u.input_tokens),
    cachedTokens: num(u.cached_input_tokens),
    outputTokens: num(u.output_tokens),
    costInr: costInr(u.cost_micropaise),
    credits: credits(u.charged_microcredits),
  }));
  const totals = byStatus.reduce(
    (t: AiUsageTotals, u: AiUsageTotals) => ({
      requests: t.requests + u.requests,
      inputTokens: t.inputTokens + u.inputTokens,
      cachedTokens: t.cachedTokens + u.cachedTokens,
      outputTokens: t.outputTokens + u.outputTokens,
      costInr: t.costInr + u.costInr,
      credits: t.credits + u.credits,
    }),
    EMPTY_TOTALS,
  );
  return {
    byStatus,
    totals,
    walletTotal: credits(d.balances?.balance_microcredits),
    walletReserved: credits(d.balances?.reserved_microcredits),
    // Grants are stored in whole credits, not microcredits.
    freeTrials: d.free_trials ? { accounts: num(d.free_trials.accounts), credits: num(d.free_trials.credits) } : null,
  };
}

async function getPage<T>(path: string, params: Record<string, unknown>, map: (r: any) => T): Promise<AiPage<T>> {
  const d = await get(path, { limit: AI_PAGE_SIZE, ...params });
  const rows: any[] = Array.isArray(d.data) ? d.data : [];
  return { rows: rows.map(map), total: num(d.total) };
}

export const fetchAiUsage = (scope: AiScope, period: AiPeriod, page: number, status?: AiRequestStatus) =>
  getPage<AiRequest>("/usage", { ...scopeParams(scope), ...period, page, ...(status ? { status } : {}) }, (r) => ({
    id: str(r.id),
    companyId: str(r.company_id),
    userId: str(r.user_id),
    status: str(r.status) as AiRequestStatus,
    source: str(r.source),
    model: str(r.model),
    inputTokens: num(r.input_tokens),
    cachedTokens: num(r.cached_input_tokens),
    outputTokens: num(r.output_tokens),
    reservedCredits: credits(r.reserved_microcredits),
    chargedCredits: credits(r.charged_microcredits),
    costInr: costInr(r.cost_micropaise),
    providerRequestId: str(r.provider_request_id),
    providerUsage: r.provider_usage && typeof r.provider_usage === "object" ? r.provider_usage : null,
    createdAt: str(r.created_at),
    updatedAt: str(r.updated_at),
  }));

export const fetchAiLedger = (scope: AiScope, period: AiPeriod, page: number) =>
  getPage<AiLedgerEntry>("/ledger", { ...scopeParams(scope), ...period, page }, (r) => ({
    id: str(r.id),
    companyId: str(r.company_id),
    userId: str(r.user_id),
    actorId: str(r.actor_id),
    kind: str(r.kind),
    credits: credits(r.delta_microcredits),
    balanceAfter: credits(r.balance_after_microcredits),
    details: obj(r.details),
    createdAt: str(r.created_at),
  }));

export const fetchAiAudit = (period: AiPeriod, page: number) =>
  getPage<AiAuditEntry>("/audit", { ...period, page }, (r) => ({
    id: str(r.id),
    actorId: str(r.actor_id),
    action: str(r.action),
    details: obj(r.details),
    createdAt: str(r.created_at),
  }));

export type ResolveInput =
  | { action: "release"; reason: string }
  | {
      action: "settle";
      reason: string;
      input_tokens: number;
      cached_input_tokens: number;
      output_tokens: number;
    };

export async function resolveAiRequest(id: string, input: ResolveInput) {
  await axiosInstance.post(`${BASE}/requests/${encodeURIComponent(id)}/resolve`, input);
}

// ─── PROVIDER ─────────────────────────────────────────────────────────────────

export async function fetchAiProvider(): Promise<AiProvider> {
  const d = await get("/provider");
  const url = str(d.billing_url);
  return {
    generationKey: d.generation_key_configured === true,
    reportingKey: d.reporting_key_configured === true,
    prepaidBalanceUsd: d.prepaid_balance_usd === null || d.prepaid_balance_usd === undefined ? null : num(d.prepaid_balance_usd),
    billingUrl: url.startsWith("https://") ? url : "https://platform.openai.com/settings/organization/billing/overview",
  };
}

export async function fetchProviderCosts(start: number, end: number, page?: string): Promise<ProviderCostPage> {
  const d = await get("/provider/costs", { start_time: start, end_time: end, ...(page ? { page } : {}) });
  const totals = new Map<string, number>();
  for (const bucket of Array.isArray(d.data) ? d.data : []) {
    for (const r of Array.isArray(bucket?.results) ? bucket.results : []) {
      const currency = str(r?.amount?.currency || "usd").toUpperCase();
      totals.set(currency, (totals.get(currency) ?? 0) + num(r?.amount?.value));
    }
  }
  return {
    scope: str(d.scope),
    fetchedAt: str(d.fetched_at),
    amounts: Array.from(totals, ([currency, value]) => ({ currency, value })),
    nextPage: d.has_more && d.next_page ? str(d.next_page) : null,
  };
}

// ─── DISPLAY ──────────────────────────────────────────────────────────────────

/** Single requests can cost fractions of a credit/rupee, so small values keep more decimals. */
const decimals = (n: number) => (Math.abs(n) > 0 && Math.abs(n) < 1 ? 6 : 2);

export const formatInt = (n: number) => n.toLocaleString("en-IN");
export const formatCount = (n: number, one: string, many = `${one}s`) => `${formatInt(n)} ${n === 1 ? one : many}`;
export const formatCredits = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: decimals(n) });
export const formatInr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: decimals(n) })}`;
export const formatPaise = (paise: number) => formatInr(paise / 100);

export function formatMoney(value: number, currency: string): string {
  try {
    return value.toLocaleString("en-IN", { style: "currency", currency, maximumFractionDigits: 4 });
  } catch {
    return `${value.toFixed(4)} ${currency}`;
  }
}

/** "149.50" → 14950. Null if not a valid rupee amount. */
export function rupeesToPaise(value: string): number | null {
  if (!/^\d+(\.\d{1,2})?$/.test(value.trim())) return null;
  return Math.round(parseFloat(value) * 100);
}

/** "1000" → 1000. NaN if not a plain non-negative whole number. */
export const wholeNumber = (value: string) => (/^\d+$/.test(value.trim()) ? Number(value) : NaN);
