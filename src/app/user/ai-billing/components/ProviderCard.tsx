"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CloudCog, ExternalLink } from "lucide-react";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import Select from "@/components/ui/Select";
import {
  PROVIDER_MAX_DAYS,
  ProviderCostPage,
  aiError,
  fetchAiProvider,
  fetchProviderCosts,
  formatMoney,
} from "@/lib/aiBillingApi";
import { formatDateTime } from "@/lib/logsApi";
import { Stat, useLoader } from "./shared";

/** OpenAI account status. Provider failures stay inside this card so local usage remains readable. */
export function ProviderCard() {
  const { data: provider, loading, error, reload } = useLoader(fetchAiProvider, "Failed to load the provider status.");

  return (
    <Card>
      <CardHeader
        divided
        icon={CloudCog}
        title="OpenAI account"
        description="Funded separately by you. Selling credit packs does not top it up."
        action={
          provider && (
            <a
              href={provider.billingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-primary-text hover:underline"
            >
              Open OpenAI billing <ExternalLink size={14} />
            </a>
          )
        }
      />
      {loading && !provider ? (
        <div className="h-20 animate-pulse rounded-lg bg-surface-muted" />
      ) : error || !provider ? (
        <Alert
          variant="error"
          message={
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{error}</span>
              <Button size="sm" variant="outline" onClick={reload}>
                Retry
              </Button>
            </div>
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Stat
              label="Prepaid balance"
              value={
                provider.prepaidBalanceUsd === null
                  ? "Unavailable via API"
                  : formatMoney(provider.prepaidBalanceUsd, "USD")
              }
              hint={provider.prepaidBalanceUsd === null ? "Check it on the OpenAI billing page" : undefined}
            />
            <Stat
              label="Generation key (shared)"
              value={
                <Badge variant={provider.generationKey ? "success" : "error"}>
                  {provider.generationKey ? "Configured" : "Not configured"}
                </Badge>
              }
              hint={provider.generationKey ? undefined : "Set OPENAI_API_KEY on the server to enable managed AI"}
            />
            <Stat
              label="Reporting key (optional)"
              value={
                <Badge variant={provider.reportingKey ? "success" : "neutral"}>
                  {provider.reportingKey ? "Configured" : "Not configured"}
                </Badge>
              }
              hint={provider.reportingKey ? undefined : "Set OPENAI_ADMIN_KEY on the server to see reported costs"}
            />
          </div>
          {provider.reportingKey && <ReportedCosts />}
        </div>
      )}
    </Card>
  );
}

function costRange(days: number) {
  // Whole UTC days, matching OpenAI's daily buckets. The end sits a minute back because the
  // server rejects an end time in its own future (clock differences).
  const end = Math.floor(Date.now() / 1000) - 60;
  const start = Math.floor(end / 86400) * 86400 - (days - 1) * 86400;
  return { start, end };
}

function ReportedCosts() {
  const [days, setDays] = useState(30);
  const [pages, setPages] = useState<ProviderCostPage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const range = useRef({ start: 0, end: 0 });
  const run = useRef(0);

  const loadPage = useCallback(async (page?: string) => {
    const id = ++run.current;
    setLoading(true);
    setError(null);
    try {
      // Follow-up pages must use the same start/end as the first page.
      const result = await fetchProviderCosts(range.current.start, range.current.end, page);
      if (id === run.current) setPages((prev) => (page ? [...prev, result] : [result]));
    } catch (e) {
      if (id === run.current) setError(aiError(e, "OpenAI costs are unavailable right now."));
    } finally {
      if (id === run.current) setLoading(false);
    }
  }, []);

  const start = useCallback(() => {
    range.current = costRange(days);
    setPages([]);
    loadPage();
  }, [days, loadPage]);

  useEffect(() => {
    start();
    return () => {
      run.current++;
    };
  }, [start]);

  const last = pages[pages.length - 1];
  const totals = new Map<string, number>();
  pages.forEach((p) => p.amounts.forEach((a) => totals.set(a.currency, (totals.get(a.currency) ?? 0) + a.value)));

  return (
    <div className="rounded-lg border border-border-subtle p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs text-muted-foreground">Cost reported by OpenAI</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-foreground">
            {loading && !pages.length
              ? "…"
              : !last
                ? "—"
                : totals.size
                  ? Array.from(totals, ([currency, value]) => formatMoney(value, currency)).join(" + ")
                  : "No costs reported"}
            {last?.nextPage && <span className="ml-2 text-sm font-normal text-warning">partial</span>}
          </div>
        </div>
        <Select
          aria-label="OpenAI cost period"
          wrapperClassName="w-44"
          value={String(days)}
          onChange={(e) => setDays(Number(e.target.value))}
          options={[
            { value: "1", label: "Today (UTC)" },
            { value: "7", label: "Last 7 days" },
            { value: "30", label: "Last 30 days" },
            { value: String(PROVIDER_MAX_DAYS), label: "Last 31 days (max)" },
          ]}
        />
      </div>
      {last && (
        <p className="mt-2 text-xs text-muted-foreground">
          {last.scope === "configured_project"
            ? "Covers the configured OpenAI project"
            : "Covers the whole OpenAI organization, including other workloads"}
          {" · "}fetched {formatDateTime(last.fetchedAt)} · can lag behind local usage
        </p>
      )}
      {error && (
        <Alert
          className="mt-3"
          variant="warning"
          message={
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{error}</span>
              <Button size="sm" variant="outline" onClick={() => (last?.nextPage ? loadPage(last.nextPage) : start())}>
                Retry
              </Button>
            </div>
          }
        />
      )}
      {last?.nextPage && !error && (
        <Button
          className="mt-3"
          size="sm"
          variant="outline"
          isLoading={loading}
          onClick={() => loadPage(last.nextPage!)}
        >
          Load remaining costs
        </Button>
      )}
    </div>
  );
}
