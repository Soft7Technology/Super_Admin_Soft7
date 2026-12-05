import { useEffect, useState } from "react";
import { axiosInstance } from "@/lib/axiosInstance";

export interface CompanyOption {
  id: string;
  name: string;
  email?: string;
  domain?: string;
}

const COMPANIES_API = "/v1/super-admin/companies";
const PAGE_SIZE = 100;
const MAX_PAGES = 50; // safety cap

function recordsFrom(json: any): any[] {
  if (Array.isArray(json?.data?.items)) return json.data.items;
  if (Array.isArray(json?.data?.data)) return json.data.data;
  if (Array.isArray(json?.data?.companies)) return json.data.companies;
  if (Array.isArray(json?.data)) return json.data;
  if (Array.isArray(json?.companies)) return json.companies;
  if (Array.isArray(json)) return json;
  return [];
}

function totalPagesFrom(json: any): number | undefined {
  const p = json?.data?.pagination ?? json?.pagination;
  const tp = p?.totalPages ?? p?.total_pages;
  return tp != null ? Number(tp) : undefined;
}

/** Loads every company (walking all pages) for the company filter dropdown. */
export function useCompanies() {
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const all: CompanyOption[] = [];
      try {
        for (let page = 1; page <= MAX_PAGES; page++) {
          const { data } = await axiosInstance.get(COMPANIES_API, {
            params: { page, limit: PAGE_SIZE },
          });
          const records = recordsFrom(data);
          records.forEach((c: any) => {
            const id = c?.id ?? c?._id;
            if (id != null) {
              all.push({
                id: String(id),
                name: String(c.name || c.company_name || "Unnamed"),
                email: c.email || c.adminEmail || undefined,
                domain: c.domain || undefined,
              });
            }
          });
          const totalPages = totalPagesFrom(data);
          if (records.length < PAGE_SIZE || (totalPages != null && page >= totalPages)) break;
        }
      } catch (e) {
        console.error("Failed to load companies", e);
      }

      if (!cancelled) {
        const unique = Array.from(new Map(all.map((c) => [c.id, c])).values());
        unique.sort((a, b) => a.name.localeCompare(b.name));
        setCompanies(unique);
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  return { companies, loading };
}
