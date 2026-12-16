"use client";

import * as React from "react";
import { DisplayTranslationUpdate } from "@/components/localization/display-translation-update";
import { useSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { ApiError } from "@/lib/api-client";
import { Badge } from "@/components/ui/badge";
import { capabilityCardSpec } from "./capability-card";
import { ResourceCard } from "@/components/ui/resource-card";
import { translate } from "@/lib/i18n/messages";
import { useI18n } from "@/lib/i18n/provider";
import {
  authoredPendingRoleName,
  authoredRoleNameByTitle,
  enableOfficialRolePack,
  getOfficialRolePackOffer,
  roleCategoryLabel,
  upgradeOfficialRoleSelections,
  type EnableProgress,
  type OfficialRolePackOffer,
} from "@/lib/agent-directory";

/** Mounted inside an organization-keyed modal; only an explicit click imports the pack. */
export function OfficialDigitalHumanPanel({ onEnabled, layout = "list" }: { onEnabled: () => void; layout?: "list" | "cards" }) {
  const { session } = useSession();
  const { locale, t } = useI18n();
  const localeRef = React.useRef(locale);
  localeRef.current = locale;
  const currentSession = React.useRef(session);
  currentSession.current = session;
  const controller = React.useRef<AbortController | null>(null);
  const [offer, setOffer] = React.useState<OfficialRolePackOffer | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [enabling, setEnabling] = React.useState(false);
  const [enableFailed, setEnableFailed] = React.useState(false);
  const [progress, setProgress] = React.useState<EnableProgress | null>(null);
  const [completedAction, setCompletedAction] = React.useState<"enable" | "upgrade" | null>(null);
  const [selectedUpgrades, setSelectedUpgrades] = React.useState<string[]>([]);
  const [confirmUpgrade, setConfirmUpgrade] = React.useState(false);
  const upgradeAttempt = React.useRef<{ selection: string; key: string } | null>(null);
  const [tick, setTick] = React.useState(0);
  const alive = React.useRef(true);
  const busy = React.useRef(false);
  React.useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; controller.current?.abort(); };
  }, []);
  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getOfficialRolePackOffer().then(
      (value) => { if (!cancelled) { setOffer(value); setSelectedUpgrades([]); setConfirmUpgrade(false); } },
      () => { if (!cancelled) setError(translate(localeRef.current, "bilingualR13R14.officialPanel.loadFailed")); },
    ).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [tick]);

  async function enable() {
    if (!offer?.canEnable || offer.pending.length === 0 || busy.current || !session) return;
    const startingSession = session;
    const abort = new AbortController();
    controller.current = abort;
    busy.current = true;
    setEnabling(true);
    setEnableFailed(false);
    setError(null);
    try {
      await enableOfficialRolePack(offer, (value) => { if (alive.current) setProgress(value); }, {
        orgId: startingSession.currentOrgId, sessionToken: startingSession.sessionToken, signal: abort.signal,
        isCurrent: () => alive.current && currentSession.current?.currentOrgId === startingSession.currentOrgId && currentSession.current?.sessionToken === startingSession.sessionToken,
      });
      if (!alive.current) return;
      setCompletedAction("enable");
      onEnabled();
      setTick((value) => value + 1);
    } catch (failure) {
      if (alive.current) {
        setEnableFailed(true);
        setError(failure instanceof ApiError && failure.reasonCode === "UNRESOLVED_WORKFLOW_REF"
          ? t("bilingualR13R14.officialPanel.enableWorkflowNotReady")
          : t("bilingualR13R14.officialPanel.enableIncomplete"));
      }
    } finally {
      busy.current = false;
      if (alive.current) { setEnabling(false); setProgress(null); }
    }
  }

  async function upgrade() {
    if (!offer?.canEnable || !session || busy.current || !confirmUpgrade) return;
    const selections = (offer.upgrades ?? []).filter((r) => selectedUpgrades.includes(r.agentId))
      .map(({agentId,expectedPublishedVersionId}) => ({agentId,expectedPublishedVersionId}));
    if (selections.length === 0) return;
    const selection = JSON.stringify({ packVersion: offer.packVersion, selections });
    if (upgradeAttempt.current?.selection !== selection) upgradeAttempt.current = { selection, key: `official-upgrade-${crypto.randomUUID()}` };
    const startingSession = session; const abort = new AbortController(); controller.current = abort;
    busy.current = true; setEnabling(true); setError(null);
    try {
      await upgradeOfficialRoleSelections(offer,selections,upgradeAttempt.current.key,{
        orgId: startingSession.currentOrgId, sessionToken: startingSession.sessionToken, signal: abort.signal,
        isCurrent: () => alive.current && currentSession.current?.currentOrgId === startingSession.currentOrgId && currentSession.current?.sessionToken === startingSession.sessionToken,
      });
      if (!alive.current) return;
      setCompletedAction("upgrade"); onEnabled(); setTick((v)=>v+1);
    } catch {
      if (alive.current) setError(t("bilingualR13R14.officialPanel.upgradeIncomplete"));
    } finally { busy.current=false; if (alive.current) setEnabling(false); }
  }

  const progressText = progress?.labelKey ? t(progress.labelKey) : progress?.label;

  return (
    <section className="flex flex-col gap-3" aria-label={t("bilingualR13R14.officialPanel.sectionAria")}>
      <p className="text-12 text-muted-foreground">{t("bilingualR13R14.officialPanel.intro")}</p>
      {layout === "cards" ? <p className="text-14 text-muted-foreground">{t("bilingualR13R14.officialPanel.cardsNote")}</p> : null}
      <DisplayTranslationUpdate canUpdate={offer?.canEnable ?? false} onUpdated={onEnabled} refreshKey={tick} />
      {loading ? <p role="status">{t("bilingualR13R14.officialPanel.loading")}</p> : null}
      {error ? <div role="alert"><p>{error}</p>{!offer ? <Button type="button" onClick={() => setTick((value) => value + 1)}>{t("bilingualR13R14.officialPanel.reload")}</Button> : null}</div> : null}
      {completedAction ? <p role="status">{completedAction === "enable" ? t("bilingualR13R14.officialPanel.enabledDone") : t("bilingualR13R14.officialPanel.upgradedDone")}</p> : null}
      {!loading && offer ? (
        <>
          {offer.pending.length === 0 ? <p>{t("bilingualR13R14.officialPanel.allEnabled")}</p> : (
            layout === "cards" ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="official-role-card-grid">
                {offer.pending.map((role) => {
                  const name = authoredPendingRoleName(role.roleRef,locale,role.name);
                  const categoryLabel = role.roleCategory ? roleCategoryLabel(role.roleCategory, locale) : "Agent";
                  return <ResourceCard key={role.roleRef} ariaLabel={name} testId={`official-role-card-${role.roleRef}`} headingLevel={2}
                    {...capabilityCardSpec("agent", {
                      title: name,
                      leading: role.avatar ? <Avatar initials={name.slice(0, 1)} avatarKey={role.avatar.key} {...(locale === "en" ? { "aria-label": `${name} avatar` } : {})} tone="ai" className="h-16 w-16 text-20" /> : undefined,
                      description: categoryLabel,
                    })}
                    description={undefined}
                    subtitle={categoryLabel}
                    badges={<Badge data-testid={`official-role-status-${role.roleRef}`} tone={enableFailed ? "danger" : "neutral"}>{enabling ? t("bilingualR13R14.officialPanel.statusEnabling") : enableFailed ? t("bilingualR13R14.officialPanel.statusFailed") : t("bilingualR13R14.officialPanel.statusPending")}</Badge>} />;
                })}
              </div>
            ) : (
            <ul className="flex flex-col gap-2">
              {offer.pending.map((role) => (
                <li key={role.roleRef} className="rounded-card border border-border bg-panel p-3">
                  {authoredPendingRoleName(role.roleRef,locale,role.name)} <span className="text-11 text-muted-foreground">{t("bilingualR13R14.officialPanel.statusPending")}</span>
                </li>
              ))}
            </ul>
            )
          )}

          {(offer.upgrades ?? []).length > 0 ? <section aria-label={t("bilingualR13R14.officialPanel.upgradeAria")} className="flex flex-col gap-2">
            <p>{t("bilingualR13R14.officialPanel.upgradeIntro", { version: offer.packVersion })}</p>
            {(offer.upgrades ?? []).map((role) => {
              const upgradeName = authoredRoleNameByTitle(locale, role.name);
              const line = role.currentVersion === role.targetVersion
                ? t("bilingualR13R14.officialPanel.upgradeSameVersion", {
                    name: upgradeName,
                    target: role.targetVersion,
                    ready: role.readySkillCount,
                    pending: role.pendingSkillCount,
                  })
                : t("bilingualR13R14.officialPanel.upgradeNewVersion", {
                    name: upgradeName,
                    current: role.currentVersion,
                    target: role.targetVersion,
                    ready: role.readySkillCount,
                    pending: role.pendingSkillCount,
                  });
              return <label key={role.agentId} className="rounded-card border border-border p-3">
                <input type="checkbox" checked={selectedUpgrades.includes(role.agentId)} disabled={!offer.canEnable || enabling}
                  onChange={(event) => { setConfirmUpgrade(false); setSelectedUpgrades((items) => event.target.checked ? [...items,role.agentId] : items.filter((id)=>id!==role.agentId)); }} />
                {line}
              </label>;
            })}
            <p className="text-12 text-muted-foreground">{t("bilingualR13R14.officialPanel.upgradeFootnote")}</p>
            {offer.canEnable ? <><label><input type="checkbox" checked={confirmUpgrade} disabled={enabling || selectedUpgrades.length===0} onChange={(e)=>setConfirmUpgrade(e.target.checked)} />{t("bilingualR13R14.officialPanel.confirmUpgrade")}</label>
              <Button type="button" disabled={enabling || !confirmUpgrade || selectedUpgrades.length===0} onClick={()=>void upgrade()}>{enabling ? t("bilingualR13R14.officialPanel.upgrading") : t("bilingualR13R14.officialPanel.upgradeSelected")}</Button>
              <Button type="button" disabled={enabling} onClick={()=>setTick((v)=>v+1)}>{t("bilingualR13R14.officialPanel.reloadUpgrades")}</Button></> : <p>{t("bilingualR13R14.officialPanel.contactAdminUpgrade")}</p>}
          </section> : null}
          {offer.pending.length > 0 && offer.canEnable ? <Button type="button" disabled={enabling} onClick={() => void enable()}>{enabling ? progressText ?? t("bilingualR13R14.officialPanel.enablingProgress") : t("bilingualR13R14.officialPanel.enableAction")}</Button> : null}
          {!offer.canEnable && offer.pending.length > 0 ? <p>{t("bilingualR13R14.officialPanel.contactAdminEnable")}</p> : null}
        </>
      ) : null}
    </section>
  );
}
