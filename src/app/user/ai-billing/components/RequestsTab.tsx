"use client";

import { useCallback, useState } from "react";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import Button from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import IconButton from "@/components/ui/IconButton";
import Select from "@/components/ui/Select";
import Table from "@/components/ui/Table";
import type { Column } from "@/components/ui/Table";
import {
  AiRequest,
  AiRequestStatus,
  fetchAiUsage,
  formatCount,
  formatCredits,
  formatInr,
  formatInt,
} from "@/lib/aiBillingApi";
import { formatDateTime, relativeTime, shortId } from "@/lib/logsApi";
import { RequestModal } from "./RequestModal";
import {
  AccountFilter,
  ListPagination,
  LoadError,
  RequestStatusBadge,
  ScopeProps,
  UserCell,
  humanize,
  isOpenRequest,
  toApiScope,
  usePagedList,
  usePeriod,
  useUserNames,
} from "./shared";

export type StatusFilter = "" | AiRequestStatus;

export function RequestsTab({
  status,
  onStatusChange,
  ...scopeProps
}: ScopeProps & { status: StatusFilter; onStatusChange: (s: StatusFilter) => void }) {
  const { scope, companies } = scopeProps;
  // Arriving to resolve requests: show all time, so an old hold isn't hidden by the period.
  const { period, control } = usePeriod(status === "review" || status === "pending" ? "all" : "30");
  const fetchPage = useCallback(
    (page: number) => fetchAiUsage(toApiScope(scope), period, page, status || undefined),
    [scope, period, status],
  );
  const { rows, total, page, setPage, loading, error, reload } = usePagedList(fetchPage, "Failed to load AI requests.");
  const [selected, setSelected] = useState<AiRequest | null>(null);
  const userName = useUserNames(rows.map((r) => r.userId));
  const companyName = (id: string) => companies.find((c) => c.id === id)?.name ?? shortId(id);

  const columns: Column<AiRequest>[] = [
    {
      key: "time",
      header: "Time",
      render: (r) => (
        <span className="text-muted-foreground" title={formatDateTime(r.createdAt)}>
          {relativeTime(r.createdAt)}
        </span>
      ),
    },
    {
      key: "user",
      header: "Account",
      render: (r) => <UserCell id={r.userId} name={userName(r.userId)} sub={companyName(r.companyId)} />,
    },
    {
      key: "model",
      header: "Model",
      render: (r) => (
        <div className="leading-tight">
          <div>{r.model}</div>
          <div className="text-xs text-muted-foreground">{humanize(r.source)}</div>
        </div>
      ),
    },
    { key: "status", header: "Status", render: (r) => <RequestStatusBadge status={r.status} /> },
    {
      key: "tokens",
      header: "Tokens in / out",
      align: "right",
      render: (r) => (
        <div className="leading-tight tabular-nums">
          <div>
            {formatInt(r.inputTokens)} / {formatInt(r.outputTokens)}
          </div>
          {r.cachedTokens > 0 && <div className="text-xs text-muted-foreground">{formatInt(r.cachedTokens)} cached</div>}
        </div>
      ),
    },
    {
      key: "reserved",
      header: "Reserved",
      align: "right",
      render: (r) => (
        <span className={cn("tabular-nums", isOpenRequest(r.status) ? "font-medium" : "text-muted-foreground")}>
          {formatCredits(r.reservedCredits)}
        </span>
      ),
    },
    {
      key: "charged",
      header: "Charged",
      align: "right",
      render: (r) => <span className="font-semibold tabular-nums">{formatCredits(r.chargedCredits)}</span>,
    },
    {
      key: "cost",
      header: "Est. cost",
      align: "right",
      render: (r) => <span className="tabular-nums text-secondary-foreground">{formatInr(r.costInr)}</span>,
    },
    {
      key: "provider",
      header: "Provider request",
      render: (r) => (
        <span className="font-mono text-xs text-muted-foreground" title={r.providerRequestId || undefined}>
          {shortId(r.providerRequestId)}
        </span>
      ),
    },
    {
      key: "action",
      header: "",
      align: "right",
      sticky: "right",
      render: (r) => (
        <Button
          size="sm"
          variant={isOpenRequest(r.status) ? "outline" : "ghost"}
          onClick={(e) => {
            e.stopPropagation();
            setSelected(r);
          }}
        >
          {isOpenRequest(r.status) ? "Resolve" : "Details"}
        </Button>
      ),
    },
  ];

  return (
    <div>
      <Card padding="sm" className="mb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <AccountFilter {...scopeProps} />
          <Select
            aria-label="Filter by status"
            wrapperClassName="w-44"
            value={status}
            onChange={(e) => onStatusChange(e.target.value as StatusFilter)}
            options={[
              { value: "", label: "All statuses" },
              { value: "review", label: "Needs review" },
              { value: "pending", label: "Pending" },
              { value: "completed", label: "Completed" },
              { value: "failed", label: "Failed / released" },
            ]}
          />
          {control}
          <div className="ml-auto flex items-center gap-2">
            <span className="whitespace-nowrap text-sm text-muted-foreground">
              {loading ? "…" : formatCount(total, "request")}
            </span>
            <IconButton
              aria-label="Refresh requests"
              icon={<RefreshCw size={15} className={cn(loading && "animate-spin")} />}
              onClick={reload}
            />
          </div>
        </div>
      </Card>

      {error && !loading ? (
        <LoadError title="Couldn't load AI requests" message={error} onRetry={reload} />
      ) : (
        <Table
          columns={columns}
          data={rows}
          rowKey={(r) => r.id}
          loading={loading}
          onRowClick={setSelected}
          maxHeight="60vh"
          emptyMessage="No AI requests"
          emptyDescription="Try another period, status or account."
        />
      )}
      {!loading && !error && <ListPagination page={page} total={total} onPageChange={setPage} />}

      {selected && (
        <RequestModal
          request={selected}
          account={`${userName(selected.userId)?.name || shortId(selected.userId)} · ${companyName(selected.companyId)}`}
          onClose={() => setSelected(null)}
          onResolved={() => {
            setSelected(null);
            reload();
          }}
          onUnknownOutcome={reload}
        />
      )}
    </div>
  );
}
