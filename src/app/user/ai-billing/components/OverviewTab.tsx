"use client";

import { useCallback } from "react";
import { Coins, Cpu, Gift, IndianRupee, RefreshCw, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import KpiCard from "@/components/admin/KpiCard";
import Alert from "@/components/ui/Alert";
import Button from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import IconButton from "@/components/ui/IconButton";
import Table from "@/components/ui/Table";
import type { Column } from "@/components/ui/Table";
import {
  AiRequestStatus,
  AiSummary,
  LIMITS,
  fetchAiSummary,
  fetchAiUsage,
  formatCount,
  formatCredits,
  formatInr,
  formatInt,
} from "@/lib/aiBillingApi";
import { AccountFilter, LoadError, RequestStatusBadge, ScopeProps, toApiScope, useLoader, usePeriod } from "./shared";
import { ProviderCard } from "./ProviderCard";

type StatusRow = AiSummary["byStatus"][number];

const columns: Column<StatusRow>[] = [
  { key: "status", header: "Status", render: (r) => <RequestStatusBadge status={r.status} /> },
  { key: "requests", header: "Requests", align: "right", render: (r) => formatInt(r.requests) },
  { key: "input", header: "Input tokens", align: "right", render: (r) => formatInt(r.inputTokens) },
  { key: "cached", header: "of which cached", align: "right", render: (r) => formatInt(r.cachedTokens) },
  { key: "output", header: "Output tokens", align: "right", render: (r) => formatInt(r.outputTokens) },
  { key: "cost", header: "Est. provider cost", align: "right", render: (r) => formatInr(r.costInr) },
  { key: "credits", header: "Credits charged", align: "right", render: (r) => formatCredits(r.credits) },
];

/** Unresolved requests across the platform, regardless of the filters above: old holds must not be hidden. */
async function fetchAttention() {
  const [review, stuck] = await Promise.all([
    fetchAiUsage({}, {}, 1, "review"),
    fetchAiUsage({}, { to: new Date(Date.now() - LIMITS.resolveAfterMs).toISOString() }, 1, "pending"),
  ]);
  return { review: review.total, stuck: stuck.total };
}

export function OverviewTab({
  onShowRequests,
  ...scopeProps
}: ScopeProps & { onShowRequests: (status: AiRequestStatus) => void }) {
  const { scope } = scopeProps;
  const { period, control } = usePeriod();
  const load = useCallback(() => fetchAiSummary(toApiScope(scope), period), [scope, period]);
  const { data, loading, error, reload } = useLoader(load, "Failed to load the AI usage summary.");

  const t = data?.totals;
  const show = (value: string | undefined) => (loading ? "…" : (value ?? "—"));
  const { data: attention, reload: reloadAttention } = useLoader(fetchAttention, "");
  const attentionRows: { status: AiRequestStatus; count: number; text: string }[] = [
    { status: "review", count: attention?.review ?? 0, text: "with an unknown provider outcome" },
    { status: "pending", count: attention?.stuck ?? 0, text: "pending for over 2 minutes" },
  ];
  const needsAttention = attentionRows.filter((a) => a.count > 0);

  return (
    <div className="space-y-6">
      <Card padding="sm">
        <div className="flex flex-wrap items-center gap-2.5">
          <AccountFilter {...scopeProps} />
          {control}
          <IconButton
            className="ml-auto"
            aria-label="Refresh overview"
            icon={<RefreshCw size={15} className={cn(loading && "animate-spin")} />}
            onClick={() => {
              reload();
              reloadAttention();
            }}
          />
        </div>
      </Card>

      {needsAttention.length > 0 && (
        <Alert
          variant="warning"
          title="Requests need your decision"
          message={
            <div className="space-y-2">
              <p>Customers&apos; credits stay on hold until each one is released or settled.</p>
              {needsAttention.map((a) => (
                <div key={a.status} className="flex flex-wrap items-center gap-3">
                  <span>
                    {formatInt(a.count)} {a.text}
                  </span>
                  <Button size="sm" variant="outline" onClick={() => onShowRequests(a.status)}>
                    View
                  </Button>
                </div>
              ))}
            </div>
          }
        />
      )}

      {error && !loading ? (
        <LoadError title="Couldn't load the overview" message={error} onRetry={reload} />
      ) : (
        <>
          <div
            className={cn(
              "grid grid-cols-1 gap-4 sm:grid-cols-2",
              data?.freeTrials ? "xl:grid-cols-5" : "xl:grid-cols-4",
            )}
          >
            <KpiCard
              label="Tokens used"
              value={show(t && formatInt(t.inputTokens + t.outputTokens))}
              icon={<Cpu size={18} />}
              hint={t ? `${formatInt(t.inputTokens)} in · ${formatInt(t.outputTokens)} out` : "in the selected period"}
            />
            <KpiCard
              label="Est. provider cost"
              value={show(t && formatInr(t.costInr))}
              icon={<IndianRupee size={18} />}
              tone="warning"
              hint="from your configured rates"
            />
            <KpiCard
              label="Credits charged"
              value={show(t && formatCredits(t.credits))}
              icon={<Coins size={18} />}
              tone="success"
              hint={t ? formatCount(t.requests, "request") : "in the selected period"}
            />
            <KpiCard
              label="Credits in wallets now"
              value={show(data ? formatCredits(data.walletTotal) : undefined)}
              icon={<Wallet size={18} />}
              tone="info"
              hint={
                data
                  ? `${formatCredits(data.walletReserved)} on hold · not limited by period`
                  : "current, not limited by period"
              }
            />
            {data?.freeTrials && (
              <KpiCard
                label="Free AI trial credits"
                value={show(formatCredits(data.freeTrials.credits))}
                icon={<Gift size={18} />}
                hint={`${formatCount(data.freeTrials.accounts, "owner")} · platform-funded, no INR charged`}
              />
            )}
          </div>

          <Card>
            <CardHeader
              divided
              title="Usage by request status"
              description="Requests through managed AI in the selected period. Assistants using a customer's own key are not included."
            />
            <Table
              columns={columns}
              data={data?.byStatus ?? []}
              rowKey={(r) => r.status}
              loading={loading}
              emptyMessage="No managed AI requests"
              emptyDescription="Nothing was generated in this period for the selected accounts."
            />
          </Card>
        </>
      )}

      <ProviderCard />
    </div>
  );
}
