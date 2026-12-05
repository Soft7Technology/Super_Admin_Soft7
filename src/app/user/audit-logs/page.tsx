"use client";

import { useEffect, useState } from "react";
import { Activity, ShieldCheck } from "lucide-react";
import { PageContainer, PageHeader } from "@/components/layout";
import Tabs from "@/components/ui/Tabs";
import { ActivityLogView, AuditLogView } from "@/components/admin/logs";
import { LOGS_API } from "@/lib/logsApi";

type TabId = "activity" | "audits";
const TAB_KEY = "sa_logs_tab";

export default function AuditLogsPage() {
  const [tab, setTab] = useState<TabId>("activity");

  // Remember the last tab for this viewer.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(TAB_KEY);
      if (saved === "activity" || saved === "audits") setTab(saved);
    } catch {}
  }, []);

  const changeTab = (id: string) => {
    setTab(id as TabId);
    try {
      localStorage.setItem(TAB_KEY, id);
    } catch {}
  };

  return (
    <PageContainer>
      <PageHeader
        title="Activity & Audit Logs"
        description="Platform activity and API requests from every user, plus administrative changes made by superadmins."
      />

      <Tabs
        activeTab={tab}
        onChange={changeTab}
        tabs={[
          {
            id: "activity",
            label: "Activity",
            icon: <Activity size={15} />,
            content:
              tab === "activity" ? (
                <div className="pt-4">
                  <ActivityLogView
                    endpoint={LOGS_API.activity}
                    summaryEndpoint={LOGS_API.activitySummary}
                    showUser
                    exportName="activity-logs"
                  />
                </div>
              ) : null,
          },
          {
            id: "audits",
            label: "Admin audits",
            icon: <ShieldCheck size={15} />,
            content:
              tab === "audits" ? (
                <div className="pt-4">
                  <AuditLogView endpoint={LOGS_API.audits} exportName="admin-audits" />
                </div>
              ) : null,
          },
        ]}
      />
    </PageContainer>
  );
}
