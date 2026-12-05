"use client";

import { ReactNode, useCallback, useRef, useState } from "react";
import Button from "../Button";
import Input from "../Input";
import Modal from "../Modal";

export interface ConfirmOptions {
  title: ReactNode;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** "danger" renders a red confirm button for destructive actions. */
  tone?: "primary" | "danger";
  /** Ask for a text value (e.g. a reason). The promise then resolves to the text, or null on cancel. */
  input?: { label: string; placeholder?: string; defaultValue?: string; required?: boolean };
}

type Pending = ConfirmOptions & { resolve: (value: boolean | string | null) => void };

/**
 * In-app replacement for window.confirm / window.prompt.
 *
 *   const { confirm, prompt, dialog } = useConfirm();
 *   if (!(await confirm({ title: "Delete?" }))) return;
 *   const reason = await prompt({ title: "Why?", input: { label: "Reason" } });
 *   ...
 *   return <>{page}{dialog}</>;
 */
export function useConfirm() {
  const [pending, setPending] = useState<Pending | null>(null);
  const [value, setValue] = useState("");
  const pendingRef = useRef<Pending | null>(null);

  const open = useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean | string | null>((resolve) => {
      const p = { ...opts, resolve };
      pendingRef.current = p;
      setValue(opts.input?.defaultValue ?? "");
      setPending(p);
    });
  }, []);

  const confirm = useCallback(
    (opts: Omit<ConfirmOptions, "input">) => open(opts) as Promise<boolean>,
    [open],
  );
  const prompt = useCallback(
    (opts: ConfirmOptions & { input: NonNullable<ConfirmOptions["input"]> }) => open(opts) as Promise<string | null>,
    [open],
  );

  const close = (result: boolean | string | null) => {
    pendingRef.current?.resolve(result);
    pendingRef.current = null;
    setPending(null);
  };

  const cancel = () => close(pending?.input ? null : false);
  const accept = () => {
    if (!pending) return;
    if (pending.input) {
      if (pending.input.required && !value.trim()) return;
      close(value.trim());
    } else {
      close(true);
    }
  };

  const dialog = (
    <Modal
      isOpen={!!pending}
      onClose={cancel}
      size="sm"
      title={pending?.title}
      footer={
        <>
          <Button variant="ghost" onClick={cancel}>
            {pending?.cancelLabel ?? "Cancel"}
          </Button>
          <Button
            variant={pending?.tone === "danger" ? "danger" : "primary"}
            onClick={accept}
            disabled={!!pending?.input?.required && !value.trim()}
            autoFocus={!pending?.input}
          >
            {pending?.confirmLabel ?? "Confirm"}
          </Button>
        </>
      }
    >
      {pending?.message && <div className="text-sm text-secondary-foreground">{pending.message}</div>}
      {pending?.input && (
        <Input
          wrapperClassName={pending.message ? "mt-4" : undefined}
          label={pending.input.label}
          placeholder={pending.input.placeholder}
          required={pending.input.required}
          value={value}
          autoFocus
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              accept();
            }
          }}
        />
      )}
    </Modal>
  );

  return { confirm, prompt, dialog };
}

export default useConfirm;
