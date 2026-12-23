"use client";

import { useEffect, useState } from "react";
import { PageContainer, PageHeader } from "@/components/layout";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import Tabs from "@/components/ui/Tabs";
import { useCompanies } from "@/app/user/all-user/hooks/useCompanies";
import { ALL_ACCOUNTS, AccountScope } from "./components/shared";
import { AuditTab, LedgerTab } from "./components/HistoryTabs";
import { OverviewTab } from "./components/OverviewTab";
import { PacksTab } from "./components/PacksTab";
import { RequestsTab, StatusFilter } from "./components/RequestsTab";
import { SettingsTab } from "./components/SettingsTab";
import { WalletTab } from "./components/WalletTab";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "packs", label: "Credit packs" },
  { id: "settings", label: "Model rates" },
  { id: "wallets", label: "User wallets" },
  { id: "requests", label: "Requests" },
  { id: "ledger", label: "Ledger" },
  { id: "history", label: "Change history" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export default function AiBillingPage() {
  const { confirm, dialog } = useConfirm();
  const { companies, loading: companiesLoading } = useCompanies();
  const [tab, setTab] = useState<TabId>("overview");
  const [scope, setScope] = useState<AccountScope>(ALL_ACCOUNTS);
  const [status, setStatus] = useState<StatusFilter>("");
  const [settingsDirty, setSettingsDirty] = useState(false);

  // Keep the tab in the URL so a refresh or shared link opens the same one.
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("tab");
    const match = TABS.find((t) => t.id === fromUrl);
    if (match) setTab(match.id);
  }, []);

  const openTab = async (next: TabId) => {
    if (next === tab) return;
    if (
      settingsDirty &&
      !(await confirm({
        title: "Discard unsaved changes?",
        message: "Your edits to the AI settings haven't been saved.",
        confirmLabel: "Discard",
        tone: "danger",
      }))
    )
      return;
    setTab(next);
    window.history.replaceState(window.history.state, "", `${window.location.pathname}?tab=${next}`);
  };

  const openRequests = (filter: StatusFilter, platformWide = false) => {
    setStatus(filter);
    if (platformWide) setScope(ALL_ACCOUNTS);
    openTab("requests");
  };

  const scopeProps = { scope, onScopeChange: setScope, companies, companiesLoading };

  return (
    <PageContainer>
      <PageHeader
        title="AI Credits"
        description="Sell AI credits to companies, set what AI usage costs, and follow how it is spent."
      />
      <Tabs className="mb-6" tabs={[...TABS]} activeTab={tab} onChange={(id) => openTab(id as TabId)} />

      {tab === "overview" && <OverviewTab {...scopeProps} onShowRequests={(s) => openRequests(s, true)} />}
      {tab === "packs" && <PacksTab />}
      {tab === "settings" && <SettingsTab onDirtyChange={setSettingsDirty} />}
      {tab === "wallets" && (
        <WalletTab {...scopeProps} onShowUsage={() => openRequests("")} onShowLedger={() => openTab("ledger")} />
      )}
      {tab === "requests" && <RequestsTab {...scopeProps} status={status} onStatusChange={setStatus} />}
      {tab === "ledger" && <LedgerTab {...scopeProps} />}
      {tab === "history" && <AuditTab />}
      {dialog}
    </PageContainer>
  );
}
