"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { AlertTriangle, Download, RefreshCw, Search, ShieldCheck } from "lucide-react";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";
import IconButton from "@/components/ui/IconButton";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import Pagination from "@/components/ui/Pagination";
import Table from "@/components/ui/Table";
import type { Column } from "@/components/ui/Table";
import { cn } from "@/lib/utils";
import {
  AuditFilters,
  AuditLog,
  downloadCsv,
  fetchAllPages,
  fetchAudits,
  formatDateTime,
  relativeTime,
  shortId,
} from "@/lib/logsApi";
import Select from "@/components/ui/Select";
import { DetailRow, RangeValue, prettyEnum, rangeOptions, useDebounced, useLogFilterOptions } from "./shared";
import { PickedUser, UserPicker } from "./UserPicker";

const PAGE_SIZE = 20;

export interface AuditLogViewProps {
  endpoint: string;
  /** Global view: show target column + "affected user" selector. Off when the endpoint fixes the target. */
  showTarget?: boolean;
  compact?: boolean;
  exportName: string;
}

/** Administrative audits (superadmin_audit_logs). Read-only; no status/type/time_frame filters. */
export function AuditLogView({ endpoint, showTarget = true, compact = false, exportName }: AuditLogViewProps) {
  const [searchInput, setSearchInput] = useState("");
  const [actionInput, setActionInput] = useState("");
  const search = useDebounced(searchInput);
  const action = useDebounced(actionInput);
  const [target, setTarget] = useState<PickedUser | null>(null);
  const [type, setType] = useState("");
  const [range, setRange] = useState<RangeValue>("30days");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const filterOptions = useLogFilterOptions();

  const [rows, setRows] = useState<AuditLog[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<AuditLog | null>(null);
  const [exporting, setExporting] = useState(false);
  const [tick, setTick] = useState(0);

  // Audits have no severity history (every row is SUCCESS), so there's no status filter.
  const filters = useMemo<Omit<AuditFilters, "page" | "limit">>(() => {
    const f: Omit<AuditFilters, "page" | "limit"> = {
      search: search.trim() || undefined,
      action: action.trim() || undefined,
      type: type || undefined,
      // target_id = the user the change was made to (actor_id would be the admin who made it).
      target_id: showTarget ? target?.id : undefined,
    };
    if (range === "custom") {
      f.date_from = dateFrom || undefined;
      f.date_to = dateTo || undefined;
    } else if (range !== "all") {
      f.time_frame = range;
    }
    return f;
  }, [search, action, type, target, range, dateFrom, dateTo, showTarget]);

  const typeDescription = filterOptions.types.find((t) => t.value === type)?.description;

  const filterKey = JSON.stringify([endpoint, filters]);
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 });
  const page = pageState.key === filterKey ? pageState.page : 1;
  const setPage = (p: number) => setPageState({ key: filterKey, page: p });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchAudits(endpoint, { ...filters, page, limit: PAGE_SIZE })
      .then((res) => {
        if (cancelled) return;
        setRows(res.rows);
        setTotal(res.total);
        setTotalPages(res.totalPages);
      })
      .catch((e) => {
        if (cancelled) return;
        setRows([]);
        setTotal(0);
        setError(e?.response?.data?.message || e?.message || "Failed to load audit logs");
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [endpoint, filters, page, tick]);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  const handleExport = async () => {
    setExporting(true);
    try {
      const { rows: all, truncated } = await fetchAllPages(
        (f: AuditFilters) => fetchAudits(endpoint, f),
        { ...filters, page: 1, limit: 100 },
      );
      if (all.length === 0) {
        toast("Nothing to export for these filters");
        return;
      }
      downloadCsv(
        `${exportName}-${new Date().toISOString().slice(0, 10)}.csv`,
        ["Time", "Type", "Action", "Description", "Reason", "Actor", "Actor email", "Actor ID", "Target", "Target email", "Target ID", "Company ID", "ID"],
        all.map((r) => [
          r.createdAt,
          r.type,
          r.action,
          r.description,
          r.reason,
          r.actorName,
          r.actorEmail,
          r.actorId,
          r.targetName,
          r.targetEmail,
          r.targetId,
          r.companyId,
          r.id,
        ]),
      );
      toast.success(
        truncated ? `Exported the first ${all.length.toLocaleString()} rows` : `Exported ${all.length.toLocaleString()} rows`,
      );
    } catch (e: any) {
      toast.error(e?.response?.data?.message || "Export failed");
    } finally {
      setExporting(false);
    }
  };

  const columns: Column<AuditLog>[] = [
    {
      key: "audit",
      header: "Change",
      render: (r) => (
        <div className="flex min-w-[18rem] items-start gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-lighter text-primary-text">
            <ShieldCheck size={16} />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-primary-text">
              {r.action ? prettyEnum(r.action) : "—"}
            </p>
            <p className="mt-0.5 line-clamp-2 max-w-[30rem] whitespace-normal text-[0.8125rem] text-foreground" title={r.description}>
              {r.description || "—"}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "actor",
      header: "Done by",
      render: (r) => (
        <div className="max-w-[14rem] leading-tight">
          <div className="truncate font-medium text-foreground">{r.actorName || "—"}</div>
          <div className="truncate text-xs text-muted-foreground">{r.actorEmail || shortId(r.actorId)}</div>
        </div>
      ),
    },
  ];
  if (showTarget) {
    columns.push({
      key: "target",
      header: "Target",
      render: (r) =>
        r.targetName || r.targetEmail ? (
          <div className="max-w-[14rem] leading-tight">
            <div className="truncate font-medium text-foreground">{r.targetName || "—"}</div>
            <div className="truncate text-xs text-muted-foreground">{r.targetEmail || shortId(r.targetId)}</div>
          </div>
        ) : (
          <span className="font-mono text-xs text-muted-foreground" title={r.targetId}>
            {shortId(r.targetId)}
          </span>
        ),
    });
  }
  columns.push(
    {
      key: "type",
      header: "Type",
      render: (r) => (r.type ? <Badge variant={type && r.type === type ? "primary" : "neutral"}>{prettyEnum(r.type)}</Badge> : "—"),
    },
    {
      key: "reason",
      header: "Reason",
      render: (r) => (
        <span className="block max-w-[16rem] truncate text-secondary-foreground" title={r.reason}>
          {r.reason || "—"}
        </span>
      ),
    },
    {
      key: "time",
      header: "Time",
      render: (r) => (
        <span className="whitespace-nowrap text-muted-foreground" title={formatDateTime(r.createdAt)}>
          {relativeTime(r.createdAt)}
        </span>
      ),
    },
  );

  return (
    <div>
      <Card padding="sm" className="mb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <Input
            wrapperClassName="min-w-0 flex-[1_1_15rem]"
            leftIcon={<Search size={15} />}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search description, reason, admin…"
            aria-label="Search audits"
          />
          {showTarget && <UserPicker value={target} onChange={setTarget} placeholder="Any affected user" />}
          <Input
            wrapperClassName="w-40"
            value={actionInput}
            onChange={(e) => setActionInput(e.target.value)}
            placeholder="Action…"
            aria-label="Filter by action"
          />
          <Select
            aria-label="Filter by type"
            wrapperClassName="w-40"
            value={type}
            title={typeDescription || undefined}
            onChange={(e) => setType(e.target.value)}
            options={[
              { value: "", label: "All types" },
              ...filterOptions.types.map((t) => ({ value: t.value, label: prettyEnum(t.value) })),
            ]}
          />
          <Select
            aria-label="Time range"
            wrapperClassName="w-40"
            value={range}
            onChange={(e) => setRange(e.target.value as RangeValue)}
            options={rangeOptions(filterOptions.timeFrames)}
          />
          {range === "custom" && (
            <div className="flex items-center gap-1.5">
              <Input
                type="date"
                aria-label="From date"
                wrapperClassName="w-40"
                value={dateFrom}
                max={dateTo || undefined}
                onChange={(e) => setDateFrom(e.target.value)}
              />
              <span className="text-sm text-muted-foreground">to</span>
              <Input
                type="date"
                aria-label="To date"
                wrapperClassName="w-40"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(e) => setDateTo(e.target.value)}
              />
            </div>
          )}
          <div className="ml-auto flex items-center gap-2">
            <span className="whitespace-nowrap text-sm text-muted-foreground">
              {loading ? "…" : `${total.toLocaleString("en-IN")} audits`}
            </span>
            <IconButton aria-label="Refresh" icon={<RefreshCw size={15} className={cn(loading && "animate-spin")} />} onClick={refresh} />
            <Button
              variant="secondary"
              leftIcon={<Download size={15} />}
              onClick={handleExport}
              isLoading={exporting}
              disabled={loading || total === 0}
            >
              Export
            </Button>
          </div>
        </div>
        {type && typeDescription && (
          <p className="mt-2 px-1 text-xs text-muted-foreground">
            <span className="font-medium text-secondary-foreground">{prettyEnum(type)}:</span> {typeDescription}
          </p>
        )}
      </Card>

      {error && !loading ? (
        <Card padding="none">
          <EmptyState
            icon={<AlertTriangle size={20} />}
            title="Couldn't load audit logs"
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
          rowKey={(r) => r.id}
          loading={loading}
          onRowClick={setDetail}
          maxHeight={compact ? "28rem" : "60vh"}
          emptyMessage="No audits found"
          emptyDescription="Only instrumented administrative changes are recorded here."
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
          onPageChange={setPage}
        />
      )}

      {detail && (
        <Modal isOpen onClose={() => setDetail(null)} title="Audit details" size="lg">
          <div className="mb-4 rounded-lg border border-border-subtle bg-surface-muted p-4">
            <Badge variant="primary" className="mb-2">
              {detail.action ? prettyEnum(detail.action) : "—"}
            </Badge>
            {/* Plain text only. */}
            <p className="whitespace-pre-wrap break-words text-sm text-foreground">{detail.description || "—"}</p>
          </div>
          <dl>
            <DetailRow label="Time">
              {formatDateTime(detail.createdAt)}{" "}
              <span className="text-muted-foreground">· {relativeTime(detail.createdAt)}</span>
            </DetailRow>
            <DetailRow label="Done by">
              {(detail.actorName || detail.actorEmail) && (
                <>
                  {detail.actorName}{" "}
                  {detail.actorEmail && <span className="text-muted-foreground">({detail.actorEmail})</span>}
                </>
              )}
            </DetailRow>
            <DetailRow label="Actor ID" mono>{detail.actorId}</DetailRow>
            <DetailRow label="Target">
              {(detail.targetName || detail.targetEmail) && (
                <>
                  {detail.targetName}{" "}
                  {detail.targetEmail && <span className="text-muted-foreground">({detail.targetEmail})</span>}
                </>
              )}
            </DetailRow>
            <DetailRow label="Target ID" mono>{detail.targetId}</DetailRow>
            <DetailRow label="Type">{detail.type && prettyEnum(detail.type)}</DetailRow>
            <DetailRow label="Company ID" mono>{detail.companyId}</DetailRow>
            <DetailRow label="Reason">{detail.reason}</DetailRow>
            <DetailRow label="Audit ID" mono>{detail.id}</DetailRow>
          </dl>
        </Modal>
      )}
    </div>
  );
}

export default AuditLogView;
