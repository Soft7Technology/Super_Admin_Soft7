"use client";

import { useState } from "react";
import { ActivityLogView, AuditLogView } from "@/components/admin/logs";
import Tabs from "@/components/ui/Tabs";
import { LOGS_API } from "@/lib/logsApi";

type LogTab = "activity" | "contacts" | "campaigns" | "api" | "audits";

const TABS: { id: LogTab; label: string }[] = [
  { id: "activity", label: "All activity" },
  { id: "contacts", label: "Contacts" },
  { id: "campaigns", label: "Campaigns" },
  { id: "api", label: "API requests" },
  { id: "audits", label: "Admin audits" },
];

/** Per-user activity, contact/campaign events, API requests and audits targeting the user. */
export function UserLogsPanel({ userId }: { userId: string }) {
  const [tab, setTab] = useState<LogTab>("activity");

  const content = (() => {
    switch (tab) {
      case "activity":
        return (
          <ActivityLogView
            key="activity"
            compact
            endpoint={LOGS_API.userActivity(userId)}
            summaryEndpoint={LOGS_API.userActivitySummary(userId)}
            exportName={`user-${userId}-activity`}
          />
        );
      case "contacts":
        return (
          <ActivityLogView
            key="contacts"
            compact
            showTypeFilter={false}
            endpoint={LOGS_API.userContacts(userId)}
            exportName={`user-${userId}-contact-events`}
          />
        );
      case "campaigns":
        return (
          <ActivityLogView
            key="campaigns"
            compact
            showTypeFilter={false}
            endpoint={LOGS_API.userCampaigns(userId)}
            exportName={`user-${userId}-campaign-events`}
          />
        );
      case "api":
        return (
          <ActivityLogView
            key="api"
            compact
            variant="api"
            showTypeFilter={false}
            endpoint={LOGS_API.userApiLogs(userId)}
            exportName={`user-${userId}-api-requests`}
          />
        );
      case "audits":
        return (
          <AuditLogView
            key="audits"
            compact
            showTarget={false}
            endpoint={LOGS_API.userAudits(userId)}
            exportName={`user-${userId}-audits`}
          />
        );
    }
  })();

  return (
    <div>
      <Tabs
        activeTab={tab}
        onChange={(id) => setTab(id as LogTab)}
        tabs={TABS.map((t) => ({ id: t.id, label: t.label, content: t.id === tab ? <div className="pt-4">{content}</div> : null }))}
      />
      {tab === "contacts" || tab === "campaigns" ? (
        <p className="mt-3 text-xs text-muted-foreground">
          These are activity events, not the user&apos;s current {tab} records.
        </p>
      ) : null}
    </div>
  );
}
