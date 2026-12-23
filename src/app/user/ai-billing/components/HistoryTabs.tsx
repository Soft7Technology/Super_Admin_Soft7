"use client";

import { useCallback, useState } from "react";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { DetailRow } from "@/components/admin/logs/shared";
import Badge from "@/components/ui/Badge";
import type { BadgeVariant } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import IconButton from "@/components/ui/IconButton";
import Modal from "@/components/ui/Modal";
import Table from "@/components/ui/Table";
import type { Column } from "@/components/ui/Table";
import {
  AiAuditEntry,
  AiLedgerEntry,
  fetchAiAudit,
  fetchAiLedger,
  formatCount,
  formatCredits,
  formatInt,
  formatPaise,
} from "@/lib/aiBillingApi";
import { formatDateTime, relativeTime, shortId } from "@/lib/logsApi";
import {
  AccountFilter,
  ListPagination,
  LoadError,
  ScopeProps,
  UserCell,
  humanize,
  toApiScope,
  usePagedList,
  usePeriod,
  useUserNames,
} from "./shared";

function ListMeta({ loading, text, onRefresh }: { loading: boolean; text: string; onRefresh: () => void }) {
  return (
    <div className="ml-auto flex items-center gap-2">
      <span className="whitespace-nowrap text-sm text-muted-foreground">{loading ? "…" : text}</span>
      <IconButton
        aria-label="Refresh"
        icon={<RefreshCw size={15} className={cn(loading && "animate-spin")} />}
        onClick={onRefresh}
      />
    </div>
  );
}

// ─── LEDGER ───────────────────────────────────────────────────────────────────

const KINDS: Record<string, { label: string; variant: BadgeVariant }> = {
  purchase: { label: "Purchase", variant: "success" },
  adjustment: { label: "Adjustment", variant: "primary" },
  usage: { label: "Usage", variant: "neutral" },
  release: { label: "Hold released", variant: "info" },
  free_trial: { label: "Free trial", variant: "success" },
};

function ledgerNote(e: AiLedgerEntry): string {
  const d = e.details;
  if (e.kind === "purchase" && d.pack?.name) {
    const quantity = Number(d.quantity) || 1;
    const paid = Number(d.wholesale_total_paise);
    return `${d.pack.name}${quantity > 1 ? ` × ${quantity}` : ""}${paid ? ` · company paid ${formatPaise(paid)}` : ""}`;
  }
  if (e.kind === "free_trial") return "Platform-funded promotion · no wallet was charged";
  if (d.reason) return String(d.reason);
  if (d.model) return `${d.model} · ${humanize(String(d.source ?? ""))}`;
  return "—";
}

export function LedgerTab(scopeProps: ScopeProps) {
  const { scope, companies } = scopeProps;
  const { period, control } = usePeriod();
  const fetchPage = useCallback((page: number) => fetchAiLedger(toApiScope(scope), period, page), [scope, period]);
  const { rows, total, page, setPage, loading, error, reload } = usePagedList(fetchPage, "Failed to load the ledger.");
  const userName = useUserNames(rows.flatMap((r) => [r.userId, r.actorId]));

  const columns: Column<AiLedgerEntry>[] = [
    {
      key: "time",
      header: "Time",
      render: (r) => <span className="text-muted-foreground">{formatDateTime(r.createdAt)}</span>,
    },
    {
      key: "account",
      header: "Account",
      render: (r) => (
        <UserCell
          id={r.userId}
          name={userName(r.userId)}
          sub={companies.find((c) => c.id === r.companyId)?.name ?? shortId(r.companyId)}
        />
      ),
    },
    {
      key: "kind",
      header: "Type",
      render: (r) => {
        const k = KINDS[r.kind] ?? { label: humanize(r.kind), variant: "neutral" as BadgeVariant };
        return <Badge variant={k.variant}>{k.label}</Badge>;
      },
    },
    {
      key: "credits",
      header: "Credits",
      align: "right",
      render: (r) => (
        <span
          className={cn(
            "font-semibold tabular-nums",
            r.credits > 0 ? "text-success" : r.credits < 0 ? "text-error" : "text-muted-foreground",
          )}
        >
          {r.credits > 0 ? "+" : r.credits < 0 ? "−" : ""}
          {formatCredits(Math.abs(r.credits))}
        </span>
      ),
    },
    {
      key: "balance",
      header: "Balance after",
      align: "right",
      render: (r) => <span className="tabular-nums text-secondary-foreground">{formatCredits(r.balanceAfter)}</span>,
    },
    {
      key: "note",
      header: "Details",
      render: (r) => (
        <span className="block max-w-[22rem] truncate text-secondary-foreground" title={ledgerNote(r)}>
          {ledgerNote(r)}
        </span>
      ),
    },
    {
      key: "actor",
      header: "Done by",
      render: (r) =>
        r.actorId ? (
          <UserCell id={r.actorId} name={userName(r.actorId)} />
        ) : (
          <span className="text-muted-foreground">System</span>
        ),
    },
  ];

  return (
    <div>
      <Card padding="sm" className="mb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <AccountFilter {...scopeProps} />
          {control}
          <ListMeta loading={loading} text={formatCount(total, "entry", "entries")} onRefresh={reload} />
        </div>
      </Card>
      {error && !loading ? (
        <LoadError title="Couldn't load the ledger" message={error} onRetry={reload} />
      ) : (
        <Table
          columns={columns}
          data={rows}
          rowKey={(r) => r.id}
          loading={loading}
          maxHeight="60vh"
          emptyMessage="No ledger entries"
          emptyDescription="Try another period or account."
        />
      )}
      {!loading && !error && <ListPagination page={page} total={total} onPageChange={setPage} />}
    </div>
  );
}

// ─── CHANGE HISTORY ───────────────────────────────────────────────────────────

const ACTIONS: Record<string, string> = {
  "settings.updated": "Settings changed",
  "pack.created": "Pack created",
  "pack.updated": "Pack changed",
  "wallet.block": "Wallet access changed",
  "request.resolved": "Request resolved",
  "free_trial.granted": "Free AI trial granted",
};

const actionLabel = (action: string) => ACTIONS[action] ?? humanize(action);

function auditNote({ action, details: d }: AiAuditEntry): string {
  switch (action) {
    case "settings.updated": {
      const count = Array.isArray(d.models) ? d.models.length : 0;
      const trial =
        typeof d.free_trial_enabled === "boolean"
          ? ` · free trial ${d.free_trial_enabled ? `${formatInt(Number(d.free_trial_credits) || 0)} credits` : "off"}`
          : "";
      return `Managed AI ${d.enabled ? "on" : "off"} · ${formatCount(Number(d.credits_per_paise) || 0, "credit")} per paise · ${formatCount(
        count,
        "model",
      )}${trial}`;
    }
    case "pack.created":
    case "pack.updated":
      return `${d.name} · ${formatInt(Number(d.credits) || 0)} credits · ${formatPaise(
        Number(d.wholesale_price_paise) || 0,
      )} company / ${formatPaise(Number(d.retail_price_paise) || 0)} customer · ${d.active ? "on sale" : "disabled"}`;
    case "wallet.block":
      return `${d.blocked ? "Blocked" : "Unblocked"}: ${d.reason ?? ""}`;
    case "free_trial.granted":
      return `${formatInt(Number(d.credits) || 0)} credits to an account owner on the Free plan · platform-funded`;
    case "request.resolved":
      return `${d.status === "completed" ? "Settled" : "Released"}: ${d.reason ?? ""}`;
    default:
      return "—";
  }
}

export function AuditTab() {
  const { period, control } = usePeriod("90");
  const fetchPage = useCallback((page: number) => fetchAiAudit(period, page), [period]);
  const { rows, total, page, setPage, loading, error, reload } = usePagedList(
    fetchPage,
    "Failed to load the change history.",
  );
  const [selected, setSelected] = useState<AiAuditEntry | null>(null);
  const userName = useUserNames(rows.map((r) => r.actorId));

  const columns: Column<AiAuditEntry>[] = [
    {
      key: "time",
      header: "Time",
      render: (r) => <span className="text-muted-foreground">{formatDateTime(r.createdAt)}</span>,
    },
    { key: "action", header: "Change", render: (r) => <span className="font-medium">{actionLabel(r.action)}</span> },
    {
      key: "note",
      header: "Details",
      render: (r) => (
        <span className="block max-w-[32rem] truncate text-secondary-foreground" title={auditNote(r)}>
          {auditNote(r)}
        </span>
      ),
    },
    { key: "actor", header: "Done by", render: (r) => <UserCell id={r.actorId} name={userName(r.actorId)} /> },
  ];

  return (
    <div>
      <Card padding="sm" className="mb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          {control}
          <ListMeta loading={loading} text={formatCount(total, "change")} onRefresh={reload} />
        </div>
      </Card>
      {error && !loading ? (
        <LoadError title="Couldn't load the change history" message={error} onRetry={reload} />
      ) : (
        <Table
          columns={columns}
          data={rows}
          rowKey={(r) => r.id}
          loading={loading}
          onRowClick={setSelected}
          maxHeight="60vh"
          emptyMessage="No changes recorded"
          emptyDescription="Credit adjustments are recorded in the ledger."
        />
      )}
      {!loading && !error && <ListPagination page={page} total={total} onPageChange={setPage} />}

      {selected && (
        <Modal isOpen onClose={() => setSelected(null)} size="lg" title={actionLabel(selected.action)}>
          <dl className="m-0">
            <DetailRow label="Time">
              {formatDateTime(selected.createdAt)}{" "}
              <span className="text-muted-foreground">· {relativeTime(selected.createdAt)}</span>
            </DetailRow>
            <DetailRow label="Done by">{userName(selected.actorId)?.name || shortId(selected.actorId)}</DetailRow>
            <DetailRow label="Recorded values">
              <pre className="m-0 max-h-[50vh] overflow-auto whitespace-pre-wrap rounded-md bg-surface-muted p-3 font-mono text-xs">
                {JSON.stringify(selected.details, null, 2)}
              </pre>
            </DetailRow>
          </dl>
        </Modal>
      )}
    </div>
  );
}
