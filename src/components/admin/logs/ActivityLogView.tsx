"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { AlertTriangle, Download, RefreshCw, Search } from "lucide-react";
import KpiCard from "@/components/admin/KpiCard";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";
import IconButton from "@/components/ui/IconButton";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import Pagination from "@/components/ui/Pagination";
import Select from "@/components/ui/Select";
import Table from "@/components/ui/Table";
import type { Column } from "@/components/ui/Table";
import { cn } from "@/lib/utils";
import {
  ActivityFilters,
  ActivityLog,
  StatusCounts,
  downloadCsv,
  fetchActivity,
  fetchActivitySummary,
  fetchAllPages,
  formatDateTime,
  relativeTime,
  shortId,
} from "@/lib/logsApi";
import {
  DetailRow,
  RangeValue,
  StatusDot,
  prettyEnum,
  rangeOptions,
  statusMeta,
  useDebounced,
  useLogFilterOptions,
} from "./shared";
import { PickedUser, UserPicker } from "./UserPicker";

const PAGE_SIZE = 20;

export interface ActivityLogViewProps {
  endpoint: string;
  /** Status-count cards are shown when set. */
  summaryEndpoint?: string;
  /** Show the user selector and User column (global view). */
  showUser?: boolean;
  /** Show the Type filter. Off for tabs whose endpoint fixes the type. */
  showTypeFilter?: boolean;
  /** API-request layout: method/endpoint/IP columns. */
  variant?: "default" | "api";
  /** Smaller layout for use inside a card/tab. */
  compact?: boolean;
  exportName: string;
}

export function ActivityLogView({
  endpoint,
  summaryEndpoint,
  showUser = false,
  showTypeFilter = true,
  variant = "default",
  compact = false,
  exportName,
}: ActivityLogViewProps) {
  // ── filters ──
  const [searchInput, setSearchInput] = useState("");
  const [actionInput, setActionInput] = useState("");
  const search = useDebounced(searchInput);
  const action = useDebounced(actionInput);
  const [user, setUser] = useState<PickedUser | null>(null);
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [range, setRange] = useState<RangeValue>("7days");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  // ── data ──
  const filterOptions = useLogFilterOptions();
  const [rawRows, setRows] = useState<ActivityLog[]>([]);
  // Every type value the API has returned so far — feeds the Type dropdown.
  const [seenTypes, setSeenTypes] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [counts, setCounts] = useState<StatusCounts | null>(null);
  const [countsLoading, setCountsLoading] = useState(false);
  const [detail, setDetail] = useState<ActivityLog | null>(null);
  const [exporting, setExporting] = useState(false);
  const [tick, setTick] = useState(0);

  // Everything except paging and status. Status is left out of the summary so the
  // cards keep showing the full breakdown and work as a status selector.
  const baseFilters = useMemo(() => {
    const f: Omit<ActivityFilters, "page" | "limit" | "status"> = {
      search: search.trim() || undefined,
      action: action.trim() || undefined,
      user_id: user?.id,
      type: type || undefined,
    };
    if (range === "custom") {
      f.date_from = dateFrom || undefined;
      f.date_to = dateTo || undefined;
    } else if (range !== "all") {
      f.time_frame = range;
    }
    return f;
  }, [search, action, user, type, range, dateFrom, dateTo]);

  // Page resets to 1 whenever any filter changes (without an extra fetch).
  const filterKey = JSON.stringify([endpoint, baseFilters, status]);
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 });
  const page = pageState.key === filterKey ? pageState.page : 1;
  const setPage = (p: number) => setPageState({ key: filterKey, page: p });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchActivity(endpoint, { ...baseFilters, status: status || undefined, page, limit: PAGE_SIZE })
      .then((res) => {
        if (cancelled) return;
        setRows(res.rows);
        setTotal(res.total);
        setTotalPages(res.totalPages);
        setSeenTypes((prev) => {
          const next = new Set(prev);
          res.rows.forEach((r) => r.type && next.add(r.type));
          return next.size === prev.length ? prev : Array.from(next);
        });
      })
      .catch((e) => {
        if (cancelled) return;
        setRows([]);
        setTotal(0);
        const apiMsg = e?.response?.data?.message || e?.response?.data?.error?.message;
        setError(
          e?.response?.status === 400 && type
            ? `The server rejected the type filter "${prettyEnum(type)}"${apiMsg ? `: ${apiMsg}` : "."} Pick another type.`
            : apiMsg || e?.message || "Failed to load activity",
        );
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint, baseFilters, status, page, tick]);

  // Safety net: only show rows that really match the chosen type, even if the
  // server ignores or loosely matches the filter.
  const rows = useMemo(
    () => (type ? rawRows.filter((r) => r.type === type || r.entityType === type) : rawRows),
    [rawRows, type],
  );

  // Backend-provided types first (with descriptions), plus any legacy types seen in the data.
  const typeOptions = useMemo(() => {
    const known = new Map(filterOptions.types.map((t) => [t.value, t.description]));
    [...seenTypes, ...(type ? [type] : [])].forEach((t) => !known.has(t) && known.set(t, ""));
    return Array.from(known, ([value, description]) => ({ value, description })).sort((a, b) =>
      prettyEnum(a.value).localeCompare(prettyEnum(b.value)),
    );
  }, [filterOptions.types, seenTypes, type]);
  const typeDescription = typeOptions.find((t) => t.value === type)?.description;
  const statusValues = filterOptions.statuses.map((s) => s.value);

  useEffect(() => {
    if (!summaryEndpoint) return;
    let cancelled = false;
    setCountsLoading(true);
    fetchActivitySummary(summaryEndpoint, baseFilters)
      .then((c) => !cancelled && setCounts(c))
      .catch(() => !cancelled && setCounts(null))
      .finally(() => !cancelled && setCountsLoading(false));
    return () => {
      cancelled = true;
    };
  }, [summaryEndpoint, baseFilters, tick]);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  const handleExport = async () => {
    setExporting(true);
    try {
      const { rows: all, truncated } = await fetchAllPages(
        (f: ActivityFilters) => fetchActivity(endpoint, f),
        { ...baseFilters, status: status || undefined, page: 1, limit: 100 },
      );
      if (all.length === 0) {
        toast("Nothing to export for these filters");
        return;
      }
      const headers = ["Time", "Status", "Type", "Action", "Description", "User", "Email", "User ID"];
      if (variant === "api") headers.push("Method", "Endpoint");
      headers.push("IP address", "User agent", "Entity ID", "ID");
      downloadCsv(
        `${exportName}-${new Date().toISOString().slice(0, 10)}.csv`,
        headers,
        all.map((r) => [
          r.createdAt,
          r.status,
          r.type,
          r.action,
          r.description,
          r.userName,
          r.userEmail,
          r.userId,
          ...(variant === "api" ? [r.requestMethod, r.apiEndpoint] : []),
          r.ipAddress,
          r.userAgent,
          r.entityId,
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

  // ── summary cards ──
  const extraStatuses = counts
    ? Object.keys(counts).filter((k) => !statusValues.includes(k) && k !== "TOTAL" && counts[k] > 0)
    : [];
  const cardStatuses = [...statusValues, ...extraStatuses];

  // ── columns ──
  const columns: Column<ActivityLog>[] = [];
  if (variant === "api") {
    columns.push({
      key: "request",
      header: "Request",
      render: (r) => (
        <div className="flex min-w-[18rem] items-start gap-3">
          <StatusDot status={r.status} />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {r.requestMethod && <MethodBadge method={r.requestMethod} />}
              <span className="truncate font-mono text-xs text-foreground" title={r.apiEndpoint}>
                {r.apiEndpoint || "—"}
              </span>
            </div>
            <p className="mt-0.5 line-clamp-1 max-w-[28rem] whitespace-normal text-[0.8125rem] text-secondary-foreground">
              {r.description}
            </p>
          </div>
        </div>
      ),
    });
  } else {
    columns.push({
      key: "activity",
      header: "Activity",
      render: (r) => (
        <div className="flex min-w-[18rem] items-start gap-3">
          <StatusDot status={r.status} />
          <p className="line-clamp-2 max-w-[30rem] whitespace-normal pt-1 text-[0.8125rem] text-foreground" title={r.description}>
            {r.description || "—"}
          </p>
        </div>
      ),
    });
  }
  if (showUser) {
    columns.push({
      key: "user",
      header: "User",
      render: (r) => (
        <div className="max-w-[14rem] leading-tight">
          <div className="truncate font-medium text-foreground">{r.userName || "—"}</div>
          <div className="truncate text-xs text-muted-foreground">{r.userEmail || shortId(r.userId)}</div>
        </div>
      ),
    });
  }
  if (variant !== "api") {
    columns.push(
      {
        key: "type",
        header: "Type",
        render: (r) =>
          r.type ? (
            <div className="flex flex-col items-start gap-0.5">
              <Badge variant={type && r.type === type ? "primary" : "neutral"}>{prettyEnum(r.type)}</Badge>
              {r.entityType && r.entityType !== r.type && (
                <span className="text-[0.6875rem] text-muted-foreground">{prettyEnum(r.entityType)}</span>
              )}
            </div>
          ) : (
            "—"
          ),
      },
      { key: "action", header: "Action", render: (r) => <span className="text-secondary-foreground">{r.action || "—"}</span> },
    );
  } else {
    columns.push({
      key: "ip",
      header: "IP",
      render: (r) => <span className="font-mono text-xs text-muted-foreground">{r.ipAddress || "—"}</span>,
    });
  }
  columns.push(
    {
      key: "status",
      header: "Status",
      render: (r) => <Badge variant={statusMeta(r.status).variant}>{statusMeta(r.status).label}</Badge>,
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
      {summaryEndpoint && (
        <div className={cn("mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4", compact ? "gap-3" : "mb-6 gap-4")}>
          {cardStatuses.map((s) => {
            const m = statusMeta(s);
            const selected = status === s;
            return (
              <KpiCard
                key={s}
                label={m.label}
                value={countsLoading || !counts ? "…" : (counts[s] ?? 0).toLocaleString("en-IN")}
                icon={m.icon}
                tone={m.tone}
                hint={selected ? "Filtering · click to clear" : "Click to filter"}
                onClick={() => setStatus(selected ? "" : s)}
                className={cn(selected && "ring-2 ring-primary")}
              />
            );
          })}
        </div>
      )}

      {/* FILTERS */}
      <Card padding="sm" className="mb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <Input
            wrapperClassName="min-w-0 flex-[1_1_15rem]"
            leftIcon={<Search size={15} />}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={variant === "api" ? "Search endpoint, status, description…" : "Search description, action, user…"}
            aria-label="Search activity"
          />
          {showUser && <UserPicker value={user} onChange={setUser} />}
          {showTypeFilter && (
            <Select
              aria-label="Filter by type"
              wrapperClassName="w-40"
              value={type}
              onChange={(e) => setType(e.target.value)}
              title={typeDescription || undefined}
              options={[{ value: "", label: "All types" }, ...typeOptions.map((t) => ({ value: t.value, label: prettyEnum(t.value) }))]}
            />
          )}
          <Select
            aria-label="Filter by status"
            wrapperClassName="w-36"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            options={[
              { value: "", label: "All statuses" },
              ...statusValues.map((s) => ({ value: s, label: statusMeta(s).label })),
            ]}
          />
          {variant !== "api" && (
            <Input
              wrapperClassName="w-36"
              value={actionInput}
              onChange={(e) => setActionInput(e.target.value)}
              placeholder="Action…"
              aria-label="Filter by action"
            />
          )}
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
              {loading ? "…" : `${total.toLocaleString("en-IN")} events`}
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
            title="Couldn't load activity"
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
          emptyMessage="No activity found"
          emptyDescription="Try a wider time range or fewer filters."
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

      {detail && <ActivityDetailModal log={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}

function MethodBadge({ method }: { method: string }) {
  const m = method.toUpperCase();
  const variant = m === "GET" ? "info" : m === "DELETE" ? "error" : m === "POST" ? "success" : "warning";
  return (
    <Badge variant={variant} className="font-mono text-[0.6875rem]">
      {m}
    </Badge>
  );
}

function ActivityDetailModal({ log, onClose }: { log: ActivityLog; onClose: () => void }) {
  const m = statusMeta(log.status);
  return (
    <Modal isOpen onClose={onClose} title="Activity details" size="lg">
      <div className="mb-4 flex items-start gap-3 rounded-lg border border-border-subtle bg-surface-muted p-4">
        <StatusDot status={log.status} />
        {/* Plain text only — descriptions are never rendered as HTML. */}
        <p className="whitespace-pre-wrap break-words text-sm text-foreground">{log.description || "—"}</p>
      </div>
      <dl>
        <DetailRow label="Status">
          <Badge variant={m.variant}>{m.label}</Badge>
        </DetailRow>
        <DetailRow label="Time">
          {formatDateTime(log.createdAt)} <span className="text-muted-foreground">· {relativeTime(log.createdAt)}</span>
        </DetailRow>
        <DetailRow label="Type">{log.type && prettyEnum(log.type)}</DetailRow>
        {log.entityType && log.entityType !== log.type && (
          <DetailRow label="Entity">{prettyEnum(log.entityType)}</DetailRow>
        )}
        <DetailRow label="Action">{log.action}</DetailRow>
        <DetailRow label="User">
          {(log.userName || log.userEmail) && (
            <>
              {log.userName} {log.userEmail && <span className="text-muted-foreground">({log.userEmail})</span>}
            </>
          )}
        </DetailRow>
        <DetailRow label="User ID" mono>{log.userId}</DetailRow>
        {log.companyId && <DetailRow label="Company ID" mono>{log.companyId}</DetailRow>}
        {log.entityId && <DetailRow label="Entity ID" mono>{log.entityId}</DetailRow>}
        {(log.requestMethod || log.apiEndpoint) && (
          <DetailRow label="Request" mono>
            {log.requestMethod} {log.apiEndpoint}
          </DetailRow>
        )}
        <DetailRow label="IP address" mono>{log.ipAddress}</DetailRow>
        <DetailRow label="User agent" mono>{log.userAgent}</DetailRow>
        <DetailRow label="Event ID" mono>{log.id}</DetailRow>
      </dl>
    </Modal>
  );
}

export default ActivityLogView;
