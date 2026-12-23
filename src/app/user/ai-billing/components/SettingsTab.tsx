"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { Plus, Save, Trash2 } from "lucide-react";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import EmptyState from "@/components/ui/EmptyState";
import IconButton from "@/components/ui/IconButton";
import Input from "@/components/ui/Input";
import Switch from "@/components/ui/Switch";
import {
  AiModelRate,
  AiSettings,
  LIMITS,
  aiError,
  fetchAiProvider,
  fetchAiSettings,
  formatCredits,
  formatInt,
  formatPaise,
  isUnknownOutcome,
  isVersionConflict,
  rupeesToPaise,
  saveAiSettings,
  wholeNumber,
} from "@/lib/aiBillingApi";
import { LoadError, useLoader } from "./shared";

interface ModelDraft {
  key: number;
  model: string;
  input: string;
  cached: string;
  output: string;
  maxInput: string;
  maxOutput: string;
}

type ModelField = Exclude<keyof ModelDraft, "key">;
type ModelErrors = Partial<Record<ModelField, string>>;

let nextKey = 1;

const toDraft = (m: AiModelRate): ModelDraft => ({
  key: nextKey++,
  model: m.model,
  input: String(m.input_paise_per_million_tokens / 100),
  cached: String(m.cached_input_paise_per_million_tokens / 100),
  output: String(m.output_paise_per_million_tokens / 100),
  maxInput: String(m.max_input_tokens),
  maxOutput: String(m.max_output_tokens),
});

/** Invalid fields become NaN; validateModel reports them before anything is sent. */
const fromDraft = (d: ModelDraft): AiModelRate => ({
  model: d.model.trim(),
  input_paise_per_million_tokens: rupeesToPaise(d.input) ?? NaN,
  cached_input_paise_per_million_tokens: rupeesToPaise(d.cached) ?? NaN,
  output_paise_per_million_tokens: rupeesToPaise(d.output) ?? NaN,
  max_input_tokens: wholeNumber(d.maxInput),
  max_output_tokens: wholeNumber(d.maxOutput),
});

const inRange = (n: number, [min, max]: readonly [number, number]) => n >= min && n <= max;
const rangeText = ([min, max]: readonly [number, number]) => `${formatInt(min)} – ${formatInt(max)}`;

function validateModel(d: ModelDraft, all: ModelDraft[]): ModelErrors {
  const m = fromDraft(d);
  const e: ModelErrors = {};
  const price = "₹0.01 – ₹1,00,000";
  if (!/^[a-zA-Z0-9._:-]{1,100}$/.test(m.model)) e.model = "Enter the exact OpenAI model ID";
  else if (all.some((o) => o.key !== d.key && o.model.trim() === m.model)) e.model = "This model is listed twice";
  if (!inRange(m.input_paise_per_million_tokens, [1, LIMITS.ratePaise])) e.input = price;
  if (!inRange(m.output_paise_per_million_tokens, [1, LIMITS.ratePaise])) e.output = price;
  if (!inRange(m.cached_input_paise_per_million_tokens, [0, LIMITS.ratePaise])) e.cached = "₹0 or more";
  else if (!e.input && m.cached_input_paise_per_million_tokens > m.input_paise_per_million_tokens)
    e.cached = "Can't exceed the input rate";
  if (!inRange(m.max_input_tokens, LIMITS.maxInputTokens)) e.maxInput = rangeText(LIMITS.maxInputTokens);
  if (!inRange(m.max_output_tokens, LIMITS.maxOutputTokens)) e.maxOutput = rangeText(LIMITS.maxOutputTokens);
  return e;
}

/** Most a single request can hold before it runs: full input at the uncached rate + full output. */
const maxHold = (m: AiModelRate, creditsPerPaise: number) =>
  ((m.max_input_tokens * m.input_paise_per_million_tokens + m.max_output_tokens * m.output_paise_per_million_tokens) *
    creditsPerPaise) /
  1_000_000;

const FUTURE_SPENDING =
  "New rates apply to all future AI spending, including credits customers already hold. Requests already in progress keep their old rates.";

export function SettingsTab({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const { confirm, dialog } = useConfirm();
  const { data: saved, setData: setSaved, loading, error, reload } = useLoader(
    fetchAiSettings,
    "Failed to load AI settings.",
  );
  const [keyConfigured, setKeyConfigured] = useState<boolean | null>(null);

  const [enabled, setEnabled] = useState(false);
  const [conversion, setConversion] = useState("");
  const [models, setModels] = useState<ModelDraft[]>([]);
  const [trialEnabled, setTrialEnabled] = useState(true);
  const [trialCredits, setTrialCredits] = useState("");
  const [saving, setSaving] = useState(false);
  const [stale, setStale] = useState<"conflict" | "unknown" | null>(null);
  const [touched, setTouched] = useState(false);
  // False until the form has been filled from `saved`, so the first render isn't seen as an edit.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    fetchAiProvider()
      .then((p) => setKeyConfigured(p.generationKey))
      .catch(() => setKeyConfigured(null));
  }, []);

  const reset = useCallback(() => {
    if (!saved) return;
    setEnabled(saved.enabled);
    setConversion(String(saved.credits_per_paise));
    setModels(saved.models.map(toDraft));
    setTrialEnabled(saved.free_trial_enabled ?? true);
    setTrialCredits(String(saved.free_trial_credits ?? 500));
    setTouched(false);
    setStale(null);
    setReady(true);
  }, [saved]);
  useEffect(reset, [reset]);

  const cpp = wholeNumber(conversion);
  const cppOk = inRange(cpp, [1, LIMITS.creditsPerPaise]);
  // Older servers don't return the free-trial fields; leaving them out of the save keeps their values.
  const trialSupported = saved?.free_trial_enabled !== undefined;
  const trialNum = wholeNumber(trialCredits);
  const trialOk = !trialSupported || inRange(trialNum, LIMITS.freeTrialCredits);
  const modelErrors = models.map((m) => validateModel(m, models));
  const invalid = !cppOk || !trialOk || modelErrors.some((e) => Object.keys(e).length > 0);
  const draft: AiSettings | null = saved && {
    version: saved.version,
    enabled,
    credits_per_paise: cpp,
    models: models.map(fromDraft),
    ...(trialSupported ? { free_trial_enabled: trialEnabled, free_trial_credits: trialNum } : {}),
  };
  const dirty = ready && !!draft && JSON.stringify(draft) !== JSON.stringify(saved);

  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);

  const enableProblem =
    enabled && models.length === 0
      ? "Add at least one model before switching managed AI on."
      : enabled && keyConfigured === false
        ? "The server has no OpenAI key (OPENAI_API_KEY), so settings can't be saved with managed AI on."
        : null;

  const patch = (key: number, change: Partial<ModelDraft>) =>
    setModels((prev) => prev.map((m) => (m.key === key ? { ...m, ...change } : m)));

  const savingRef = useRef(false);
  const save = async () => {
    setTouched(true);
    if (!draft || !saved || invalid || enableProblem || savingRef.current) return;
    const removed = saved.models.filter((m) => !draft.models.some((d) => d.model === m.model)).map((m) => m.model);
    const ok = await confirm({
      title: "Save AI settings?",
      message: (
        <div className="space-y-3">
          {enabled !== saved.enabled && (
            <Alert
              variant={enabled ? "info" : "warning"}
              message={
                enabled
                  ? "Managed AI will be switched on. Companies can buy packs and customers can spend credits."
                  : "Managed AI will be switched off. New AI replies and pack purchases stop; requests in progress still settle."
              }
            />
          )}
          {cpp !== saved.credits_per_paise && (
            <p>
              ₹1 of AI usage will cost <strong>{formatInt(cpp * 100)}</strong> credits instead of{" "}
              {formatInt(saved.credits_per_paise * 100)}.
            </p>
          )}
          {trialSupported && saved.free_trial_enabled !== trialEnabled && (
            <p>
              {trialEnabled
                ? "Free-plan owners will be able to activate free AI credits once."
                : "New free AI trials stop. Credits already given stay spendable."}
            </p>
          )}
          {trialSupported && trialEnabled && saved.free_trial_credits !== trialNum && (
            <p>
              Owners who activate the free trial from now on get <strong>{formatInt(trialNum)}</strong> credits instead
              of {formatInt(saved.free_trial_credits ?? 0)}. Past grants don&apos;t change.
            </p>
          )}
          {removed.length > 0 && (
            <p>
              Assistants using <strong>{removed.join(", ")}</strong> will stop working with managed AI.
            </p>
          )}
          <p>{FUTURE_SPENDING}</p>
        </div>
      ),
      confirmLabel: "Save settings",
      tone: saved.enabled && !enabled ? "danger" : "primary",
    });
    if (!ok) return;
    savingRef.current = true;
    setSaving(true);
    try {
      setSaved(await saveAiSettings(draft));
      toast.success("AI settings saved");
    } catch (e) {
      if (isVersionConflict(e)) setStale("conflict");
      else if (isUnknownOutcome(e)) setStale("unknown");
      else toast.error(aiError(e, "Could not save AI settings"));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  if (error && !loading) return <LoadError title="Couldn't load AI settings" message={error} onRetry={reload} />;
  if (!saved) return <div className="h-64 animate-pulse rounded-xl bg-surface-muted" />;

  const locked = saving || loading || stale !== null;

  return (
    <div className="space-y-6">
      {stale && (
        <Alert
          variant="warning"
          title={stale === "conflict" ? "Someone else changed these settings" : "We couldn't confirm the save"}
          message={
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>Load the latest settings before saving again. Your unsaved edits here will be replaced.</span>
              <Button size="sm" variant="outline" onClick={reload} isLoading={loading}>
                Load latest
              </Button>
            </div>
          }
        />
      )}

      <Card>
        <CardHeader
          divided
          title="Managed AI"
          description="Lets customers use AI on your OpenAI account and pay with credits."
          action={<Badge variant={saved.enabled ? "success" : "neutral"}>{saved.enabled ? "Live" : "Off"}</Badge>}
        />
        <div className="space-y-5">
          <Switch
            checked={enabled}
            onCheckedChange={setEnabled}
            disabled={locked}
            label="Allow AI replies and credit pack sales"
          />
          {enableProblem && <Alert variant="warning" message={enableProblem} />}
          <Input
            label="Credits per paise of AI usage"
            required
            wrapperClassName="max-w-sm"
            inputMode="numeric"
            value={conversion}
            onChange={(e) => setConversion(e.target.value)}
            disabled={locked}
            error={!cppOk ? `Whole number from 1 to ${formatInt(LIMITS.creditsPerPaise)}` : undefined}
            helperText={cppOk ? `${formatInt(cpp * 100)} credits = ₹1 of AI usage at the model rates below` : undefined}
          />
        </div>
      </Card>

      {trialSupported && (
        <Card>
          <CardHeader
            divided
            title="Free AI trial"
            description="A one-time gift of credits for account owners on the Free plan. The platform pays for it — no company or platform wallet is charged."
            action={
              <Badge variant={saved.enabled && saved.free_trial_enabled ? "success" : "neutral"}>
                {saved.free_trial_enabled ? (saved.enabled ? "Live" : "Waiting for managed AI") : "Off"}
              </Badge>
            }
          />
          <div className="space-y-5">
            <Switch
              checked={trialEnabled}
              onCheckedChange={setTrialEnabled}
              disabled={locked}
              label="Offer free AI credits to Free-plan owners"
            />
            <Input
              label="Credits per activation"
              required
              wrapperClassName="max-w-sm"
              inputMode="numeric"
              value={trialCredits}
              onChange={(e) => setTrialCredits(e.target.value)}
              disabled={locked || !trialEnabled}
              error={!trialOk ? `Whole number from ${rangeText(LIMITS.freeTrialCredits)}` : undefined}
              helperText={
                trialOk && cppOk
                  ? `Worth ${formatPaise(trialNum / cpp)} of AI usage at the conversion above`
                  : undefined
              }
            />
            {trialEnabled && !enabled && (
              <Alert
                variant="info"
                message="Owners can't activate the trial until managed AI is on, the server has its OpenAI key and at least one model is set."
              />
            )}
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              <li>Once per account owner, while they have an active ₹0 Free subscription. Owners activate it themselves.</li>
              <li>No monthly refill and the credits don&apos;t expire — though the Free subscription itself can.</li>
              <li>
                Changing the amount only affects owners who haven&apos;t activated yet. Turning the offer off stops new
                grants; credits already given stay spendable.
              </li>
            </ul>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader
          divided
          title="Model rates"
          description="What each model costs you in ₹ per 1 million tokens. Convert OpenAI's USD prices yourself and include any buffer — these are not updated automatically."
          action={
            <Button
              variant="outline"
              leftIcon={<Plus size={15} />}
              disabled={locked || models.length >= LIMITS.models}
              onClick={() =>
                setModels((prev) => [
                  ...prev,
                  { key: nextKey++, model: "", input: "", cached: "", output: "", maxInput: "16000", maxOutput: "1024" },
                ])
              }
            >
              Add model
            </Button>
          }
        />
        {models.length === 0 ? (
          <EmptyState
            compact
            title="No models yet"
            description="Add the OpenAI models customers may use, with their rates."
          />
        ) : (
          <div className="space-y-4">
            {models.map((m, i) => {
              const errors = modelErrors[i] ?? {};
              // Leave untouched empty fields on a new row alone until the first save attempt.
              const errorFor = (field: ModelField) => (touched || m[field] !== "" ? errors[field] : undefined);
              const numberField = (field: ModelField, label: string, rupees: boolean) => (
                <Input
                  label={label}
                  required
                  inputMode={rupees ? "decimal" : "numeric"}
                  leftIcon={rupees ? <span className="text-sm">₹</span> : undefined}
                  value={m[field]}
                  onChange={(e) => patch(m.key, { [field]: e.target.value })}
                  disabled={locked}
                  error={errorFor(field)}
                />
              );
              return (
                <div key={m.key} className="rounded-lg border border-border-subtle bg-surface-muted/40 p-4">
                  <div className="mb-4 flex items-start gap-3">
                    <Input
                      label="Model ID"
                      required
                      wrapperClassName="min-w-0 flex-1 max-w-md"
                      placeholder="gpt-4o-mini"
                      value={m.model}
                      onChange={(e) => patch(m.key, { model: e.target.value })}
                      disabled={locked}
                      error={errorFor("model")}
                    />
                    <IconButton
                      className="ml-auto"
                      aria-label={`Remove ${m.model || "model"}`}
                      icon={<Trash2 size={16} />}
                      disabled={locked}
                      onClick={() => setModels((prev) => prev.filter((x) => x.key !== m.key))}
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                    {numberField("input", "Input / 1M", true)}
                    {numberField("cached", "Cached input / 1M", true)}
                    {numberField("output", "Output / 1M", true)}
                    {numberField("maxInput", "Max input tokens", false)}
                    {numberField("maxOutput", "Max output tokens", false)}
                  </div>
                  {cppOk && Object.keys(errors).length === 0 && (
                    <p className="mt-3 text-xs text-muted-foreground">
                      A request holds up to {formatCredits(maxHold(fromDraft(m), cpp))} credits while it runs, then only
                      the actual usage is charged.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card padding="sm">
        <div className="flex flex-wrap items-center justify-between gap-3 px-2">
          <p className="max-w-2xl text-sm text-muted-foreground">{FUTURE_SPENDING}</p>
          <div className="flex items-center gap-2">
            {dirty && !stale && (
              <Button variant="ghost" onClick={reset} disabled={saving}>
                Discard
              </Button>
            )}
            <Button
              leftIcon={<Save size={15} />}
              onClick={save}
              isLoading={saving}
              disabled={!dirty || locked || !!enableProblem || (touched && invalid)}
            >
              Save settings
            </Button>
          </div>
        </div>
      </Card>
      {dialog}
    </div>
  );
}
