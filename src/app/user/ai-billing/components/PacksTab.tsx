"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import { Pencil, Plus, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import IconButton from "@/components/ui/IconButton";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import Switch from "@/components/ui/Switch";
import Table from "@/components/ui/Table";
import type { Column } from "@/components/ui/Table";
import {
  AiPack,
  AiPackInput,
  LIMITS,
  aiError,
  createAiPack,
  fetchAiPacks,
  fetchAiSettings,
  formatInt,
  formatPaise,
  isUnknownOutcome,
  isVersionConflict,
  rupeesToPaise,
  updateAiPack,
  wholeNumber,
} from "@/lib/aiBillingApi";
import { LoadError, Stat, useLoader } from "./shared";

const loadCatalog = async () => {
  const [packs, settings] = await Promise.all([
    fetchAiPacks(),
    fetchAiSettings(),
  ]);
  return {
    packs,
    creditsPerPaise: settings.credits_per_paise,
    enabled: settings.enabled,
  };
};

const CONFLICT = "This pack was changed by someone else.";
const PRICE_ERROR = "Enter ₹0.01 – ₹10,00,000 (max 2 decimals)";

const formatSpread = (paise: number) =>
  paise < 0 ? `−${formatPaise(-paise)}` : formatPaise(paise);
const priceOk = (p: number | null): p is number =>
  p !== null && p >= 1 && p <= LIMITS.packPricePaise;

export function PacksTab() {
  const { confirm, dialog } = useConfirm();
  const { data, loading, error, reload } = useLoader(
    loadCatalog,
    "Failed to load credit packs."
  );
  const [modal, setModal] = useState<{ pack: AiPack | null } | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const cpp = data?.creditsPerPaise ?? 0;

  const toggle = async (pack: AiPack, active: boolean) => {
    if (togglingId) return;
    if (
      !active &&
      !(await confirm({
        title: `Stop selling "${pack.name}"?`,
        message:
          "Companies can no longer buy this pack. Credits already bought stay available.",
        confirmLabel: "Stop selling",
        tone: "danger",
      }))
    )
      return;
    setTogglingId(pack.id);
    try {
      const { id, version, ...input } = pack;
      await updateAiPack(id, version, { ...input, active });
      toast.success(
        `"${pack.name}" is ${active ? "on sale" : "no longer on sale"}`
      );
    } catch (e) {
      toast.error(
        isVersionConflict(e)
          ? `${CONFLICT} Showing the latest — please try again.`
          : aiError(e, "Could not update the pack")
      );
    } finally {
      // Reload either way: the next edit needs the new version.
      await reload();
      setTogglingId(null);
    }
  };

  const columns: Column<AiPack>[] = [
    {
      key: "name",
      header: "Pack",
      render: (p) => (
        <div>
          <div
            className={cn(
              "font-medium",
              p.active ? "text-foreground" : "text-muted-foreground"
            )}
          >
            {p.name}
          </div>
          <div className="text-xs text-muted-foreground">
            {formatInt(p.credits)} credits
          </div>
        </div>
      ),
    },
    {
      key: "wholesale",
      header: "Company pays you",
      align: "right",
      render: (p) => (
        <span className="font-semibold tabular-nums">
          {formatPaise(p.wholesale_price_paise)}
        </span>
      ),
    },
    {
      key: "retail",
      header: "Customer price",
      align: "right",
      render: (p) => (
        <span className="tabular-nums">
          {formatPaise(p.retail_price_paise)}
        </span>
      ),
    },
    {
      key: "allowance",
      header: "AI usage allowance",
      align: "right",
      render: (p) => {
        const allowance = cpp > 0 ? p.credits / cpp : 0;
        return (
          <div className="leading-tight">
            <div className="tabular-nums">
              {cpp > 0 ? formatPaise(allowance) : "—"}
            </div>
            {allowance > p.wholesale_price_paise && (
              <Badge variant="error">Sold below cost</Badge>
            )}
          </div>
        );
      },
    },
    {
      key: "active",
      header: "Status",
      render: (p) => (
        <div className="flex items-center gap-2.5">
          <Switch
            checked={p.active}
            disabled={togglingId !== null || loading}
            onCheckedChange={(v) => toggle(p, v)}
            aria-label={`${p.active ? "Stop selling" : "Start selling"} ${
              p.name
            }`}
          />
          <span
            className={cn(
              "text-xs font-medium",
              p.active ? "text-success" : "text-muted-foreground"
            )}
          >
            {p.active ? "On sale" : "Disabled"}
          </span>
        </div>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      width: "56px",
      render: (p) => (
        <IconButton
          size="sm"
          aria-label={`Edit ${p.name}`}
          icon={<Pencil size={15} />}
          onClick={() => setModal({ pack: p })}
        />
      ),
    },
  ];

  if (error && !loading)
    return (
      <LoadError
        title="Couldn't load credit packs"
        message={error}
        onRetry={reload}
      />
    );

  return (
    <div className="space-y-4">
      {data && !data.enabled && (
        <Alert
          variant="info"
          message="Managed AI is switched off, so companies can't buy packs yet. Turn it on under Model rates when your prices are ready."
        />
      )}
      <Card>
        <CardHeader
          divided
          title="Credit packs"
          description="One-time purchases with no expiry, paid from the company's wallet. The usage allowance is what the credits are worth at your configured model rates."
          action={
            <div className="flex items-center gap-2">
              <IconButton
                aria-label="Refresh packs"
                icon={
                  <RefreshCw
                    size={15}
                    className={cn(loading && "animate-spin")}
                  />
                }
                onClick={reload}
              />
              <Button
                leftIcon={<Plus size={15} />}
                onClick={() => setModal({ pack: null })}
                disabled={!data}
              >
                New pack
              </Button>
            </div>
          }
        />
        <Table
          columns={columns}
          data={data?.packs ?? []}
          rowKey={(p) => p.id}
          loading={loading && !data}
          emptyMessage="No credit packs yet"
          emptyDescription="Create a pack to let companies buy AI credits for their users."
        />
      </Card>

      {modal && (
        <PackModal
          key={modal.pack ? `${modal.pack.id}:${modal.pack.version}` : "new"}
          pack={modal.pack}
          creditsPerPaise={cpp}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null);
            reload();
          }}
          onLoadLatest={async () => {
            // The new version changes the modal's key, which replaces the stale form.
            const latest = await fetchAiPacks();
            const pack = latest.find((p) => p.id === modal.pack?.id);
            reload();
            setModal(pack ? { pack } : null);
          }}
          onUnknownOutcome={reload}
        />
      )}
      {dialog}
    </div>
  );
}

/**
 * The credit-pack form (credits, prices, save, conflict handling) without its modal, so the
 * Fees & Add-ons page can offer AI credits in its own add-on pack dialog. Name and on-sale
 * state belong to the caller.
 */
export function useAiPackForm({
  pack,
  name,
  active,
  creditsPerPaise,
  onSaved,
  onLoadLatest,
  onUnknownOutcome,
}: {
  pack: AiPack | null;
  name: string;
  active: boolean;
  creditsPerPaise: number;
  onSaved: () => void;
  onLoadLatest: () => Promise<void>;
  onUnknownOutcome: () => void;
}) {
  const [credits, setCredits] = useState(pack ? String(pack.credits) : "");
  const [wholesale, setWholesale] = useState(
    pack ? String(pack.wholesale_price_paise / 100) : ""
  );
  const [retail, setRetail] = useState(
    pack ? String(pack.retail_price_paise / 100) : ""
  );
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);
  // "conflict": someone else saved first. "unknown": our own save may or may not have landed.
  const [stale, setStale] = useState<"conflict" | "unknown" | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const creditsNum = wholeNumber(credits);
  const wPaise = rupeesToPaise(wholesale);
  const rPaise = rupeesToPaise(retail);

  const errors = {
    name: !name.trim()
      ? "Name is required"
      : name.trim().length > 100
      ? "Maximum 100 characters"
      : undefined,
    credits: !(creditsNum >= 1 && creditsNum <= LIMITS.packCredits)
      ? `Whole number from 1 to ${formatInt(LIMITS.packCredits)}`
      : undefined,
    wholesale: !priceOk(wPaise) ? PRICE_ERROR : undefined,
    retail: !priceOk(rPaise)
      ? PRICE_ERROR
      : priceOk(wPaise) && rPaise < wPaise
      ? "Must be at least what the company pays you"
      : undefined,
  };
  const hasErrors = Object.values(errors).some(Boolean);
  const allowance =
    creditsPerPaise > 0 && creditsNum > 0 ? creditsNum / creditsPerPaise : null;

  const submit = async () => {
    setTouched(true);
    if (saving || stale || hasErrors || wPaise === null || rPaise === null)
      return;
    const input: AiPackInput = {
      name: name.trim(),
      credits: creditsNum,
      wholesale_price_paise: wPaise,
      retail_price_paise: rPaise,
      active,
    };
    setSaving(true);
    setErr(null);
    try {
      if (pack) await updateAiPack(pack.id, pack.version, input);
      else await createAiPack(input);
      toast.success(pack ? "Credit pack updated" : "Credit pack created");
      onSaved();
    } catch (e) {
      if (isVersionConflict(e)) setStale("conflict");
      else if (isUnknownOutcome(e)) {
        // Creating a pack has no idempotency key, so resubmitting could make a duplicate.
        setStale("unknown");
        onUnknownOutcome();
      } else setErr(aiError(e, "Could not save the pack"));
    } finally {
      setSaving(false);
    }
  };

  const alerts = (
    <>
      {stale === "conflict" && (
        <Alert
          variant="warning"
          title={CONFLICT}
          message={
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>Load the latest version and redo your edit.</span>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  onLoadLatest().catch((e) =>
                    setErr(aiError(e, "Could not load the latest version"))
                  )
                }
              >
                Load latest
              </Button>
            </div>
          }
        />
      )}
      {stale === "unknown" && (
        <Alert
          variant="warning"
          title="We couldn't confirm the save"
          message="It may already have gone through. Close this and check the pack list before trying again."
        />
      )}
      {err && <Alert variant="error" message={err} />}
    </>
  );

  const fields = (
    <>
      <Input
        label="Credits"
        required
        inputMode="numeric"
        placeholder="15000"
        value={credits}
        onChange={(e) => setCredits(e.target.value)}
        error={touched ? errors.credits : undefined}
        helperText={
          allowance !== null
            ? `Worth ${formatPaise(
                allowance
              )} of AI usage at current rates. Credits are not tokens.`
            : "Credits are not tokens — how many each request uses depends on the model rates."
        }
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label="Company pays you"
          required
          inputMode="decimal"
          leftIcon={<span className="text-sm">₹</span>}
          placeholder="449"
          value={wholesale}
          onChange={(e) => setWholesale(e.target.value)}
          error={touched ? errors.wholesale : undefined}
          helperText="Taken from the company's wallet"
        />
        <Input
          label="Customer price"
          required
          inputMode="decimal"
          leftIcon={<span className="text-sm">₹</span>}
          placeholder="669"
          value={retail}
          onChange={(e) => setRetail(e.target.value)}
          error={touched ? errors.retail : undefined}
          helperText="The company collects this itself"
        />
      </div>
      {allowance !== null &&
        priceOk(wPaise) &&
        priceOk(rPaise) &&
        rPaise >= wPaise && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Stat label="AI usage allowance" value={formatPaise(allowance)} />
            <Stat
              label="Your gross spread"
              value={formatSpread(wPaise - allowance)}
              hint="before taxes and fees"
            />
            <Stat
              label="Company's gross spread"
              value={formatPaise(rPaise - wPaise)}
              hint="before taxes and fees"
            />
          </div>
        )}
      {allowance !== null && priceOk(wPaise) && allowance > wPaise && (
        <Alert
          variant="warning"
          message="These credits are worth more AI usage than the company pays you, so you could lose money on every sale."
        />
      )}
    </>
  );

  return {
    submit,
    saving,
    stale,
    nameError: touched ? errors.name : undefined,
    alerts,
    fields,
  };
}

function PackModal({
  pack,
  creditsPerPaise,
  onClose,
  onSaved,
  onLoadLatest,
  onUnknownOutcome,
}: {
  pack: AiPack | null;
  creditsPerPaise: number;
  onClose: () => void;
  onSaved: () => void;
  onLoadLatest: () => Promise<void>;
  onUnknownOutcome: () => void;
}) {
  const [name, setName] = useState(pack?.name ?? "");
  const [active, setActive] = useState(pack?.active ?? false);
  const form = useAiPackForm({
    pack,
    name,
    active,
    creditsPerPaise,
    onSaved,
    onLoadLatest,
    onUnknownOutcome,
  });

  return (
    <Modal
      isOpen
      onClose={() => !form.saving && onClose()}
      closeOnOverlayClick={false}
      title={pack ? "Edit credit pack" : "New credit pack"}
      description={
        pack
          ? "Applies to future purchases. Credits already bought don't change."
          : undefined
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={form.saving}>
            {form.stale ? "Close" : "Cancel"}
          </Button>
          <Button
            onClick={form.submit}
            isLoading={form.saving}
            disabled={form.stale !== null}
          >
            {pack ? "Save changes" : "Create pack"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {form.alerts}
        <Input
          label="Pack name"
          required
          placeholder="Standard"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={form.nameError}
        />
        {form.fields}
        <Switch checked={active} onCheckedChange={setActive} label="On sale" />
      </div>
    </Modal>
  );
}
