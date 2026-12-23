"use client";

import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { axiosInstance } from "@/lib/axiosInstance";
import { AiPage, AiPeriod, AiRequestStatus, AiScope, AI_PAGE_SIZE, aiError } from "@/lib/aiBillingApi";
import { shortId } from "@/lib/logsApi";
import { CompanyPicker } from "@/app/user/all-user/components/CompanyPicker";
import type { CompanyOption } from "@/app/user/all-user/hooks/useCompanies";
import { PickedUser, UserPicker } from "@/components/admin/logs/UserPicker";
import Badge from "@/components/ui/Badge";
import type { BadgeVariant } from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";
import Input from "@/components/ui/Input";
import Pagination from "@/components/ui/Pagination";
import Select from "@/components/ui/Select";

// ─── ACCOUNT SCOPE ────────────────────────────────────────────────────────────

/** Shared by every tab, so picking an account on one tab carries over to the others. */
export interface AccountScope {
  companyId: string;
  user: PickedUser | null;
}

export const ALL_ACCOUNTS: AccountScope = { companyId: "", user: null };

export function toApiScope(s: AccountScope): AiScope {
  return { companyId: s.companyId || undefined, userId: s.user?.id };
}

export interface ScopeProps {
  scope: AccountScope;
  onScopeChange: (scope: AccountScope) => void;
  companies: CompanyOption[];
  companiesLoading: boolean;
}

export function AccountFilter({ scope, onScopeChange, companies, companiesLoading }: ScopeProps) {
  return (
    <>
      <CompanyPicker
        value={scope.companyId || "ALL"}
        onChange={(id) => onScopeChange({ companyId: id === "ALL" ? "" : id, user: null })}
        companies={companies}
        loading={companiesLoading}
      />
      <UserPicker
        value={scope.user}
        companyId={scope.companyId || undefined}
        onChange={(user) => onScopeChange({ companyId: user?.companyId ?? scope.companyId, user })}
        placeholder={scope.companyId ? "All users in company" : "All users"}
      />
    </>
  );
}

// ─── PERIOD ───────────────────────────────────────────────────────────────────

type PeriodKey = "7" | "30" | "90" | "all" | "custom";

const DAY_MS = 86_400_000;

/** Period state that resolves to stable UTC bounds (they only change when the user changes them). */
export function usePeriod(initial: PeriodKey = "30") {
  const [key, setKey] = useState<PeriodKey>(initial);
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");

  const period = useMemo<AiPeriod>(() => {
    if (key === "all") return {};
    if (key === "custom") {
      return {
        from: fromDay ? `${fromDay}T00:00:00.000Z` : undefined,
        // `to` is exclusive, so include the whole selected day.
        to: toDay ? new Date(Date.parse(`${toDay}T00:00:00.000Z`) + DAY_MS).toISOString() : undefined,
      };
    }
    return { from: new Date(Date.now() - Number(key) * DAY_MS).toISOString() };
  }, [key, fromDay, toDay]);

  const control = (
    <>
      <Select
        aria-label="Period"
        wrapperClassName="w-40"
        value={key}
        onChange={(e) => setKey(e.target.value as PeriodKey)}
        options={[
          { value: "7", label: "Last 7 days" },
          { value: "30", label: "Last 30 days" },
          { value: "90", label: "Last 90 days" },
          { value: "all", label: "All time" },
          { value: "custom", label: "Custom (UTC)…" },
        ]}
      />
      {key === "custom" && (
        <div className="flex items-center gap-1.5">
          <Input
            type="date"
            aria-label="From date (UTC)"
            wrapperClassName="w-40"
            value={fromDay}
            max={toDay || undefined}
            onChange={(e) => setFromDay(e.target.value)}
          />
          <span className="text-sm text-muted-foreground">to</span>
          <Input
            type="date"
            aria-label="To date (UTC)"
            wrapperClassName="w-40"
            value={toDay}
            min={fromDay || undefined}
            onChange={(e) => setToDay(e.target.value)}
          />
        </div>
      )}
    </>
  );

  return { period, control };
}

// ─── DATA LOADING ─────────────────────────────────────────────────────────────

/** Runs `load` whenever it changes (memoize it) or on reload(); ignores out-of-order responses. */
export function useLoader<T>(load: () => Promise<T>, fallback: string) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const run = useRef(0);

  const reload = useCallback(async () => {
    const id = ++run.current;
    setLoading(true);
    setError(null);
    try {
      const result = await load();
      if (id === run.current) setData(result);
    } catch (e) {
      if (id !== run.current) return;
      // Drop stale data: showing another account's numbers next to an error would mislead.
      setData(null);
      setError(aiError(e, fallback));
    } finally {
      if (id === run.current) setLoading(false);
    }
  }, [load, fallback]);

  useEffect(() => {
    reload();
    return () => {
      run.current++;
    };
  }, [reload]);

  return { data, setData, loading, error, reload };
}

/** Paged list that returns to page 1 whenever the filters (i.e. `fetchPage`) change. */
export function usePagedList<T>(fetchPage: (page: number) => Promise<AiPage<T>>, fallback: string) {
  const [state, setState] = useState({ source: fetchPage, page: 1 });
  const page = state.source === fetchPage ? state.page : 1;
  const load = useCallback(() => fetchPage(page), [fetchPage, page]);
  const { data, loading, error, reload } = useLoader(load, fallback);
  return {
    rows: data?.rows ?? [],
    total: data?.total ?? 0,
    page,
    setPage: (p: number) => setState({ source: fetchPage, page: p }),
    loading,
    error,
    reload,
  };
}

export function ListPagination({
  page,
  total,
  onPageChange,
}: {
  page: number;
  total: number;
  onPageChange: (page: number) => void;
}) {
  const totalPages = Math.ceil(total / AI_PAGE_SIZE);
  if (totalPages <= 1) return null;
  return (
    <Pagination
      className="mt-4"
      currentPage={page}
      totalPages={totalPages}
      totalItems={total}
      itemsPerPage={AI_PAGE_SIZE}
      onPageChange={onPageChange}
    />
  );
}

export function LoadError({ title, message, onRetry }: { title: string; message: string; onRetry: () => void }) {
  return (
    <Card padding="none">
      <EmptyState
        icon={<AlertTriangle size={20} />}
        title={title}
        description={message}
        action={
          <Button variant="secondary" leftIcon={<RefreshCw size={15} />} onClick={onRetry}>
            Retry
          </Button>
        }
      />
    </Card>
  );
}

// ─── NAMES ────────────────────────────────────────────────────────────────────

interface AccountName {
  name: string;
  email: string;
}

// Reports only carry user IDs. Look each one up once per session; null = not found (e.g. deleted).
const nameCache = new Map<string, AccountName | null>();

export function useUserNames(ids: string[]) {
  const [, rerender] = useState(0);
  const key = Array.from(new Set(ids.filter(Boolean))).sort().join(",");

  useEffect(() => {
    const missing = key.split(",").filter((id) => id && !nameCache.has(id));
    if (!missing.length) return;
    let alive = true;
    Promise.all(
      missing.map(async (id) => {
        try {
          const { data } = await axiosInstance.get("/v1/super-admin/users", { params: { user_id: id, limit: 1 } });
          const d = data?.data;
          const list: any[] = Array.isArray(d?.items) ? d.items : Array.isArray(d?.data) ? d.data : [];
          const u = list.find((x) => String(x.id) === id);
          nameCache.set(id, u ? { name: String(u.name || ""), email: String(u.email || "") } : null);
        } catch {
          /* names are a convenience — the ID is still shown, and a later page load retries */
        }
      }),
    ).then(() => alive && rerender((n) => n + 1));
    return () => {
      alive = false;
    };
  }, [key]);

  return (id: string) => nameCache.get(id) ?? null;
}

export function UserCell({ id, name, sub }: { id: string; name: AccountName | null; sub?: ReactNode }) {
  return (
    <div className="max-w-[14rem] leading-tight" title={id}>
      <div className="truncate font-medium text-foreground">{name?.name || name?.email || shortId(id)}</div>
      {sub !== undefined ? <div className="truncate text-xs text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

// ─── STATUS ───────────────────────────────────────────────────────────────────

const STATUS: Record<AiRequestStatus, { label: string; variant: BadgeVariant }> = {
  completed: { label: "Completed", variant: "success" },
  pending: { label: "Pending", variant: "info" },
  review: { label: "Needs review", variant: "warning" },
  failed: { label: "Failed / released", variant: "neutral" },
};

export function RequestStatusBadge({ status }: { status: AiRequestStatus }) {
  const s = STATUS[status] ?? { label: status || "—", variant: "neutral" as BadgeVariant };
  return <Badge variant={s.variant}>{s.label}</Badge>;
}

export const isOpenRequest = (status: AiRequestStatus) => status === "pending" || status === "review";

/** "assistant_test" → "Assistant test" */
export const humanize = (v: string) => (v ? v.replace(/[_.]/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "—");

export function Stat({ label, value, hint }: { label: ReactNode; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-lg border border-border-subtle bg-surface-muted p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 font-semibold tabular-nums text-foreground">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}
