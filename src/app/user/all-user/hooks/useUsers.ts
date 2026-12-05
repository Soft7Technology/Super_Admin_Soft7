import { useState, useEffect } from "react";
import { axiosInstance } from "@/lib/axiosInstance";
import { User, UserStats, timeAgo } from "../types";

const EXTERNAL_USERS_API = "/v1/super-admin/users";

export interface PaginationInfo {
  total: number;
  totalPages: number;
  page: number;
  limit: number;
}

interface UseUsersParams {
  page?: number;
  limit?: number;
  status?: string;
  role?: string;
  search?: string;
  /** When set, only users of this company are fetched. */
  companyId?: string;
  /** Optional display name used for users returned by the company endpoint. */
  companyName?: string;
}

interface UseUsersReturn {
  users: User[];
  stats: UserStats;
  pagination: PaginationInfo;
  loading: boolean;
  error: string | null;
  refresh: () => void;
  updateUserStatus: (userId: string, status: string) => void;
}

const EMPTY_STATS: UserStats = {
  totalUsers: 0,
  activeUsers: 0,
  adminUsers: 0,
  premiumUsers: 0,
};

const DEFAULT_PAGINATION: PaginationInfo = {
  total: 0,
  totalPages: 1,
  page: 1,
  limit: 25,
};

function recordsFromResponse(json: any): any[] {
  if (Array.isArray(json?.data?.items)) return json.data.items;
  if (Array.isArray(json?.data?.data)) return json.data.data;
  if (Array.isArray(json?.data)) return json.data;
  if (Array.isArray(json?.users)) return json.users;
  if (Array.isArray(json)) return json;

  return [];
}

function paginationFromResponse(
  json: any,
  requestedPage: number,
  requestedLimit: number,
): PaginationInfo {
  const p = json?.data?.pagination ?? json?.pagination ?? {};

  const total = Number(
    p.total ?? p.totalUsers ?? p.count ?? json?.data?.total ?? 0,
  );

  const page = Number(p.page ?? requestedPage);
  const limit = Number(p.limit ?? requestedLimit);

  const totalPages = Number(
    p.totalPages ?? p.total_pages ?? Math.max(1, Math.ceil(total / limit)),
  );

  return {
    total,
    totalPages: Math.max(1, totalPages),
    page,
    limit,
  };
}

function normalisePlan(planName: string): string {
  if (planName === "Enterpriess") return "Enterprise";
  if (planName === "Free Trial") return "Starter";
  return planName || "Starter";
}

function mapExternalUser(u: any): User {
  const email = String(u.email || "");
  const emailDomain = email.includes("@") ? email.split("@").pop() ?? "" : "";

  const role =
    String(u.role || "").toLowerCase() === "admin" ? "Admin" : "User";

  const plan = normalisePlan(
    String(
      u.plan_name ||
        u.plan ||
        u.subscription_plan ||
        u.plan_details?.plan_name ||
        "",
    ),
  );

  const companyId = u.company_id ?? u.companyId ?? u.company?.id;

  const companyDomain = String(
    u.company?.domain || u.company_domain || u.domain || emailDomain || "",
  );

  return {
    id: String(u.id),
    name: String(u.name || "No Name"),
    email,
    phone: String(u.phone || ""),
    role,
    status: String(u.status || "active").toUpperCase(),

    company: String(
      u.company?.name ||
        u.company_name ||
        (companyId ? `ID: ${String(companyId).slice(0, 8)}...` : "-"),
    ),

    companyId: companyId ? String(companyId) : undefined,
    companyDomain,

    plan,

    av: "var(--color-brand)",

    login: timeAgo(u.last_login_at || u.updated_at || null),

    joined: u.created_at ? new Date(u.created_at).toLocaleDateString() : "-",

    msgs: Number(u.msgs || u.messages || 0),

    campaigns: Number(u.campaigns || 0),
    chatbots: Number(u.chatbots || 0),

    pro: ["Pro", "Enterprise"].includes(plan),
  };
}

function buildStats(
  users: User[],
  totalUsers?: number,
  rawStats?: any,
): UserStats {
  if (rawStats && typeof rawStats.totalUsers === "number") {
    return {
      totalUsers: rawStats.totalUsers,
      activeUsers: rawStats.activeUsers ?? 0,
      adminUsers: rawStats.adminUsers ?? 0,
      premiumUsers: rawStats.premiumUsers ?? 0,
    };
  }

  return {
    totalUsers: totalUsers ?? users.length,

    activeUsers: users.filter((u) => u.status === "ACTIVE").length,

    adminUsers: users.filter((u) => u.role.toLowerCase() === "admin").length,

    premiumUsers: users.filter((u) => ["Pro", "Enterprise"].includes(u.plan))
      .length,
  };
}

function toApiStatus(status: string): string {
  switch (String(status).toUpperCase()) {
    case "ACTIVE":
      return "active";

    case "INACTIVE":
      return "inactive";

    case "SUSPENDED":
    case "SUSPEND":
      return "suspended";

    default:
      return "all";
  }
}

function toApiRole(role: string): string {
  switch (String(role).toUpperCase()) {
    case "ADMIN":
      return "admin";

    case "USER":
      return "user";

    default:
      return "all";
  }
}

export function useUsers({
  page = 1,
  limit = 25,
  companyId,
  companyName,
}: UseUsersParams = {}): UseUsersReturn {
  const [users, setUsers] = useState<User[]>([]);
  const [stats, setStats] = useState<UserStats>(EMPTY_STATS);

  const [pagination, setPagination] = useState<PaginationInfo>({
    ...DEFAULT_PAGINATION,
    page,
    limit,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const refresh = () => {
    setTick((t) => t + 1);
  };

  const updateUserStatus = (userId: string, statusVal: string) => {
    setUsers((prev) => {
      const updated = prev.map((u) =>
        u.id === userId ? { ...u, status: statusVal } : u,
      );

      setStats((prevStats) => buildStats(updated, prevStats.totalUsers));

      return updated;
    });
  };

  useEffect(() => {
    let cancelled = false;

    async function loadUsers() {
      setLoading(true);
      setError(null);

      try {
        const url = companyId
          ? `/v1/super-admin/companies/${encodeURIComponent(companyId)}/users`
          : EXTERNAL_USERS_API;

        const { data: resJson } = await axiosInstance.get(url, {
          params: {
            page,
            limit,
          },
        });

        const records = recordsFromResponse(resJson);

        // The company endpoint may omit company info on each record — fill it in.
        const mappedUsers = records.map((r: any) =>
          mapExternalUser(
            companyId
              ? {
                  ...r,
                  company_id: r?.company_id ?? r?.companyId ?? companyId,
                  company_name: r?.company?.name ?? r?.company_name ?? companyName,
                }
              : r,
          ),
        );

        const paginationData = paginationFromResponse(resJson, page, limit);

        if (!cancelled) {
          setUsers(mappedUsers);

          setPagination(paginationData);

          setStats(
            buildStats(
              mappedUsers,
              paginationData.total,
              resJson?.data?.stats ?? resJson?.stats,
            ),
          );
        }
      } catch (e) {
        if (!cancelled) {
          setUsers([]);
          setStats(EMPTY_STATS);

          setPagination({
            ...DEFAULT_PAGINATION,
            page,
            limit,
          });

          setError(e instanceof Error ? e.message : "Failed to fetch users.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadUsers();

    return () => {
      cancelled = true;
    };
  }, [page, limit, tick, companyId, companyName]);

  return {
    users,
    stats,
    pagination,
    loading,
    error,
    refresh,
    updateUserStatus,
  };
}
