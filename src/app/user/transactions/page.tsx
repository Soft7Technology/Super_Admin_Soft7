"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Landmark, RefreshCw, Wallet } from "lucide-react";
import { PageContainer, PageHeader } from "@/components/layout";
import KpiCard from "@/components/admin/KpiCard";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";
import Pagination from "@/components/ui/Pagination";
import SegmentedControl from "@/components/ui/SegmentedControl";
import Select from "@/components/ui/Select";
import Table from "@/components/ui/Table";
import type { Column } from "@/components/ui/Table";
import { cn } from "@/lib/utils";
import {
  PlatformWallet,
  REFERENCE_TYPES,
  TimelineMonth,
  WALLET_REFRESH_EVENT,
  WalletTransaction,
  fetchPlatformWallet,
  fetchWalletTimeline,
  fetchWalletTransactions,
  inr,
  referenceLabel,
} from "@/lib/walletApi";

const PAGE_SIZE = 25;

type TypeFilter = "all" | "credit" | "debit";

function formatDate(raw: string) {
  const d = new Date(raw);
  if (isNaN(d.getTime())) return raw || "—";
  return d.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function PlatformWalletPage() {
  const thisYear = new Date().getUTCFullYear();
  const [tick, setTick] = useState(0);

  // ── wallet + timeline ──
  const [wallet, setWallet] = useState<PlatformWallet | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const year = thisYear;
  const [months, setMonths] = useState<TimelineMonth[]>([]);
  const [timelineLoading, setTimelineLoading] = useState(true); // feeds the yearly KPI cards

  // ── history ──
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [refType, setRefType] = useState("");
  const [rows, setRows] = useState<WalletTransaction[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  // Refetch when a transfer happens elsewhere (e.g. Add Credit on Manage Companies).
  useEffect(() => {
    window.addEventListener(WALLET_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(WALLET_REFRESH_EVENT, refresh);
  }, [refresh]);

  useEffect(() => {
    let alive = true;
    fetchPlatformWallet()
      .then((w) => alive && (setWallet(w), setWalletError(null)))
      .catch((e) => alive && setWalletError(e?.response?.data?.message || "Couldn't load the platform wallet"));
    return () => {
      alive = false;
    };
  }, [tick]);

  useEffect(() => {
    let alive = true;
    setTimelineLoading(true);
    fetchWalletTimeline(year)
      .then((m) => alive && setMonths(m))
      .catch(() => alive && setMonths([]))
      .finally(() => alive && setTimelineLoading(false));
    return () => {
      alive = false;
    };
  }, [year, tick]);

  // Page resets to 1 whenever a filter changes.
  const filterKey = JSON.stringify([typeFilter, refType]);
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 });
  const page = pageState.key === filterKey ? pageState.page : 1;

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    fetchWalletTransactions({
      page,
      limit: PAGE_SIZE,
      type: typeFilter === "all" ? undefined : typeFilter,
      reference_type: refType || undefined,
    })
      .then((res) => {
        if (!alive) return;
        setRows(res.rows);
        setTotal(res.total);
        setTotalPages(res.totalPages);
      })
      .catch((e) => {
        if (!alive) return;
        setRows([]);
        setTotal(0);
        setError(e?.response?.data?.message || e?.message || "Couldn't load wallet history");
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [page, typeFilter, refType, tick]);

  // Year totals come from the timeline endpoint — never summed from one page of rows.
  const yearTotals = useMemo(
    () =>
      months.reduce(
        (acc, m) => ({ credits: acc.credits + m.credits, debits: acc.debits + m.debits, count: acc.count + m.transactions }),
        { credits: 0, debits: 0, count: 0 },
      ),
    [months],
  );

  const columns: Column<WalletTransaction>[] = [
    {
      key: "date",
      header: "Date",
      render: (t) => <span className="whitespace-nowrap text-secondary-foreground">{formatDate(t.createdAt)}</span>,
    },
    {
      key: "company",
      header: "Company",
      render: (t) => (
        <span className="block max-w-[12rem] truncate font-medium text-foreground" title={t.companyId}>
          {t.companyName || (t.companyId ? `${t.companyId.slice(0, 8)}…` : "—")}
        </span>
      ),
    },
    {
      key: "type",
      header: "Type",
      render: (t) =>
        t.type === "credit" ? (
          <Badge variant="success">
            <ArrowDownLeft size={12} className="mr-1" /> Credit
          </Badge>
        ) : (
          <Badge variant="error">
            <ArrowUpRight size={12} className="mr-1" /> Debit
          </Badge>
        ),
    },
    {
      key: "reference",
      header: "Reference",
      render: (t) => (
        <div className="leading-tight">
          <div className="text-[0.8125rem] text-foreground">{referenceLabel(t.referenceType)}</div>
          {t.referenceId && (
            <div className="font-mono text-[0.6875rem] text-muted-foreground" title={t.referenceId}>
              {t.referenceId.length > 14 ? `${t.referenceId.slice(0, 8)}…${t.referenceId.slice(-4)}` : t.referenceId}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      align: "right",
      render: (t) => (
        <span className={cn("font-semibold tabular-nums", t.type === "credit" ? "text-success" : "text-error")}>
          {t.type === "credit" ? "+" : "−"}
          {inr(t.amount)}
        </span>
      ),
    },
    {
      key: "balance",
      header: "Balance After",
      align: "right",
      render: (t) => <span className="tabular-nums text-secondary-foreground">{inr(t.balanceAfter)}</span>,
    },
    {
      key: "description",
      header: "Description",
      render: (t) => (
        <span className="block max-w-[22rem] truncate text-secondary-foreground" title={t.description}>
          {t.description || "—"}
        </span>
      ),
    },
  ];


  return (
    <PageContainer>
      <PageHeader
        title="Platform Wallet"
        description="Fee income into the superadmin wallet and credits transferred out to companies."
        actions={
          <Button variant="outline" leftIcon={<RefreshCw size={15} className={cn(loading && "animate-spin")} />} onClick={refresh}>
            Refresh
          </Button>
        }
      />

      {walletError && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-error-border bg-error-bg px-4 py-3 text-sm text-error">
          <AlertTriangle size={16} /> {walletError}
        </div>
      )}

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Wallet balance"
          value={wallet ? inr(wallet.balance) : "…"}
          icon={<Wallet size={18} />}
          hint="Includes opening balance and older receipts"
        />
        <KpiCard
          label="Platform fee income"
          value={wallet ? inr(wallet.platformFeeTotal) : "…"}
          icon={<Landmark size={18} />}
          tone="success"
          hint="All recorded fees, all time"
        />
        <KpiCard
          label={`Credits in · ${year}`}
          value={timelineLoading ? "…" : inr(yearTotals.credits)}
          icon={<ArrowDownLeft size={18} />}
          tone="info"
          hint={`${yearTotals.count.toLocaleString("en-IN")} transactions`}
        />
        <KpiCard
          label={`Transfers out · ${year}`}
          value={timelineLoading ? "…" : inr(yearTotals.debits)}
          icon={<ArrowUpRight size={18} />}
          tone="warning"
          hint="Credits sent to companies"
        />
      </div>

      {/* HISTORY */}
      <Card padding="sm" className="mb-4">
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedControl<TypeFilter>
            aria-label="Filter by type"
            value={typeFilter}
            onChange={setTypeFilter}
            options={[
              { value: "all", label: "All" },
              { value: "credit", label: "Credits" },
              { value: "debit", label: "Debits" },
            ]}
          />
          <Select
            aria-label="Filter by reference"
            wrapperClassName="w-56"
            value={refType}
            onChange={(e) => setRefType(e.target.value)}
            options={[{ value: "", label: "All references" }, ...REFERENCE_TYPES.map((r) => ({ value: r.value, label: r.label }))]}
          />
          <span className="ml-auto whitespace-nowrap text-sm text-muted-foreground">
            {loading ? "…" : `${total.toLocaleString("en-IN")} transactions`}
          </span>
        </div>
      </Card>

      {error && !loading ? (
        <Card padding="none">
          <EmptyState
            icon={<AlertTriangle size={20} />}
            title="Couldn't load wallet history"
            description={error}
            action={
              <Button variant="secondary" leftIcon={<RefreshCw size={15} />} onClick={refresh}>
                Retry
              </Button>
            }
          />
        </Card>
      ) : (
        <Table
          columns={columns}
          data={rows}
          rowKey={(t) => t.id}
          loading={loading}
          maxHeight="60vh"
          emptyMessage="No transactions"
          emptyDescription="Try other filters."
        />
      )}

      {!loading && !error && totalPages > 1 && (
        <Pagination
          className="mt-4"
          currentPage={page}
          totalPages={totalPages}
          totalItems={total}
          itemsPerPage={PAGE_SIZE}
          showInfo
          onPageChange={(p) => setPageState({ key: filterKey, page: p })}
        />
      )}
    </PageContainer>
  );
}
