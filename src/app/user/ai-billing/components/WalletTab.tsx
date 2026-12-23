"use client";

import { useCallback, useState } from "react";
import toast from "react-hot-toast";
import { Ban, CircleCheck, Coins, Hourglass, RefreshCw, Sigma, UserSearch } from "lucide-react";
import { cn } from "@/lib/utils";
import KpiCard from "@/components/admin/KpiCard";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import EmptyState from "@/components/ui/EmptyState";
import IconButton from "@/components/ui/IconButton";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import SegmentedControl from "@/components/ui/SegmentedControl";
import Textarea from "@/components/ui/Textarea";
import {
  AiWallet,
  LIMITS,
  adjustAiWallet,
  aiError,
  fetchAiWallet,
  formatCredits,
  formatInt,
  isUnknownOutcome,
  setAiWalletBlocked,
  wholeNumber,
} from "@/lib/aiBillingApi";
import { AccountFilter, LoadError, ScopeProps, Stat, useLoader } from "./shared";

interface Account {
  companyId: string;
  companyName: string;
  userId: string;
  userName: string;
}

interface Navigation {
  onShowUsage: () => void;
  onShowLedger: () => void;
}

export function WalletTab({ onShowUsage, onShowLedger, ...scopeProps }: ScopeProps & Navigation) {
  const { scope, companies } = scopeProps;

  return (
    <div className="space-y-4">
      <Card padding="sm">
        <div className="flex flex-wrap items-center gap-2.5">
          <AccountFilter {...scopeProps} />
        </div>
      </Card>
      {scope.companyId && scope.user ? (
        <WalletPanel
          key={`${scope.companyId}:${scope.user.id}`}
          companyId={scope.companyId}
          companyName={companies.find((c) => c.id === scope.companyId)?.name ?? ""}
          userId={scope.user.id}
          userName={scope.user.name}
          onShowUsage={onShowUsage}
          onShowLedger={onShowLedger}
        />
      ) : (
        <Card padding="none">
          <EmptyState
            icon={<UserSearch size={20} />}
            title="Choose a user"
            description="Team members share the account owner's AI wallet, so pick the account owner."
          />
        </Card>
      )}
    </div>
  );
}

function WalletPanel({ companyId, companyName, userId, userName, onShowUsage, onShowLedger }: Account & Navigation) {
  const { prompt, dialog } = useConfirm();
  const load = useCallback(() => fetchAiWallet(companyId, userId), [companyId, userId]);
  const { data: wallet, loading, error, reload } = useLoader(load, "Failed to load this AI wallet.");
  const [adjusting, setAdjusting] = useState(false);
  const [blocking, setBlocking] = useState(false);

  const toggleBlocked = async () => {
    if (!wallet || blocking) return;
    const blocked = !wallet.blocked;
    const reason = await prompt({
      title: blocked ? `Block AI spending for ${userName}?` : `Unblock AI spending for ${userName}?`,
      message: blocked
        ? "New AI requests will be refused. Credits are kept, and requests in progress still finish and settle."
        : "The user can spend their AI credits again.",
      input: { label: "Reason", placeholder: blocked ? "Support investigation" : "Issue resolved", required: true },
      confirmLabel: blocked ? "Block spending" : "Unblock",
      tone: blocked ? "danger" : "primary",
    });
    if (!reason) return;
    if (reason.length > LIMITS.reason) {
      toast.error(`Keep the reason under ${LIMITS.reason} characters`);
      return;
    }
    setBlocking(true);
    try {
      await setAiWalletBlocked({ companyId, userId, blocked, reason });
      toast.success(blocked ? "AI spending blocked" : "AI spending unblocked");
    } catch (e) {
      toast.error(aiError(e, "Could not update this wallet"));
    } finally {
      await reload();
      setBlocking(false);
    }
  };

  if (error && !loading) return <LoadError title="Couldn't load this wallet" message={error} onRetry={reload} />;

  const show = (n: number | undefined) => (n === undefined ? "…" : formatCredits(n));

  return (
    <div className="space-y-4">
      {wallet?.blocked && (
        <Alert variant="warning" message="AI spending is blocked for this user. Their credits are kept." />
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiCard
          label="Available credits"
          value={show(wallet?.available)}
          icon={<Coins size={18} />}
          tone="success"
          hint="ready to spend"
        />
        <KpiCard
          label="On hold"
          value={show(wallet?.reserved)}
          icon={<Hourglass size={18} />}
          tone="warning"
          hint="for requests in progress or review"
        />
        <KpiCard
          label="Total credits"
          value={show(wallet?.total)}
          icon={<Sigma size={18} />}
          hint="available + on hold · no expiry"
        />
      </div>
      <Card>
        <CardHeader
          title={
            <span className="inline-flex flex-wrap items-center gap-2">
              {userName}
              {wallet && (
                <Badge variant={wallet.blocked ? "error" : "success"}>{wallet.blocked ? "Blocked" : "Active"}</Badge>
              )}
            </span>
          }
          description={companyName}
          action={
            <IconButton
              aria-label="Refresh wallet"
              icon={<RefreshCw size={15} className={cn(loading && "animate-spin")} />}
              onClick={reload}
            />
          }
        />
        <div className="flex flex-wrap gap-2">
          <Button leftIcon={<Coins size={15} />} onClick={() => setAdjusting(true)} disabled={!wallet}>
            Adjust credits
          </Button>
          <Button
            variant="outline"
            leftIcon={wallet?.blocked ? <CircleCheck size={15} /> : <Ban size={15} />}
            onClick={toggleBlocked}
            isLoading={blocking}
            disabled={!wallet}
          >
            {wallet?.blocked ? "Unblock spending" : "Block spending"}
          </Button>
          <Button variant="ghost" onClick={onShowUsage}>
            View requests
          </Button>
          <Button variant="ghost" onClick={onShowLedger}>
            View ledger
          </Button>
        </div>
      </Card>

      {adjusting && wallet && (
        <AdjustModal
          available={wallet.available}
          companyId={companyId}
          userId={userId}
          userName={userName}
          onClose={() => {
            setAdjusting(false);
            reload();
          }}
          onShowLedger={onShowLedger}
        />
      )}
      {dialog}
    </div>
  );
}

// ─── ADJUSTMENT ───────────────────────────────────────────────────────────────

/**
 * An adjustment whose result isn't known yet. Kept in sessionStorage so that closing the dialog or
 * reloading mid-request can't lose the idempotency key and apply the credits twice.
 */
interface PendingAdjustment {
  key: string;
  credits: number;
  reason: string;
}

function readPending(storageKey: string): PendingAdjustment | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
    return p && typeof p.key === "string" && typeof p.credits === "number" && typeof p.reason === "string" ? p : null;
  } catch {
    return null;
  }
}

function writePending(storageKey: string, p: PendingAdjustment | null) {
  try {
    if (p) sessionStorage.setItem(storageKey, JSON.stringify(p));
    else sessionStorage.removeItem(storageKey);
  } catch {
    /* storage unavailable: component state still holds the key while the dialog is open */
  }
}

function AdjustModal({
  available,
  companyId,
  userId,
  userName,
  onClose,
  onShowLedger,
}: {
  available: AiWallet["available"];
  companyId: string;
  userId: string;
  userName: string;
  onClose: () => void;
  onShowLedger: () => void;
}) {
  const storageKey = `sa:ai-adjust:${companyId}:${userId}`;
  // Set once an attempt has an unknown result. The form is then locked to that exact payload.
  const [unresolved, setUnresolved] = useState<PendingAdjustment | null>(() => readPending(storageKey));
  const [direction, setDirection] = useState<"grant" | "remove">(
    unresolved && unresolved.credits < 0 ? "remove" : "grant",
  );
  const [amount, setAmount] = useState(unresolved ? String(Math.abs(unresolved.credits)) : "");
  const [reason, setReason] = useState(unresolved?.reason ?? "");
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const n = wholeNumber(amount);
  const removing = direction === "remove";
  const errors = {
    amount: !(n >= 1 && n <= LIMITS.adjustCredits)
      ? `Whole number from 1 to ${formatInt(LIMITS.adjustCredits)}`
      : removing && n > available
        ? `Only ${formatCredits(available)} credits are available to remove`
        : undefined,
    reason: !reason.trim() ? "Reason is required" : undefined,
  };

  const submit = async () => {
    if (saving) return;
    setTouched(true);
    if (!unresolved && (errors.amount || errors.reason)) return;
    const attempt: PendingAdjustment = unresolved ?? {
      key: crypto.randomUUID(),
      credits: removing ? -n : n,
      reason: reason.trim(),
    };
    setSaving(true);
    setErr(null);
    writePending(storageKey, attempt);
    try {
      await adjustAiWallet({ companyId, userId, credits: attempt.credits, reason: attempt.reason }, attempt.key);
      writePending(storageKey, null);
      toast.success(
        attempt.credits > 0
          ? `${formatInt(attempt.credits)} credits granted`
          : `${formatInt(-attempt.credits)} credits removed`,
      );
      onClose();
    } catch (e) {
      if (!unresolved && !isUnknownOutcome(e)) {
        // Rejected on the first try: nothing was recorded, so the form can be corrected.
        writePending(storageKey, null);
        setErr(aiError(e, "Could not adjust credits"));
      } else {
        // A rejected retry says nothing about the first attempt, so stay locked to the same key.
        setUnresolved(attempt);
        setErr(unresolved ? aiError(e, "Still no confirmation from the server") : null);
      }
    } finally {
      setSaving(false);
    }
  };

  const startOver = () => {
    writePending(storageKey, null);
    setUnresolved(null);
    setAmount("");
    setReason("");
    setTouched(false);
    setErr(null);
  };

  const locked = saving || !!unresolved;

  return (
    <Modal
      isOpen
      onClose={() => !saving && onClose()}
      closeOnOverlayClick={false}
      title="Adjust AI credits"
      description={`${userName} · ${formatCredits(available)} available`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            {unresolved ? "Close" : "Cancel"}
          </Button>
          <Button variant={removing ? "danger" : "primary"} onClick={submit} isLoading={saving}>
            {unresolved ? "Retry safely" : removing ? "Remove credits" : "Grant credits"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {unresolved && !saving && (
          <Alert
            variant="warning"
            title="We couldn't confirm this adjustment"
            message={
              <div className="space-y-2">
                <p>It may already have been applied. Retrying is safe — it can&apos;t be applied twice.</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={onShowLedger}>
                    Check ledger
                  </Button>
                  <Button size="sm" variant="ghost" onClick={startOver}>
                    I&apos;ve checked, start a new one
                  </Button>
                </div>
              </div>
            }
          />
        )}
        {err && <Alert variant="error" message={err} />}
        <div className={cn(locked && "opacity-60")} inert={locked}>
          <SegmentedControl<"grant" | "remove">
            aria-label="Adjustment type"
            value={direction}
            onChange={setDirection}
            options={[
              { value: "grant", label: "Grant" },
              { value: "remove", label: "Remove" },
            ]}
          />
        </div>
        <Input
          label="Credits"
          required
          inputMode="numeric"
          placeholder="500"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          disabled={locked}
          error={touched && !locked ? errors.amount : undefined}
        />
        <Textarea
          label="Reason"
          required
          rows={2}
          maxLength={LIMITS.reason}
          placeholder="Introductory AI trial approved by support"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          disabled={locked}
          error={touched && !locked ? errors.reason : undefined}
          helperText="Recorded in the ledger with your account"
        />
        {!locked && !errors.amount && (
          <Stat label="Available after this" value={`${formatCredits(available + (removing ? -n : n))} credits`} />
        )}
        <p className="text-xs text-muted-foreground">
          This doesn&apos;t charge or refund anyone in ₹. Don&apos;t use it to confirm a customer payment.
        </p>
      </div>
    </Modal>
  );
}
