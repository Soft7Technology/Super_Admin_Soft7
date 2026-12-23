"use client";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { DetailRow } from "@/components/admin/logs/shared";
import Alert from "@/components/ui/Alert";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import SegmentedControl from "@/components/ui/SegmentedControl";
import Textarea from "@/components/ui/Textarea";
import {
  AiRequest,
  LIMITS,
  aiError,
  formatCredits,
  formatInr,
  formatInt,
  isUnknownOutcome,
  resolveAiRequest,
  wholeNumber,
} from "@/lib/aiBillingApi";
import { formatDateTime } from "@/lib/logsApi";
import { RequestStatusBadge, humanize, isOpenRequest } from "./shared";

const usageValue = (v: unknown) => (typeof v === "number" ? String(v) : "");

/** Details of one request and, while its outcome is unknown, the form to release or settle it. */
export function RequestModal({
  request: r,
  account,
  onClose,
  onResolved,
  onUnknownOutcome,
}: {
  request: AiRequest;
  account: string;
  onClose: () => void;
  onResolved: () => void;
  onUnknownOutcome: () => void;
}) {
  const open = isOpenRequest(r.status);
  const u = r.providerUsage;

  const [action, setAction] = useState<"" | "release" | "settle">("");
  const [reason, setReason] = useState("");
  // Prefilled only from usage the provider actually reported; never guessed.
  const [input, setInput] = useState(usageValue(u?.prompt_tokens));
  const [cached, setCached] = useState(u ? usageValue(u.prompt_tokens_details?.cached_tokens ?? 0) : "");
  const [output, setOutput] = useState(usageValue(u?.completion_tokens));
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // The backend only accepts a resolution two minutes after the request started.
  const readyAt = new Date(r.createdAt).getTime() + LIMITS.resolveAfterMs;
  const [now, setNow] = useState(() => Date.now());
  const waiting = open && now < readyAt;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [waiting]);

  const settling = action === "settle";
  const i = wholeNumber(input);
  const c = wholeNumber(cached);
  const o = wholeNumber(output);
  const tokenError = (n: number) =>
    n >= 0 && n <= LIMITS.settleTokens ? undefined : `0 – ${formatInt(LIMITS.settleTokens)}`;
  const errors = {
    reason: !reason.trim() ? "Say what evidence you checked" : undefined,
    input: settling ? tokenError(i) : undefined,
    cached: settling ? (tokenError(c) ?? (c > i ? "Can't exceed input tokens" : undefined)) : undefined,
    output: settling ? tokenError(o) : undefined,
  };

  const submit = async () => {
    setTouched(true);
    if (!action || saving || waiting || Object.values(errors).some(Boolean)) return;
    setSaving(true);
    setErr(null);
    try {
      await resolveAiRequest(
        r.id,
        settling
          ? { action: "settle", reason: reason.trim(), input_tokens: i, cached_input_tokens: c, output_tokens: o }
          : { action: "release", reason: reason.trim() },
      );
      toast.success(settling ? "Request settled" : "Credits released");
      onResolved();
    } catch (e) {
      if (isUnknownOutcome(e)) {
        setErr("We couldn't confirm the result. Close this and check the request's status before trying again.");
        onUnknownOutcome();
      } else setErr(aiError(e, "Could not resolve this request"));
    } finally {
      setSaving(false);
    }
  };

  const tokenField = (label: string, value: string, set: (v: string) => void, error?: string, hint?: string) => (
    <Input
      label={label}
      required
      inputMode="numeric"
      value={value}
      onChange={(e) => set(e.target.value)}
      disabled={saving}
      error={touched ? error : undefined}
      helperText={hint}
    />
  );

  return (
    <Modal
      isOpen
      onClose={() => !saving && onClose()}
      closeOnOverlayClick={!open}
      size="lg"
      title={open ? "Resolve AI request" : "AI request"}
      footer={
        open ? (
          <>
            <Button variant="ghost" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={submit} isLoading={saving} disabled={!action || waiting}>
              {action === "release" ? "Release credits" : settling ? "Settle and charge" : "Resolve"}
            </Button>
          </>
        ) : undefined
      }
    >
      <dl className="m-0">
        <DetailRow label="Status">
          <RequestStatusBadge status={r.status} />
        </DetailRow>
        <DetailRow label="Account">{account}</DetailRow>
        <DetailRow label="Started">
          {formatDateTime(r.createdAt)}
        </DetailRow>
        <DetailRow label="Model">
          {r.model} <span className="text-muted-foreground">· {humanize(r.source)}</span>
        </DetailRow>
        <DetailRow label={open ? "Credits on hold" : "Credits reserved"}>{formatCredits(r.reservedCredits)}</DetailRow>
        {!open && (
          <>
            <DetailRow label="Credits charged">{formatCredits(r.chargedCredits)}</DetailRow>
            <DetailRow label="Est. cost">{formatInr(r.costInr)}</DetailRow>
            <DetailRow label="Tokens">
              {formatInt(r.inputTokens)} input ({formatInt(r.cachedTokens)} cached) · {formatInt(r.outputTokens)} output
            </DetailRow>
          </>
        )}
        <DetailRow label="Request ID" mono>
          {r.id}
        </DetailRow>
        <DetailRow label="Provider ID" mono>
          {r.providerRequestId}
        </DetailRow>
        <DetailRow label="Provider usage">
          {u && (
            <pre className="m-0 max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-surface-muted p-2 font-mono text-xs">
              {JSON.stringify(u, null, 2)}
            </pre>
          )}
        </DetailRow>
      </dl>

      {open && (
        <div className="mt-5 space-y-4">
          {waiting ? (
            <Alert
              variant="info"
              message={`This request may still be running. You can resolve it in ${Math.ceil((readyAt - now) / 1000)}s.`}
            />
          ) : (
            <Alert
              variant="warning"
              message="Check OpenAI's records first. A timeout doesn't mean the request was free. This can't be undone."
            />
          )}
          {err && <Alert variant="error" message={err} />}
          <SegmentedControl<"" | "release" | "settle">
            aria-label="Resolution"
            value={action}
            onChange={setAction}
            options={[
              { value: "release", label: "Not charged — release" },
              { value: "settle", label: "Charged — settle" },
            ]}
          />
          {action === "release" && (
            <p className="text-sm text-secondary-foreground">
              Returns all {formatCredits(r.reservedCredits)} held credits to the customer. The AI request is not sent
              again.
            </p>
          )}
          {settling && (
            <>
              <p className="text-sm text-secondary-foreground">
                Charges these tokens at the rates saved with the request and returns the rest of the hold. It can&apos;t
                recover a missing AI answer.
              </p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {tokenField("Input tokens", input, setInput, errors.input, "Including cached")}
                {tokenField("Cached input tokens", cached, setCached, errors.cached)}
                {tokenField("Output tokens", output, setOutput, errors.output)}
              </div>
            </>
          )}
          {action && (
            <Textarea
              label="Reason"
              required
              rows={2}
              maxLength={LIMITS.reason}
              placeholder={
                settling
                  ? "Usage confirmed against the provider request record"
                  : "Provider confirmed no generation charge"
              }
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={saving}
              error={touched ? errors.reason : undefined}
            />
          )}
        </div>
      )}
    </Modal>
  );
}
