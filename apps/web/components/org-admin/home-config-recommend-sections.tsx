"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import Link from "next/link";
import { ArrowDown, ArrowUp, Plus, Sparkles, Bot, X } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { initialsOf } from "@/lib/home-format";
import { listAgentDirectory, type AgentDirectoryCard } from "@/lib/agent-directory";
import { listSkills, type SkillListItem } from "@/lib/live-skill";
import type { RecommendedAgent, RecommendedCapability } from "@/lib/live-home-config";
import type { HomeConfigFormState } from "./home-config-form-model";

type Props = { form: HomeConfigFormState; onChange: (next: HomeConfigFormState) => void };
const SECTION = "flex flex-col gap-3 rounded-lg border border-border bg-panel p-4";
export const MAX_RECOMMENDED = 6;
/** 契约 `RecommendedAgent.name/roleLabel` 与 `RecommendedCapability.name` 的上限：更长的名字快照时截断，
 *  否则一个超长名字会让整份配置保存 400（#4680 在 v1 里修过一次）。 */
export const SNAPSHOT_NAME_MAX = 60;
// Zod limits UTF-16 code units. Do not leave a high surrogate at the truncation boundary.
export const clampSnapshot = (s: string): string => {
  const prefix = s.slice(0, SNAPSHOT_NAME_MAX);
  const last = prefix.charCodeAt(prefix.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? prefix.slice(0, -1) : prefix;
};

type Catalog<T> = { status: "idle" } | { status: "loading" } | { status: "error" } | { status: "ready"; items: readonly T[] };

function useCatalog<T>(open: boolean, load: () => Promise<readonly T[]>) {
  const [attempt, setAttempt] = React.useState(0);
  const [state, setState] = React.useState<Catalog<T>>({ status: "idle" });
  const loadRef = React.useRef(load);
  loadRef.current = load;
  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setState({ status: "loading" });
    loadRef.current()
      .then((items) => { if (!cancelled) setState({ status: "ready", items }); })
      .catch(() => { if (!cancelled) setState({ status: "error" }); });
    return () => { cancelled = true; };
  }, [open, attempt]);
  return { catalog: state, retry: () => setAttempt((value) => value + 1) };
}

function PickerShell<T extends { name: string; roleLabel?: string | null }>({
  catalog, emptyHint, render, retry, onClose, trigger, label,
}: {
  catalog: Catalog<T>; retry: () => void; onClose: () => void; emptyHint: React.ReactNode;
  trigger: React.RefObject<HTMLButtonElement>; label: string;
  render: (items: readonly T[]) => React.ReactNode;
}) {
  const { t } = useI18n();
  const [query, setQuery] = React.useState("");
  const input = React.useRef<HTMLInputElement>(null);
  const results = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (catalog.status === "ready" && document.activeElement === trigger.current) input.current?.focus();
  }, [catalog.status, trigger]);
  const normalize = (text: string) => text.normalize("NFKC").trim().toLowerCase();
  const term = normalize(query);
  const items = catalog.status === "ready"
    ? catalog.items.filter(item => normalize(item.name + " " + (item.roleLabel ?? "")).includes(term)) : [];
  function close() {
    onClose();
    if (trigger.current?.disabled) trigger.current.closest("section")?.querySelector<HTMLElement>("li button:not(:disabled)")?.focus();
    else trigger.current?.focus();
  }
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-card border border-border-subtle bg-card p-3" data-testid="home-config-picker"
      onKeyDown={event => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        if (query) { setQuery(""); input.current?.focus(); }
        else close();
      }}>
      {catalog.status === "loading" ? <p role="status" className="text-11 text-muted-foreground">{t("homeConfig.catalogLoading")}</p> : null}
      {catalog.status === "error" && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-11 text-destructive">{t("homeConfig.catalogFailed")}</p>
          <Button type="button" variant="outline" size="sm" onClick={retry}>{t("state.retry")}</Button>
        </div>
      )}
      {catalog.status === "ready" && catalog.items.length === 0 ? <p className="text-11 text-muted-foreground">{emptyHint}</p> : null}
      {catalog.status === "ready" && catalog.items.length > 0 && <>
        <div className="flex items-center gap-2">
          <Input aria-label={label} placeholder={label} ref={input} type="search" value={query}
            data-testid="home-config-candidate-search" autoComplete="off"
            onChange={event => { setQuery(event.target.value); if (results.current) results.current.scrollTop = 0; }}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === "Enter" || event.key === "ArrowDown") {
                event.preventDefault();
                if (!items.length) return;
                const candidates = results.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
                if (event.key === "Enter" && candidates?.length === 1) candidates[0]?.click();
                else candidates?.[0]?.focus();
              }
            }} />
          <span role="status" className="shrink-0 text-12 tabular-nums text-muted-foreground">{items.length} / {catalog.items.length}</span>
        </div>
        <div ref={results} className="max-h-56 overflow-y-auto overscroll-contain p-1">
          {items.length ? render(items) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p role="status" className="text-12 text-muted-foreground">{t("homeConfig.noMatches")}</p>
              <Button type="button" variant="outline" size="sm" onClick={() => { setQuery(""); input.current?.focus(); }}>
                {t("homeConfig.clearFilter")}
              </Button>
            </div>
          )}
        </div>
      </>}
      <Button type="button" variant="ghost" size="sm" className="self-end" onClick={close}>{t("common.close")}</Button>
    </div>
  );
}

function MoveButtons<T>({ index, name, items, onChange }: {
  index: number; name: string; items: readonly T[]; onChange: (ordered: T[]) => void;
}) {
  const { t } = useI18n();
  const up = React.useRef<HTMLButtonElement>(null);
  const down = React.useRef<HTMLButtonElement>(null);
  const direction = React.useRef(0);
  React.useEffect(() => {
    if (!direction.current) return;
    const preferUp = direction.current < 0 ? index > 0 : index === items.length - 1;
    (preferUp ? up : down).current?.focus();
    direction.current = 0;
  }, [index, items.length]);
  function move(delta: number) {
    direction.current = delta;
    const ordered = [...items];
    const next = index + delta;
    [ordered[index], ordered[next]] = [ordered[next]!, ordered[index]!];
    onChange(ordered);
  }
  return <div className="flex shrink-0 flex-col sm:flex-row">
    <Button type="button" variant="ghost" size="icon" aria-label={t("homeConfig.moveUp", { name })}
      ref={up} title={t("homeConfig.moveUp", { name })} disabled={!index} onClick={() => move(-1)}>
      <ArrowUp aria-hidden className="size-4" />
    </Button>
    <Button type="button" variant="ghost" size="icon" aria-label={t("homeConfig.moveDown", { name })}
      ref={down} title={t("homeConfig.moveDown", { name })} disabled={index === items.length - 1} onClick={() => move(1)}>
      <ArrowDown aria-hidden className="size-4" />
    </Button>
  </div>;
}

const CHIP =
  "min-h-9 max-w-full break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-control border border-border-subtle bg-panel px-2 py-1 text-11 text-card-foreground transition-colors duration-fast hover:bg-muted disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-foreground";

/** 推荐数字人（最多 6 个，带头像）。候选来自成员可读的 Agent 目录（只含已发布、对你可见的）。 */
export function RecommendedAgentsSection({ form, onChange }: Props) {
  const { t } = useI18n();
  const trigger = React.useRef<HTMLButtonElement>(null);
  const [open, setOpen] = React.useState(false);
  const { catalog, retry } = useCatalog<AgentDirectoryCard>(open, () => listAgentDirectory());
  const picked = new Set(form.recommendedAgents.map((a) => a.agentId));
  const atMax = form.recommendedAgents.length >= MAX_RECOMMENDED;

  const add = (c: AgentDirectoryCard) => {
    if (atMax || picked.has(c.agentId)) return;
    const next: RecommendedAgent = { agentId: c.agentId, name: clampSnapshot(c.name), roleLabel: c.roleLabel ? clampSnapshot(c.roleLabel) : null, avatarKey: c.avatar?.key ? clampSnapshot(c.avatar.key) : null, note: null };
    onChange({ ...form, recommendedAgents: [...form.recommendedAgents, next] });
  };
  const remove = (id: string) => onChange({ ...form, recommendedAgents: form.recommendedAgents.filter((a) => a.agentId !== id) });
  const setNote = (id: string, note: string) =>
    onChange({ ...form, recommendedAgents: form.recommendedAgents.map((a) => (a.agentId === id ? { ...a, note: note.length > 0 ? note : null } : a)) });

  return (
    <section className={SECTION} data-testid="home-config-agents">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-13 font-semibold text-card-foreground">{t("homeConfig.agentsTitle")}</h2>
        <span role="status" className="mr-auto text-12 tabular-nums text-muted-foreground">
          {t("homeConfig.selected", { count: form.recommendedAgents.length, max: MAX_RECOMMENDED })}
        </span>
        <Button type="button" size="sm" variant="outline" ref={trigger} aria-expanded={open} disabled={atMax} onClick={() => setOpen((v) => !v)} data-testid="home-config-add-agent">
          <Plus aria-hidden className="h-3.5 w-3.5" />{t("homeConfig.addAgent")}
        </Button>
      </div>
      {form.recommendedAgents.length === 0 ? <p className="text-11 text-muted-foreground">{t("homeConfig.agentsEmpty")}</p> : (
        <ul className="flex flex-col gap-2">
          {form.recommendedAgents.map((a, index) => (
            <li key={a.agentId} className="flex items-start gap-2 rounded-card border border-border-subtle bg-card p-2.5" data-testid={`home-config-agent-${a.agentId}`}>
              <Avatar initials={initialsOf(a.name)} avatarKey={a.avatarKey} tone="ai" size="lg" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="break-words text-12 font-medium text-card-foreground">{a.name}{a.roleLabel ? <span className="ml-1.5 text-11 font-normal text-muted-foreground">{a.roleLabel}</span> : null}</span>
                <Input aria-label={`${a.name} · ${t("homeConfig.agentNote")}`} value={a.note ?? ""} placeholder={t("homeConfig.agentNote")} maxLength={80} onChange={(e) => setNote(a.agentId, e.target.value)} data-testid={`home-config-agent-note-${a.agentId}`} />
              </div>
              <MoveButtons items={form.recommendedAgents} index={index} name={a.name}
                onChange={ordered => onChange({ ...form, recommendedAgents: ordered })} />
              <Button type="button" size="icon" variant="ghost" aria-label={t("homeConfig.removeName", { name: a.name })} onClick={() => remove(a.agentId)} data-testid={`home-config-agent-remove-${a.agentId}`}>
                <X aria-hidden className="h-3.5 w-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {open ? (
        <>
        <Link href="/org-admin/agent?screen=public" target="_blank" rel="noopener noreferrer" className="text-12 underline text-muted-foreground">{t("homeConfig.agentDirectory")}</Link>
        <PickerShell
          trigger={trigger} label={t("homeConfig.findAgents")}
          catalog={catalog}
          retry={retry}
          onClose={() => setOpen(false)}
          emptyHint={t("homeConfig.agentsCatalogEmpty")}
          render={(items) => (
            <div className="flex flex-wrap gap-1.5">
              {items.map((c) => (
                <button key={c.agentId} type="button" disabled={picked.has(c.agentId) || atMax} onClick={() => add(c)} data-testid={`home-config-picker-agent-${c.agentId}`} className={CHIP}>
                  {picked.has(c.agentId) ? t("homeConfig.addedName", { name: c.name }) : c.name}
                </button>
              ))}
            </div>
          )}
        />
        </>
      ) : null}
    </section>
  );
}

/** 组织推荐 Skill（最多 6 个）。首页点击会新建对话并自动加载该 Skill。 */
export function RecommendedSkillsSection({ orgId, form, onChange }: Props & { orgId: string }) {
  const { t } = useI18n();
  const trigger = React.useRef<HTMLButtonElement>(null);
  const [open, setOpen] = React.useState(false);
  const { catalog, retry } = useCatalog<SkillListItem>(open, async () => (await listSkills(orgId)).filter((s) => s.status === "已启用"));
  const key = (c: RecommendedCapability) => `${c.kind}-${c.refId}`;
  const picked = new Set(form.recommendedCapabilities.map(key));
  const atMax = form.recommendedCapabilities.length >= MAX_RECOMMENDED;

  const add = (s: SkillListItem) => {
    if (atMax || picked.has(`skill-${s.skillId}`)) return;
    onChange({ ...form, recommendedCapabilities: [...form.recommendedCapabilities, { kind: "skill", refId: s.skillId, name: clampSnapshot(s.name), note: null }] });
  };
  const remove = (c: RecommendedCapability) => onChange({ ...form, recommendedCapabilities: form.recommendedCapabilities.filter((x) => key(x) !== key(c)) });
  const setNote = (c: RecommendedCapability, note: string) =>
    onChange({ ...form, recommendedCapabilities: form.recommendedCapabilities.map((x) => (key(x) === key(c) ? { ...x, note: note.length > 0 ? note : null } : x)) });

  return (
    <section className={SECTION} data-testid="home-config-skills">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-13 font-semibold text-card-foreground">{t("homeConfig.skillsTitle")}</h2>
        <span role="status" className="mr-auto text-12 tabular-nums text-muted-foreground">
          {t("homeConfig.selected", { count: form.recommendedCapabilities.length, max: MAX_RECOMMENDED })}
        </span>
        <Button type="button" size="sm" variant="outline" ref={trigger} aria-expanded={open} disabled={atMax} onClick={() => setOpen((v) => !v)} data-testid="home-config-add-recommendation">
          <Plus aria-hidden className="h-3.5 w-3.5" />{t("homeConfig.addSkill")}
        </Button>
      </div>
      <p className="text-11 text-muted-foreground">{t("homeConfig.skillsHelp")}</p>
      {form.recommendedCapabilities.length === 0 ? <p className="text-11 text-muted-foreground">{t("homeConfig.skillsEmpty")}</p> : (
        <ul className="flex flex-col gap-2">
          {form.recommendedCapabilities.map((c, index) => (
            <li key={key(c)} className="flex items-start gap-2 rounded-card border border-border-subtle bg-card p-2.5" data-testid={`home-config-recommendation-${c.kind}-${c.refId}`}>
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-control bg-ai-tint text-ai">
                {c.kind === "agent" ? <Bot aria-hidden className="h-3.5 w-3.5" /> : <Sparkles aria-hidden className="h-3.5 w-3.5" />}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="break-words text-12 font-medium text-card-foreground">{c.name}</span>
                <Input aria-label={`${c.name} · ${t("homeConfig.skillNote")}`} value={c.note ?? ""} placeholder={t("homeConfig.skillNote")} maxLength={80} onChange={(e) => setNote(c, e.target.value)} data-testid={`home-config-recommendation-note-${c.kind}-${c.refId}`} />
              </div>
              <MoveButtons items={form.recommendedCapabilities} index={index} name={c.name}
                onChange={ordered => onChange({ ...form, recommendedCapabilities: ordered })} />
              <Button type="button" size="icon" variant="ghost" aria-label={t("homeConfig.removeName", { name: c.name })} onClick={() => remove(c)} data-testid={`home-config-remove-${c.kind}-${c.refId}`}>
                <X aria-hidden className="h-3.5 w-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {open ? (
        <PickerShell
          trigger={trigger} label={t("homeConfig.findSkills")}
          catalog={catalog}
          retry={retry}
          onClose={() => setOpen(false)}
          emptyHint={<>{t("homeConfig.skillsCatalogEmpty")}{" "}
            <Link href="/org-admin/skill?screen=public" target="_blank" rel="noopener noreferrer" className="text-12 underline">
              {t("homeConfig.skillDirectory")}
            </Link>
          </>}
          render={(items) => (
            <div className="flex flex-wrap gap-1.5">
              {items.map((s) => (
                <button key={s.skillId} type="button" disabled={picked.has(`skill-${s.skillId}`) || atMax} onClick={() => add(s)} data-testid={`home-config-picker-skill-${s.skillId}`} className={CHIP}>
                  {picked.has(`skill-${s.skillId}`) ? t("homeConfig.addedName", { name: s.name }) : s.name}
                </button>
              ))}
            </div>
          )}
        />
      ) : null}
    </section>
  );
}
