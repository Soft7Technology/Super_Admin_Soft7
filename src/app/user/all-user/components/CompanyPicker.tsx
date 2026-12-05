"use client";

import { KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { Building2, Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CompanyOption } from "../hooks/useCompanies";

interface CompanyPickerProps {
  value: string; // "ALL" or a company id
  onChange: (value: string) => void;
  companies: CompanyOption[];
  loading?: boolean;
  className?: string;
}

/** Searchable, theme-aware company dropdown (replaces the native <select>). */
export function CompanyPicker({ value, onChange, companies, loading, className }: CompanyPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const selected = companies.find((c) => c.id === value);

  // Names repeat (e.g. "Public Meta workspace"), so count them to show a disambiguating hint.
  const nameCounts = useMemo(() => {
    const m = new Map<string, number>();
    companies.forEach((c) => m.set(c.name.toLowerCase(), (m.get(c.name.toLowerCase()) ?? 0) + 1));
    return m;
  }, [companies]);

  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? companies.filter((c) => [c.name, c.email, c.domain, c.id].some((v) => v?.toLowerCase().includes(q)))
      : companies;
    return [{ id: "ALL", name: `All Companies (${companies.length})` } as CompanyOption, ...list];
  }, [companies, query]);

  useEffect(() => {
    if (!open) return;
    setActive(Math.max(0, options.findIndex((o) => o.id === value)));
    requestAnimationFrame(() => searchRef.current?.focus());
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
    setQuery("");
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(options.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (options[active]) choose(options[active].id);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const hint = (c: CompanyOption) =>
    (nameCounts.get(c.name.toLowerCase()) ?? 0) > 1 ? c.email || c.domain || `#${c.id.slice(0, 8)}` : c.email || c.domain;

  return (
    <div ref={rootRef} className={cn("relative w-64", className)}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={loading}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex h-[2.375rem] w-full items-center gap-2 rounded-md border border-border bg-input px-3 text-left text-sm text-foreground shadow-xs transition-colors",
          "hover:border-border-strong focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ring",
          open && "border-primary",
          loading && "cursor-wait opacity-70",
        )}
      >
        <Building2 size={15} className="shrink-0 text-muted-foreground" />
        <span className={cn("min-w-0 flex-1 truncate", !selected && "text-secondary-foreground")}>
          {loading ? "Loading companies…" : selected ? selected.name : `All Companies (${companies.length})`}
        </span>
        {selected ? (
          <span
            role="button"
            aria-label="Clear company filter"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              choose("ALL");
            }}
            className="rounded p-0.5 text-muted-foreground hover:bg-surface-hover hover:text-foreground"
          >
            <X size={14} />
          </span>
        ) : (
          <ChevronDown size={16} className={cn("shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
        )}
      </button>

      {open && (
        <div className="absolute left-0 top-[calc(100%+6px)] z-50 w-[20rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border border-border bg-surface-raised shadow-lg">
          <div className="border-b border-border-subtle p-2">
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onKeyDown={onKeyDown}
                placeholder="Search companies…"
                aria-label="Search companies"
                className="h-9 w-full rounded-md border border-border bg-input pl-8 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <ul ref={listRef} role="listbox" className="max-h-72 overflow-y-auto overscroll-contain py-1">
            {options.length === 1 && query && (
              <li className="px-3 py-6 text-center text-sm text-muted-foreground">No companies match “{query}”</li>
            )}
            {options.map((c, i) => {
              const isSelected = c.id === value;
              const sub = c.id === "ALL" ? undefined : hint(c);
              return (
                <li
                  key={c.id}
                  role="option"
                  aria-selected={isSelected}
                  data-index={i}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(c.id)}
                  className={cn(
                    "mx-1 flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm",
                    i === active ? "bg-surface-hover" : "",
                    isSelected ? "text-primary-text" : "text-foreground",
                    c.id === "ALL" && "font-medium",
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{c.name}</span>
                    {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
                  </span>
                  {isSelected && <Check size={15} className="shrink-0" />}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
