"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Search, UserRound, X } from "lucide-react";
import { axiosInstance } from "@/lib/axiosInstance";
import { cn } from "@/lib/utils";

export interface PickedUser {
  id: string;
  name: string;
  email: string;
  companyId?: string;
}

interface UserPickerProps {
  value: PickedUser | null;
  onChange: (user: PickedUser | null) => void;
  placeholder?: string;
  /** Only list users of this company. */
  companyId?: string;
  className?: string;
}

/** Async, searchable user selector backed by GET /super-admin/users. */
export function UserPicker({ value, onChange, placeholder = "All users", companyId, className }: UserPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PickedUser[]>([]);
  const [loading, setLoading] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => inputRef.current?.focus());
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const { data } = await axiosInstance.get("/v1/super-admin/users", {
          params: { page: 1, limit: 20, ...(query.trim() ? { search: query.trim() } : {}), ...(companyId ? { company_id: companyId } : {}) },
        });
        const d = data?.data;
        const raw: any[] = Array.isArray(d?.data) ? d.data : Array.isArray(d?.items) ? d.items : Array.isArray(d) ? d : [];
        if (!cancelled) {
          setResults(raw.map((x) => ({ id: String(x.id), name: String(x.name || "No name"), email: String(x.email || ""), companyId: x.company_id ? String(x.company_id) : undefined })));
        }
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, open, companyId]);

  const choose = (u: PickedUser | null) => {
    onChange(u);
    setOpen(false);
    setQuery("");
  };

  return (
    <div ref={rootRef} className={cn("relative w-56", className)}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex h-[2.375rem] w-full items-center gap-2 rounded-md border border-border bg-input px-3 text-left text-sm text-foreground shadow-xs transition-colors",
          "hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-ring",
          open && "border-primary",
        )}
      >
        <UserRound size={15} className="shrink-0 text-muted-foreground" />
        <span className={cn("min-w-0 flex-1 truncate", !value && "text-secondary-foreground")}>
          {value ? value.name : placeholder}
        </span>
        {value ? (
          <span
            role="button"
            tabIndex={-1}
            aria-label="Clear user filter"
            onClick={(e) => {
              e.stopPropagation();
              choose(null);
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
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
                placeholder="Search name or email…"
                aria-label="Search users"
                className="h-9 w-full rounded-md border border-border bg-input pl-8 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
            </div>
          </div>
          <ul role="listbox" className="max-h-72 overflow-y-auto overscroll-contain py-1">
            <li
              role="option"
              aria-selected={!value}
              onClick={() => choose(null)}
              className="mx-1 flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm font-medium text-foreground hover:bg-surface-hover"
            >
              <span className="flex-1">{placeholder}</span>
              {!value && <Check size={15} className="text-primary-text" />}
            </li>
            {loading ? (
              <li className="px-3 py-4 text-center text-sm text-muted-foreground">Searching…</li>
            ) : results.length === 0 ? (
              <li className="px-3 py-4 text-center text-sm text-muted-foreground">No users found</li>
            ) : (
              results.map((u) => (
                <li
                  key={u.id}
                  role="option"
                  aria-selected={value?.id === u.id}
                  onClick={() => choose(u)}
                  className={cn(
                    "mx-1 flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm hover:bg-surface-hover",
                    value?.id === u.id ? "text-primary-text" : "text-foreground",
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{u.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{u.email}</span>
                  </span>
                  {value?.id === u.id && <Check size={15} className="shrink-0" />}
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

export default UserPicker;
