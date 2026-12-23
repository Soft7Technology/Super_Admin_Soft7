"use client";

import { ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  Boxes,
  CalendarDays,
  CalendarRange,
  IndianRupee,
  Package,
  Pencil,
  Plus,
  Puzzle,
  RefreshCw,
  Save,
  Search,
  Sparkles,
} from "lucide-react";
import { cn } from "@/lib/utils";
import KpiCard from "@/components/admin/KpiCard";
import { axiosInstance } from "@/lib/axiosInstance";
import { PageContainer, PageHeader } from "@/components/layout";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import IconButton from "@/components/ui/IconButton";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import SegmentedControl from "@/components/ui/SegmentedControl";
import Select from "@/components/ui/Select";
import Switch from "@/components/ui/Switch";
import Table from "@/components/ui/Table";
import type { Column } from "@/components/ui/Table";
import Textarea from "@/components/ui/Textarea";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import {
  AiPack,
  aiError,
  fetchAiPacks,
  fetchAiSettings,
  formatInt,
  isVersionConflict,
  updateAiPack,
} from "@/lib/aiBillingApi";
import { useAiPackForm } from "@/app/user/ai-billing/components/PacksTab";

// ─────────────────────────────────────────────────────────────────────────────
// API
// ─────────────────────────────────────────────────────────────────────────────

const API = {
  fees: "/v1/super-admin/billing/platform-fees",
  features: "/v1/super-admin/billing/features",
  addons: "/v1/super-admin/billing/addons",
  addon: (id: string) => `/v1/super-admin/billing/addons/${encodeURIComponent(id)}`,
};

const MAX_PAISE = 100_000_000; // ₹10,00,000

interface Feature {
  key: string;
  label: string;
  kind: "capacity" | "usage" | string;
  description?: string;
  addon_allowed: boolean;
  active: boolean;
}

interface Addon {
  id: string;
  name: string;
  feature_key: string;
  units: number;
  price_paise: number;
  active: boolean;
  /** Set for AI credit packs, which live in the AI billing catalog (units = credits). */
  ai?: AiPack;
}

/** Not a plan feature: the dropdown value that turns the pack into an AI credit pack. */
const AI_CREDITS = "__ai_credits__";

type AiCatalog = { creditsPerPaise: number; enabled: boolean };

const aiPackRow = (p: AiPack): Addon => ({
  id: `ai:${p.id}`,
  name: p.name,
  feature_key: AI_CREDITS,
  units: p.credits,
  price_paise: p.wholesale_price_paise,
  active: p.active,
  ai: p,
});

type AddonModalState = { mode: "create" } | { mode: "edit"; addon: Addon };

function unwrap(json: any): any {
  return json?.data ?? json;
}

function listFrom(json: any, ...keys: string[]): any[] {
  const d = unwrap(json);
  if (Array.isArray(d)) return d;
  for (const k of ["items", ...keys]) if (Array.isArray(d?.[k])) return d[k];
  return [];
}

function errMsg(e: any, fallback: string): string {
  return e?.response?.data?.message || e?.message || fallback;
}

const inr = (paise: number) =>
  `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/** "149.50" → 14950. Returns null if not a valid amount. */
function rupeesToPaise(value: string): number | null {
  if (!/^\d+(\.\d{1,2})?$/.test(value.trim())) return null;
  return Math.round(parseFloat(value) * 100);
}

const paiseToRupees = (p: number) => String(p / 100);

// ─────────────────────────────────────────────────────────────────────────────
// PAGE
// ─────────────────────────────────────────────────────────────────────────────

type Fees = { monthly: number; yearly: number };
type AddonFilter = "all" | "active" | "disabled";

export default function BillingSettingsPage() {
  const { confirm, dialog } = useConfirm();
  const [features, setFeatures] = useState<Feature[]>([]);
  const [addons, setAddons] = useState<Addon[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [fees, setFees] = useState<Fees | null>(null);
  const [feesLoading, setFeesLoading] = useState(true);
  const [feesError, setFeesError] = useState<string | null>(null);

  const [addonFilter, setAddonFilter] = useState<AddonFilter>("all");
  const [addonSearch, setAddonSearch] = useState("");

  const [addonModal, setAddonModal] = useState<AddonModalState | null>(null);
  // null while loading or when AI billing isn't available on the server.
  const [aiCatalog, setAiCatalog] = useState<AiCatalog | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [featureModal, setFeatureModal] = useState(false);

  const loadFees = useCallback(async () => {
    setFeesLoading(true);
    setFeesError(null);
    try {
      const { data } = await axiosInstance.get(API.fees);
      const d = unwrap(data);
      setFees({ monthly: Number(d?.monthly_fee_paise ?? 0), yearly: Number(d?.yearly_fee_paise ?? 0) });
    } catch (e) {
      setFeesError(errMsg(e, "Failed to load platform fees."));
    } finally {
      setFeesLoading(false);
    }
  }, []);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // AI credit packs come from the AI billing catalog; if that fails the regular add-ons still load.
      const aiPromise = Promise.all([fetchAiPacks(), fetchAiSettings()]).catch(() => null);
      const [f, a] = await Promise.all([axiosInstance.get(API.features), axiosInstance.get(API.addons)]);
      const ai = await aiPromise;
      setAiCatalog(ai ? { creditsPerPaise: ai[1].credits_per_paise, enabled: ai[1].enabled } : null);
      setFeatures(
        listFrom(f.data, "features").map((x: any) => ({
          key: String(x.key),
          label: String(x.label ?? x.key),
          kind: String(x.kind ?? "capacity"),
          description: x.description ?? "",
          addon_allowed: Boolean(x.addon_allowed),
          active: x.active !== false,
        })),
      );
      setAddons(
        listFrom(a.data, "addons").map((x: any) => ({
          id: String(x.id),
          name: String(x.name ?? ""),
          feature_key: String(x.feature_key ?? ""),
          units: Number(x.units ?? 0),
          price_paise: Number(x.price_paise ?? 0),
          active: x.active !== false,
        })).concat((ai?.[0] ?? []).map(aiPackRow)),
      );
    } catch (e) {
      setError(errMsg(e, "Failed to load add-ons and features."));
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshAll = useCallback(() => {
    loadFees();
    loadCatalog();
  }, [loadFees, loadCatalog]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const featureLabel = useMemo(() => {
    const m = new Map(features.map((f) => [f.key, f.label]));
    return (key: string) => (key === AI_CREDITS ? "AI credits" : (m.get(key) ?? key));
  }, [features]);

  const purchasableFeatures = features.filter((f) => f.active && f.addon_allowed);
  const activeAddons = addons.filter((a) => a.active).length;

  const visibleAddons = useMemo(() => {
    const q = addonSearch.trim().toLowerCase();
    return addons
      .filter((a) => (addonFilter === "all" ? true : addonFilter === "active" ? a.active : !a.active))
      .filter((a) => !q || `${a.name} ${a.feature_key} ${featureLabel(a.feature_key)}`.toLowerCase().includes(q))
      .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  }, [addons, addonFilter, addonSearch, featureLabel]);

  const toggleAddon = async (addon: Addon, active: boolean) => {
    if (togglingId) return;
    if (
      !active &&
      !(await confirm({
        title: `Disable "${addon.name}"?`,
        message: addon.ai
          ? "Companies will no longer be able to buy these AI credits. Credits already bought stay available."
          : "Companies will no longer be able to buy this pack. Past purchases are kept.",
        confirmLabel: "Disable pack",
        tone: "danger",
      }))
    )
      return;
    if (addon.ai) {
      setTogglingId(addon.id);
      try {
        const { id, version, ...input } = addon.ai;
        await updateAiPack(id, version, { ...input, active });
        toast.success(`"${addon.name}" ${active ? "enabled" : "disabled"}`);
      } catch (e) {
        toast.error(
          isVersionConflict(e)
            ? "This pack was changed by someone else. Showing the latest — please try again."
            : aiError(e, "Could not update the pack"),
        );
      } finally {
        // Reload either way: the next edit needs the pack's new version.
        await loadCatalog();
        setTogglingId(null);
      }
      return;
    }
    try {
      if (active) await axiosInstance.patch(API.addon(addon.id), { active: true });
      else await axiosInstance.delete(API.addon(addon.id));
      setAddons((prev) => prev.map((a) => (a.id === addon.id ? { ...a, active } : a)));
      toast.success(`"${addon.name}" ${active ? "enabled" : "disabled"}`);
    } catch (e) {
      toast.error(errMsg(e, "Could not update add-on"));
    }
  };

  const addonColumns: Column<Addon>[] = [
    {
      key: "name",
      header: "Pack",
      render: (a) => (
        <div className="flex items-center gap-3">
          <span
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
              a.active ? "bg-primary-lighter text-primary-text" : "bg-surface-muted text-muted-foreground",
            )}
          >
            {a.ai ? <Sparkles size={16} /> : <Package size={16} />}
          </span>
          <div className="min-w-0">
            <div className={cn("truncate font-medium", a.active ? "text-foreground" : "text-muted-foreground")}>
              {a.name}
            </div>
            <div className="text-xs text-muted-foreground">
              +{a.units.toLocaleString("en-IN")} {a.ai ? "AI credits" : featureLabel(a.feature_key).toLowerCase()}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: "feature",
      header: "Feature",
      render: (a) => <Badge variant="neutral">{featureLabel(a.feature_key)}</Badge>,
    },
    {
      key: "units",
      header: "Units / credits",
      align: "right",
      render: (a) => <span className="tabular-nums">{a.units.toLocaleString("en-IN")}</span>,
    },
    {
      key: "price",
      header: "Price",
      align: "right",
      render: (a) => (
        <div className="leading-tight">
          <div className="font-semibold tabular-nums text-foreground">{inr(a.price_paise)}</div>
          <div className="text-xs tabular-nums text-muted-foreground">
            {a.ai
              ? `customer pays ${inr(a.ai.retail_price_paise)}`
              : a.units > 0
                ? `${inr(Math.round((a.price_paise / a.units) * 100) / 100)}/unit`
                : "—"}
          </div>
        </div>
      ),
    },
    {
      key: "active",
      header: "Status",
      render: (a) => (
        <div className="flex items-center gap-2.5">
          <Switch
            checked={a.active}
            disabled={togglingId !== null}
            onCheckedChange={(v) => toggleAddon(a, v)}
            aria-label={`${a.active ? "Disable" : "Enable"} ${a.name}`}
          />
          <span className={cn("text-xs font-medium", a.active ? "text-success" : "text-muted-foreground")}>
            {a.active ? "On sale" : "Disabled"}
          </span>
        </div>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      width: "56px",
      render: (a) => (
        <IconButton
          size="sm"
          aria-label="Edit pack"
          icon={<Pencil size={15} />}
          onClick={() => setAddonModal({ mode: "edit", addon: a })}
        />
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Platform Fees & Add-ons"
        description="Wallet fees for paid-plan activations, and the add-on packs companies can buy."
        actions={
          <Button
            variant="outline"
            leftIcon={<RefreshCw size={15} className={loading || feesLoading ? "animate-spin" : undefined} />}
            onClick={refreshAll}
            disabled={loading || feesLoading}
          >
            Refresh
          </Button>
        }
      />

      {/* SUMMARY */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Monthly plan fee"
          value={feesLoading ? "…" : fees ? inr(fees.monthly) : "—"}
          icon={<CalendarDays size={18} />}
          hint="per paid activation"
        />
        <KpiCard
          label="Yearly plan fee"
          value={feesLoading ? "…" : fees ? inr(fees.yearly) : "—"}
          icon={<CalendarRange size={18} />}
          tone="info"
          hint={fees && fees.monthly > 0 ? yearlyHint(fees) : "per paid activation"}
        />
        <KpiCard
          label="Packs on sale"
          value={loading ? "…" : `${activeAddons} / ${addons.length}`}
          icon={<Boxes size={18} />}
          tone="success"
          hint={addons.length - activeAddons > 0 ? `${addons.length - activeAddons} disabled` : "all packs active"}
        />
        <KpiCard
          label="Add-on features"
          value={loading ? "…" : purchasableFeatures.length}
          icon={<Puzzle size={18} />}
          tone="warning"
          hint={`of ${features.length} registered`}
        />
      </div>

      <PlatformFeesCard current={fees} loading={feesLoading} error={feesError} onSaved={setFees} />

      {error && <Alert variant="error" className="mb-4" message={error} />}

      {/* ADD-ON PACKS */}
      <Card padding="none" className="mb-6 overflow-hidden">
        <SectionHeader
          icon={<Boxes size={18} />}
          title="Add-on packs"
          description="Sold once and valid until the company's plan expires. The plan must enable the pack and set a finite limit for that feature. AI credit packs don't expire."
          action={
            <Button
              leftIcon={<Plus size={15} />}
              onClick={() => setAddonModal({ mode: "create" })}
              disabled={loading || (purchasableFeatures.length === 0 && !aiCatalog)}
            >
              New pack
            </Button>
          }
        />
        <div className="flex flex-wrap items-center gap-3 border-t border-border-subtle bg-surface-muted/40 px-5 py-3">
          <Input
            wrapperClassName="min-w-0 flex-[1_1_14rem] max-w-sm"
            size="sm"
            leftIcon={<Search size={14} />}
            placeholder="Search packs or features…"
            value={addonSearch}
            onChange={(e) => setAddonSearch(e.target.value)}
            aria-label="Search add-on packs"
          />
          <SegmentedControl<AddonFilter>
            size="sm"
            aria-label="Filter packs"
            value={addonFilter}
            onChange={setAddonFilter}
            options={[
              { value: "all", label: `All (${addons.length})` },
              { value: "active", label: `On sale (${activeAddons})` },
              { value: "disabled", label: `Disabled (${addons.length - activeAddons})` },
            ]}
          />
        </div>
        <Table
          className="rounded-none border-x-0 border-b-0"
          columns={addonColumns}
          data={visibleAddons}
          rowKey={(a) => a.id}
          loading={loading}
          maxHeight="28rem"
          emptyMessage={addons.length ? "No packs match your filters" : "No add-on packs yet"}
          emptyDescription={addons.length ? undefined : "Create a pack such as “Extra 1000 contacts”."}
        />
      </Card>

      {/* FEATURES */}
      <Card padding="none" className="overflow-hidden">
        <SectionHeader
          icon={<Puzzle size={18} />}
          title="Features"
          description="What packs can be sold for. Tags, messages and custom columns are unmetered and can't be add-ons."
          action={
            <Button variant="outline" leftIcon={<Plus size={15} />} onClick={() => setFeatureModal(true)}>
              Register feature
            </Button>
          }
        />
        <div className="border-t border-border-subtle p-5">
          {loading ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-[5.5rem] animate-pulse rounded-lg bg-surface-muted" />
              ))}
            </div>
          ) : features.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No features found</p>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {features.map((f) => {
                const packs = addons.filter((a) => a.feature_key === f.key);
                return (
                  <div
                    key={f.key}
                    className={cn(
                      "rounded-lg border border-border-subtle bg-surface p-4 transition-colors hover:border-border",
                      !f.active && "opacity-60",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-medium text-foreground">{f.label}</div>
                        <div className="truncate font-mono text-xs text-muted-foreground">{f.key}</div>
                      </div>
                      <Badge variant={f.kind === "usage" ? "info" : "primary"}>{f.kind}</Badge>
                    </div>
                    {f.description && (
                      <p className="mt-2 line-clamp-2 text-xs text-secondary-foreground" title={f.description}>
                        {f.description}
                      </p>
                    )}
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                      {f.addon_allowed ? (
                        <Badge variant="success">Add-ons allowed</Badge>
                      ) : (
                        <Badge variant="neutral">No add-ons</Badge>
                      )}
                      {!f.active && <Badge variant="neutral">Inactive</Badge>}
                      {packs.length > 0 && (
                        <span className="text-muted-foreground">
                          {packs.length} pack{packs.length > 1 ? "s" : ""}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Card>

      {addonModal && (
        <AddonModal
          key={addonModal.mode === "edit" ? `${addonModal.addon.id}:${addonModal.addon.ai?.version ?? ""}` : "new"}
          state={addonModal}
          features={purchasableFeatures}
          featureLabel={featureLabel}
          aiCatalog={aiCatalog}
          onClose={() => setAddonModal(null)}
          onLoadLatest={async () => {
            // A new version changes the modal's key, which replaces the stale form.
            if (addonModal.mode !== "edit" || !addonModal.addon.ai) return;
            const latest = (await fetchAiPacks()).find((p) => p.id === addonModal.addon.ai?.id);
            loadCatalog();
            setAddonModal(latest ? { mode: "edit", addon: aiPackRow(latest) } : null);
          }}
          onUnknownOutcome={loadCatalog}
          onSaved={() => {
            setAddonModal(null);
            loadCatalog();
          }}
          onDisable={(a) => {
            setAddonModal(null);
            toggleAddon(a, false);
          }}
        />
      )}

      {featureModal && (
        <FeatureModal
          existingKeys={features.map((f) => f.key)}
          onClose={() => setFeatureModal(false)}
          onSaved={() => {
            setFeatureModal(false);
            loadCatalog();
          }}
        />
      )}

      {dialog}
    </PageContainer>
  );
}

function yearlyHint(f: Fees): string {
  const twelve = f.monthly * 12;
  if (f.yearly < twelve) return `${Math.round((1 - f.yearly / twelve) * 100)}% less than 12× monthly`;
  if (f.yearly > twelve) return `${Math.round((f.yearly / twelve - 1) * 100)}% more than 12× monthly`;
  return "same as 12× monthly";
}

function SectionHeader({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 p-5">
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-lighter text-primary-text">
          {icon}
        </span>
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-foreground">{title}</h2>
          <p className="mt-0.5 max-w-2xl text-sm text-muted-foreground">{description}</p>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// PLATFORM FEES
// ─────────────────────────────────────────────────────────────────────────────

const FEE_ERROR = "Enter ₹0 – ₹10,00,000 (max 2 decimals)";

function PlatformFeesCard({
  current,
  loading,
  error,
  onSaved,
}: {
  current: Fees | null;
  loading: boolean;
  error: string | null;
  onSaved: (fees: Fees) => void;
}) {
  const [monthly, setMonthly] = useState("");
  const [yearly, setYearly] = useState("");
  const [saving, setSaving] = useState(false);
  const { confirm, dialog } = useConfirm();

  const reset = useCallback(() => {
    if (!current) return;
    setMonthly(paiseToRupees(current.monthly));
    setYearly(paiseToRupees(current.yearly));
  }, [current]);

  useEffect(reset, [reset]);

  const mPaise = rupeesToPaise(monthly);
  const yPaise = rupeesToPaise(yearly);
  const mErr = mPaise === null || mPaise > MAX_PAISE ? FEE_ERROR : undefined;
  const yErr = yPaise === null || yPaise > MAX_PAISE ? FEE_ERROR : undefined;
  const valid = !mErr && !yErr;
  const dirty = current !== null && (mPaise !== current.monthly || yPaise !== current.yearly);

  const save = async () => {
    if (!valid || mPaise === null || yPaise === null) return;
    const ok = await confirm({
      title: "Update platform fees?",
      message: (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            {[
              { label: "Monthly plans", was: current?.monthly, now: mPaise },
              { label: "Yearly plans", was: current?.yearly, now: yPaise },
            ].map((r) => (
              <div key={r.label} className="rounded-lg border border-border-subtle bg-surface-muted p-3">
                <div className="text-xs text-muted-foreground">{r.label}</div>
                <div className="mt-1 text-base font-semibold tabular-nums text-foreground">{inr(r.now)}</div>
                {r.was !== undefined && r.was !== r.now && (
                  <div className="text-xs tabular-nums text-muted-foreground line-through">{inr(r.was)}</div>
                )}
              </div>
            ))}
          </div>
          <p>Applies to future paid-plan activations only. No wallet is charged by this change.</p>
        </div>
      ),
      confirmLabel: "Update fees",
    });
    if (!ok) return;
    setSaving(true);
    try {
      const { data } = await axiosInstance.put(API.fees, { monthly_fee_paise: mPaise, yearly_fee_paise: yPaise });
      const d = unwrap(data);
      onSaved({
        monthly: Number(d?.monthly_fee_paise ?? mPaise),
        yearly: Number(d?.yearly_fee_paise ?? yPaise),
      });
      toast.success("Platform fees updated");
    } catch (e) {
      toast.error(errMsg(e, "Could not update platform fees"));
    } finally {
      setSaving(false);
    }
  };

  const tiles = [
    {
      key: "monthly",
      title: "Monthly plans",
      icon: <CalendarDays size={16} />,
      value: monthly,
      set: setMonthly,
      err: mErr,
      was: current?.monthly,
      now: mPaise,
      note: mPaise !== null && !mErr ? `≈ ${inr(mPaise * 12)} over 12 monthly activations` : null,
    },
    {
      key: "yearly",
      title: "Yearly plans",
      icon: <CalendarRange size={16} />,
      value: yearly,
      set: setYearly,
      err: yErr,
      was: current?.yearly,
      now: yPaise,
      note:
        !mErr && !yErr && mPaise! > 0 ? yearlyHint({ monthly: mPaise!, yearly: yPaise! }) : null,
    },
  ];

  return (
    <Card padding="none" className="mb-6 overflow-hidden">
      <SectionHeader
        icon={<IndianRupee size={18} />}
        title="Platform fees"
        description="Charged from the company's wallet when it assigns or activates a paid plan — separate from the plan's own price. Free plans are always ₹0."
        action={
          <div className="flex items-center gap-2">
            {dirty && (
              <Button variant="ghost" onClick={reset} disabled={saving}>
                Discard
              </Button>
            )}
            <Button leftIcon={<Save size={15} />} onClick={save} isLoading={saving} disabled={!dirty || !valid || loading}>
              Save fees
            </Button>
          </div>
        }
      />
      <div className="border-t border-border-subtle p-5">
        {error ? (
          <Alert variant="error" message={error} />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {tiles.map((t) => {
              const changed = t.was !== undefined && t.now !== null && t.now !== t.was;
              return (
                <div
                  key={t.key}
                  className={cn(
                    "rounded-lg border bg-surface-muted/40 p-4 transition-colors",
                    changed ? "border-primary" : "border-border-subtle",
                  )}
                >
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                      <span className="text-muted-foreground">{t.icon}</span>
                      {t.title}
                    </div>
                    {changed ? (
                      <Badge variant="warning">Unsaved · was {inr(t.was!)}</Badge>
                    ) : (
                      <Badge variant="neutral">per activation</Badge>
                    )}
                  </div>
                  <Input
                    aria-label={`${t.title} fee in rupees`}
                    leftIcon={<IndianRupee size={14} />}
                    inputMode="decimal"
                    size="lg"
                    className="text-lg font-semibold tabular-nums"
                    value={loading ? "" : t.value}
                    placeholder={loading ? "Loading…" : "0"}
                    onChange={(e) => t.set(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && dirty && valid && save()}
                    disabled={loading || saving}
                    error={!loading ? t.err : undefined}
                  />
                  <p className="mt-2 min-h-[1rem] text-xs text-muted-foreground">{!t.err && !loading ? t.note : ""}</p>
                </div>
              );
            })}
          </div>
        )}
      </div>
      {dialog}
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ADD-ON CREATE / EDIT
// ─────────────────────────────────────────────────────────────────────────────

function AddonModal({
  state,
  features,
  featureLabel,
  aiCatalog,
  onClose,
  onSaved,
  onDisable,
  onLoadLatest,
  onUnknownOutcome,
}: {
  state: AddonModalState;
  features: Feature[];
  featureLabel: (key: string) => string;
  aiCatalog: AiCatalog | null;
  onClose: () => void;
  onSaved: () => void;
  onDisable: (addon: Addon) => void;
  onLoadLatest: () => Promise<void>;
  onUnknownOutcome: () => void;
}) {
  const editing = state.mode === "edit" ? state.addon : null;
  const [name, setName] = useState(editing?.name ?? "");
  const [featureKey, setFeatureKey] = useState(
    editing?.feature_key ?? features[0]?.key ?? (aiCatalog ? AI_CREDITS : ""),
  );
  const [units, setUnits] = useState(editing ? String(editing.units) : "");
  const [price, setPrice] = useState(editing ? paiseToRupees(editing.price_paise) : "");
  const [active, setActive] = useState(editing?.active ?? true);
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);

  const isAi = featureKey === AI_CREDITS;
  const aiForm = useAiPackForm({
    pack: editing?.ai ?? null,
    name,
    active,
    creditsPerPaise: aiCatalog?.creditsPerPaise ?? 0,
    onSaved,
    onLoadLatest,
    onUnknownOutcome,
  });
  const busy = saving || aiForm.saving;

  const unitsNum = /^\d+$/.test(units) ? Number(units) : NaN;
  const pricePaise = rupeesToPaise(price);
  const errors = {
    name: !name.trim() ? "Name is required" : undefined,
    feature: !featureKey ? "Choose a feature" : undefined,
    units: !(unitsNum > 0) ? "Whole number greater than 0" : undefined,
    price: pricePaise === null || pricePaise <= 0 ? "Amount greater than ₹0 (max 2 decimals)" : undefined,
  };
  const hasErrors = Object.values(errors).some(Boolean);

  const submit = async () => {
    if (isAi) return aiForm.submit();
    setTouched(true);
    if (hasErrors) return;
    setSaving(true);
    try {
      if (editing) {
        await axiosInstance.patch(API.addon(editing.id), {
          name: name.trim(),
          units: unitsNum,
          price_paise: pricePaise,
          active,
        });
        toast.success("Add-on pack updated");
      } else {
        await axiosInstance.post(API.addons, {
          name: name.trim(),
          feature_key: featureKey,
          units: unitsNum,
          price_paise: pricePaise,
          active,
        });
        toast.success("Add-on pack created");
      }
      onSaved();
    } catch (e) {
      toast.error(errMsg(e, "Could not save add-on pack"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={() => !busy && onClose()}
      closeOnOverlayClick={!isAi}
      title={editing ? "Edit add-on pack" : "New add-on pack"}
      description={
        isAi
          ? editing
            ? "Applies to future purchases. Credits already bought don't change."
            : "Sold once from the company's wallet. AI credits don't expire."
          : editing
            ? "The feature can't be changed after creation."
            : "Sold once, valid until the plan expires."
      }
      footer={
        <>
          {editing?.active && (
            <Button variant="danger" className="mr-auto" onClick={() => onDisable(editing)} disabled={busy}>
              Disable pack
            </Button>
          )}
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {isAi && aiForm.stale ? "Close" : "Cancel"}
          </Button>
          <Button onClick={submit} isLoading={busy} disabled={isAi && aiForm.stale !== null}>
            {editing ? "Save changes" : "Create pack"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {isAi && aiForm.alerts}
        <Input
          label="Pack name"
          required
          placeholder={isAi ? "15,000 AI credits" : "Extra 1000 contacts"}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={isAi ? aiForm.nameError : touched ? errors.name : undefined}
        />
        <Select
          label="Feature"
          required
          value={featureKey}
          onChange={(e) => setFeatureKey(e.target.value)}
          disabled={!!editing}
          error={touched ? errors.feature : undefined}
          options={
            editing
              ? [{ value: editing.feature_key, label: featureLabel(editing.feature_key) }]
              : [
                  ...features.map((f) => ({ value: f.key, label: `${f.label} (${f.kind})` })),
                  ...(aiCatalog ? [{ value: AI_CREDITS, label: "AI Assistants (credits)" }] : []),
                ]
          }
        />
        {isAi && aiCatalog && !aiCatalog.enabled && (
          <Alert
            variant="info"
            message="Managed AI is switched off, so companies can't buy AI credits yet. Turn it on under AI Credits → Model rates."
          />
        )}
        {isAi ? (
          aiForm.fields
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Units"
              required
              inputMode="numeric"
              placeholder="1000"
              value={units}
              onChange={(e) => setUnits(e.target.value)}
              error={touched ? errors.units : undefined}
            />
            <Input
              label="Price"
              required
              inputMode="decimal"
              leftIcon={<span className="text-sm">₹</span>}
              placeholder="50"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              error={touched ? errors.price : undefined}
              helperText={
                unitsNum > 0 && pricePaise ? `${inr(Math.round((pricePaise / unitsNum) * 100) / 100)} per unit` : undefined
              }
            />
          </div>
        )}
        <Switch checked={active} onCheckedChange={setActive} label="Available for purchase" />
      </div>
    </Modal>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// REGISTER FEATURE
// ─────────────────────────────────────────────────────────────────────────────

function FeatureModal({
  existingKeys,
  onClose,
  onSaved,
}: {
  existingKeys: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState("capacity");
  const [description, setDescription] = useState("");
  const [addonAllowed, setAddonAllowed] = useState(true);
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);

  const errors = {
    key: !/^[A-Za-z][A-Za-z0-9]*$/.test(key)
      ? "Letters and digits only, starting with a letter (e.g. ExampleCapacity)"
      : existingKeys.some((k) => k.toLowerCase() === key.toLowerCase())
        ? "This key already exists"
        : undefined,
    label: !label.trim() ? "Label is required" : undefined,
  };
  const hasErrors = Object.values(errors).some(Boolean);

  const submit = async () => {
    setTouched(true);
    if (hasErrors) return;
    setSaving(true);
    try {
      await axiosInstance.post(API.features, {
        key,
        label: label.trim(),
        kind,
        description: description.trim(),
        addon_allowed: addonAllowed,
      });
      toast.success("Feature registered");
      onSaved();
    } catch (e) {
      toast.error(errMsg(e, "Could not register feature"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Register feature"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} isLoading={saving}>
            Register
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Alert
          variant="warning"
          message="Registering only adds a definition. The app won't enforce or consume it until engineering integrates it — prefer existing features for packs you sell."
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Key"
            required
            placeholder="ExampleCapacity"
            value={key}
            onChange={(e) => setKey(e.target.value.trim())}
            error={touched ? errors.key : undefined}
          />
          <Input
            label="Label"
            required
            placeholder="Example capacity"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            error={touched ? errors.label : undefined}
          />
        </div>
        <Select
          label="Kind"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
          options={[
            { value: "capacity", label: "Capacity — a limit on how many exist (e.g. contacts)" },
            { value: "usage", label: "Usage — consumed over time" },
          ]}
        />
        <Textarea
          label="Description"
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <Switch checked={addonAllowed} onCheckedChange={setAddonAllowed} label="Allow add-on packs for this feature" />
      </div>
    </Modal>
  );
}
