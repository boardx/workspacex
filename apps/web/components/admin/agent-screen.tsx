"use client";

import * as React from "react";
import { Plus } from "lucide-react";
import { useSession } from "@/components/session/session-provider";
import { useI18n } from "@/lib/i18n/provider";
import { CapabilityCatalogScreen } from "./capability-catalog-screen";
import { AgentDefinitionCreatePanel } from "./agent-definition-create-panel";
import { AgentUrlImportPanel } from "./agent-url-import-panel";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/files/overlay";
import type { UiState } from "@/lib/ui-state";
import { OfficialDigitalHumanPanel } from "./official-digital-human-panel";

type CreateMode = "definition" | "import";

function CreateModeTabs({
  mode,
  onChange,
}: {
  mode: CreateMode;
  onChange: (mode: CreateMode) => void;
}) {
  const { t } = useI18n();
  const tabs: readonly { id: CreateMode; label: string }[] = [
    { id: "definition", label: t("bilingualR13R14.agentScreen.newAgent") },
    { id: "import", label: t("bilingualR13R14.urlImport.expand") },
  ];
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="agent-create-mode-tabs">
      {tabs.map((tab) => (
        <Button
          key={tab.id}
          size="xs"
          variant={mode === tab.id ? "primary" : "outline"}
          aria-pressed={mode === tab.id}
          onClick={() => onChange(tab.id)}
          data-testid={`agent-create-mode-${tab.id}`}
        >
          {tab.label}
        </Button>
      ))}
    </div>
  );
}

export function AgentScreen({ state }: { state: UiState }) {
  void state;
  const { identity, session } = useSession();
  const { t } = useI18n();
  const canMutate = identity?.orgRole === "admin";
  const [creating, setCreating] = React.useState(false);
  const [officialOrg, setOfficialOrg] = React.useState<string | null>(null);
  const [createMode, setCreateMode] = React.useState<CreateMode>("definition");
  const [agentListRefreshKey, setAgentListRefreshKey] = React.useState(0);
  return (
    <div className="p-6">
      <CapabilityCatalogScreen
        kind="agent"
        definitionsRefreshKey={agentListRefreshKey}
        headerActions={
          canMutate ? (
            <>
            <Button type="button" size="sm" variant="outline" onClick={() => setOfficialOrg(session?.currentOrgId ?? null)}>{t("bilingualR13R14.agentScreen.officialDigitalHumans")}</Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => setCreating(true)}
              data-testid="agent-create-open"
            >
              <Plus aria-hidden className="h-3.5 w-3.5" /> {t("bilingualR13R14.agentScreen.newOrImport")}
            </Button>
            </>
          ) : null
        }
      />
      {officialOrg && officialOrg === session?.currentOrgId && canMutate ? (
        <Modal title={t("bilingualR13R14.agentScreen.officialDigitalHumans")} onClose={() => setOfficialOrg(null)} testid="official-digital-human-modal" width="lg">
          <OfficialDigitalHumanPanel key={officialOrg} onEnabled={() => setAgentListRefreshKey((value) => value + 1)} />
        </Modal>
      ) : null}
      {creating ? (
        <Modal
          title={t("bilingualR13R14.agentScreen.newOrImport")}
          subtitle={t("bilingualR13R14.agentScreen.modalSubtitle")}
          onClose={() => setCreating(false)}
          testid="agent-create-modal"
          width="lg"
        >
          <div className="flex flex-col gap-3" data-testid="agent-create-launcher">
            <CreateModeTabs mode={createMode} onChange={setCreateMode} />
            {createMode === "definition" ? (
              <AgentDefinitionCreatePanel
                prefix="admin-agent-definition"
                onCreated={() => setAgentListRefreshKey((k) => k + 1)}
              />
            ) : null}
            {createMode === "import" ? <AgentUrlImportPanel /> : null}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
