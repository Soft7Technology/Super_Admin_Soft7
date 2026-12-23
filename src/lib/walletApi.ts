import { axiosInstance } from "@/lib/axiosInstance";

/**
 * Superadmin platform wallet.
 *  - fee income (subscription_commission / subscription_extension / plan_addon) credits it
 *  - manual company credits are transfers OUT of it (superadmin_transfer debit + superadmin_manual company credit)
 */
const SA = "/v1/super-admin";

export const WALLET_API = {
  wallet: `${SA}/wallet`,
  timeline: `${SA}/wallet/timeline`,
  transactions: `${SA}/wallet/transactions`,
  companyCredits: (companyId: string) => `${SA}/companies/${encodeURIComponent(companyId)}/credits`,
};

/** Fired after any wallet change so the top bar balance (and others) refetch. */
export const WALLET_REFRESH_EVENT = "sa:wallet-refresh";
export const notifyWalletChanged = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(WALLET_REFRESH_EVENT));
};

export const REFERENCE_TYPES: { value: string; label: string; direction: "in" | "out" }[] = [
  { value: "subscription_commission", label: "Subscription commission", direction: "in" },
  { value: "subscription_extension", label: "Subscription extension", direction: "in" },
  { value: "plan_addon", label: "Add-on purchase", direction: "in" },
  { value: "ai_credit_pack", label: "AI credit pack", direction: "in" },
  { value: "superadmin_transfer", label: "Transfer to company", direction: "out" },
];

export const referenceLabel = (v: string) =>
  REFERENCE_TYPES.find((r) => r.value === v)?.label ??
  (v ? v.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "—");

export interface PlatformWallet {
  walletUserId: string;
  balance: number;
  platformFeeTotal: number;
}

export interface TimelineMonth {
  /** YYYY-MM (UTC) */
  month: string;
  credits: number;
  debits: number;
  transactions: number;
}

export interface WalletTransaction {
  id: string;
  type: "credit" | "debit" | string;
  /** Always positive; sign comes from `type`. */
  amount: number;
  balanceAfter: number;
  referenceType: string;
  referenceId: string;
  description: string;
  companyId: string;
  companyName: string;
  createdAt: string;
}

export interface WalletTxFilters {
  page: number;
  limit: number;
  type?: "credit" | "debit";
  reference_type?: string;
  /** inclusive, YYYY-MM-DD (UTC) */
  from?: string;
  /** exclusive, YYYY-MM-DD (UTC) */
  to?: string;
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));

export async function fetchPlatformWallet(): Promise<PlatformWallet> {
  const { data } = await axiosInstance.get(WALLET_API.wallet);
  const d = data?.data ?? {};
  return {
    walletUserId: str(d.wallet_user_id),
    balance: num(d.balance),
    platformFeeTotal: num(d.platform_fee_total),
  };
}

export async function fetchWalletTimeline(year: number): Promise<TimelineMonth[]> {
  const { data } = await axiosInstance.get(WALLET_API.timeline, { params: { year } });
  const months: any[] = Array.isArray(data?.data?.months) ? data.data.months : [];
  return months
    .map((m) => ({
      month: str(m.month),
      credits: num(m.credits),
      debits: num(m.debits),
      transactions: num(m.transactions),
    }))
    .sort((a, b) => a.month.localeCompare(b.month)); // API is newest-first; charts read left→right
}

export async function fetchWalletTransactions(f: WalletTxFilters) {
  const params: Record<string, string | number> = { page: f.page, limit: Math.min(100, f.limit) };
  params.type = f.type ?? "all";
  if (f.reference_type) params.reference_type = f.reference_type;
  if (f.from) params.from = f.from;
  if (f.to) params.to = f.to;
  const { data } = await axiosInstance.get(WALLET_API.transactions, { params });
  const d = data?.data ?? {};
  const rows: any[] = Array.isArray(d.data) ? d.data : Array.isArray(d.items) ? d.items : [];
  const p = d.pagination ?? {};
  const total = num(p.total ?? rows.length);
  const limit = num(p.limit ?? f.limit) || f.limit;
  return {
    rows: rows.map(
      (r): WalletTransaction => ({
        id: str(r.id),
        type: str(r.type).toLowerCase(),
        amount: Math.abs(num(r.amount)),
        balanceAfter: num(r.balance_after),
        referenceType: str(r.reference_type),
        referenceId: str(r.reference_id),
        description: str(r.description),
        companyId: str(r.company_id),
        companyName: str(r.company_name),
        createdAt: str(r.created_at),
      }),
    ),
    total,
    totalPages: Math.max(1, num(p.totalPages ?? Math.ceil(total / limit))),
  };
}

export interface TransferResult {
  transactionId: string;
  debitTransactionId: string;
  transferId: string;
  companyBalanceAfter: number;
  platformBalanceAfter: number | null;
  replayed: boolean;
}

/**
 * Move funds from the superadmin wallet to a company. Idempotent on request_id:
 * retry with the SAME request_id, amount and reason after an ambiguous failure.
 */
export async function transferToCompany(
  companyId: string,
  input: { amount: string; reason: string; requestId: string },
): Promise<TransferResult> {
  const { data } = await axiosInstance.post(WALLET_API.companyCredits(companyId), {
    amount: input.amount,
    reason: input.reason,
    request_id: input.requestId,
  });
  if (data?.success === false) throw new Error(data?.message || "Transfer failed");
  const d = data?.data ?? {};
  return {
    transactionId: str(d.transaction_id),
    debitTransactionId: str(d.debit_transaction_id),
    transferId: str(d.transfer_id),
    companyBalanceAfter: num(d.balance_after),
    platformBalanceAfter: d.platform_balance_after === undefined ? null : num(d.platform_balance_after),
    replayed: Boolean(d.replayed),
  };
}

export const inr = (n: number) =>
  `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const inrCompact = (n: number) =>
  n >= 1e7 ? `₹${(n / 1e7).toFixed(1)}Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(1)}L` : n >= 1e3 ? `₹${(n / 1e3).toFixed(1)}k` : `₹${Math.round(n)}`;

/** UTC month boundaries for /wallet/transactions: from inclusive, to exclusive. */
export function monthBounds(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return { from: `${month}-01`, to: `${next}-01` };
}
