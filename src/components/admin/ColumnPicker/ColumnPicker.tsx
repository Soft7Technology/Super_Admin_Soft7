"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Columns3, Lock, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";

export interface PickableColumn {
  key: string;
  label: string;
  /** Always shown; can't be turned off. */
  locked?: boolean;
}

interface ColumnPickerProps {
  columns: PickableColumn[];
  visible: string[];
  onChange: (visible: string[]) => void;
  /** Keys shown by "Reset to default". */
  defaults: string[];
  className?: string;
}

/** "Columns" button with a checklist popover for showing/hiding table columns. */
export function ColumnPicker({ columns, visible, onChange, defaults, className }: ColumnPickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = (key: string) =>
    onChange(visible.includes(key) ? visible.filter((k) => k !== key) : [...visible, key]);

  const optional = columns.filter((c) => !c.locked);
  const shownCount = columns.filter((c) => c.locked || visible.includes(c.key)).length;
  const isDefault =
    defaults.length === visible.length && defaults.every((k) => visible.includes(k));

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex h-[2.375rem] items-center gap-2 rounded-md border border-border bg-input px-3 text-sm text-foreground shadow-xs transition-colors",
          "hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ring",
          open && "border-primary",
        )}
      >
        <Columns3 size={15} className="text-muted-foreground" />
        <span>Columns</span>
        <span className="rounded bg-surface-muted px-1.5 text-xs tabular-nums text-muted-foreground">
          {shownCount}/{columns.length}
        </span>
        <ChevronDown size={15} className={cn("text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="absolute right-0 top-[calc(100%+6px)] z-50 w-60 overflow-hidden rounded-lg border border-border bg-surface-raised shadow-lg">
          <div className="flex items-center justify-between border-b border-border-subtle px-3 py-2">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Show columns</span>
            <div className="flex gap-1 text-xs">
              <button
                type="button"
                className="rounded px-1.5 py-0.5 text-primary-text hover:bg-surface-hover"
                onClick={() => onChange(optional.map((c) => c.key))}
              >
                All
              </button>
              <button
                type="button"
                disabled={isDefault}
                title="Reset to default"
                className="flex items-center gap-1 rounded px-1.5 py-0.5 text-muted-foreground hover:bg-surface-hover hover:text-foreground disabled:opacity-40"
                onClick={() => onChange(defaults)}
              >
                <RotateCcw size={12} /> Default
              </button>
            </div>
          </div>
          <ul className="max-h-80 overflow-y-auto py-1">
            {columns.map((c) => {
              const checked = c.locked || visible.includes(c.key);
              return (
                <li key={c.key}>
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={checked}
                    disabled={c.locked}
                    onClick={() => toggle(c.key)}
                    className={cn(
                      "flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors",
                      c.locked ? "cursor-default text-muted-foreground" : "text-foreground hover:bg-surface-hover",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                        checked ? "border-primary bg-primary text-primary-foreground" : "border-border-strong",
                        c.locked && "opacity-60",
                      )}
                    >
                      {checked && <Check size={12} strokeWidth={3} />}
                    </span>
                    <span className="flex-1 truncate">{c.label}</span>
                    {c.locked && <Lock size={12} />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

export default ColumnPicker;
