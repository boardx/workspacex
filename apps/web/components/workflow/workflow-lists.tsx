"use client";
/**
 * WF08 —— 「我的运行」「待我审批」列表与「运行 Workflow」入口按钮。
 */
import { scopedWorkflowHref } from "@/lib/workflow-navigation";
import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/provider";
import {
  listMyWorkflowApprovals,
  listMyWorkflowInstances,
  listRunnableWorkflows,
  startWorkflowInstance,
  workflowErrorCode,
  type RunnableWorkflow,
  type WorkflowApprovalItem,
  type WorkflowInstanceStatus,
  type WorkflowInstanceSummary,
  type WorkflowErrorCode,
} from "@/lib/workflow-runtime-api";
import { useOptionalSession } from "@/components/session/session-provider";
import { memberLabel, useOrgMemberNames } from "@/lib/use-org-member-names";
import { formatDateTime } from "@/lib/workflow-run-meta";
import { WORKFLOW_GRANTS_HREF } from "@/lib/workflow-capability-grant-copy";
import { WorkflowApprovalDrawer } from "./workflow-approval-drawer";
import { gateDisplayTitle, workflowDisplayName } from "@/lib/workflow-display-copy";
import { workflowInstanceStatusText, describeWorkflowError } from "./workflow-copy";
import { WorkflowStartForm, requiredTriggerFields } from "./workflow-start-form";

export function WorkflowRunList(props: { readonly status?: readonly WorkflowInstanceStatus[]; readonly projectId?: string | null; readonly hrefFor?: (id: string) => string }) {
  const { locale, t } = useI18n();
  const [items, setItems] = useState<WorkflowInstanceSummary[] | null>(null);
  const [error, setError] = useState<{ code: WorkflowErrorCode | null } | null>(null);
  const key = (props.status ?? []).join(",");
  const sessionCtx = useOptionalSession();
  const memberNames = useOrgMemberNames(sessionCtx?.session?.currentOrgId ?? null);
  const canManageGrants = sessionCtx?.identity?.orgRole === "admin";
  useEffect(() => {
    let live = true;
    listMyWorkflowInstances(props.status, props.projectId)
      .then((r) => live && setItems(r.items))
      .catch((e) => live && setError({ code: workflowErrorCode(e) }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, props.projectId]);
  if (error) return <p role="alert" data-testid="workflow-run-list-error">{describeWorkflowError(error.code, locale)}</p>;
  if (items === null) return <p>{t("workflows.loading")}</p>;
  if (items.length === 0) {
    return (
      <div data-testid="workflow-run-list-empty" className="rounded-lg border border-dashed border-border px-6 py-10 text-center">
        <p className="text-13 font-medium">{t("workflows.emptyHeading")}</p>
        <p className="mt-1 text-12 text-muted-foreground">{t(props.projectId ? "workflows.projectRunsEmpty" : "workflows.emptyDescription")}</p>
        {!props.projectId && <div className="mt-4 flex justify-center gap-2">
          <a href="/agents" data-testid="workflow-run-list-empty-agents" className="rounded-md bg-primary px-3 py-1.5 text-12 font-medium text-primary-foreground">{t("workflows.startAgents")}</a>
          <a href="/chat" data-testid="workflow-run-list-empty-chat" className="rounded-md border border-border px-3 py-1.5 text-12">{t("workflows.startChat")}</a>
        </div>}
      </div>
    );
  }
  const href = props.hrefFor ?? ((id: string) => scopedWorkflowHref(`/workflows/runs/${encodeURIComponent(id)}`, props.projectId));
  return (
    <ul data-testid="workflow-run-list" className="flex flex-col gap-2">
      {items.map((i) => {
        const whenText = formatDateTime(i.updatedAt);
        return (
          <li key={i.instanceId} data-status={i.status} className="rounded-lg border border-border bg-card shadow-sm transition-colors hover:bg-muted/40">
            <a href={href(i.instanceId)} className="flex flex-col gap-1 px-4 py-3">
              <span className="flex items-center gap-3">
                <span className="flex-1 truncate text-13 font-medium">{workflowDisplayName(i.workflowKey, undefined, locale)}</span>
                <span data-testid="workflow-run-status" className={`rounded-full px-2 py-0.5 text-11 ${RUN_TONE[i.status]}`}>{workflowInstanceStatusText(i.status, locale)}</span>
                {whenText ? <time className="text-12 text-muted-foreground" dateTime={i.updatedAt}>{whenText}</time> : null}
              </span>
              {i.goal ? <span data-testid="workflow-run-goal" className="truncate text-12">{t("workflows.goal", { goal: i.goal })}</span> : null}
              <span data-testid="workflow-run-initiator" className="text-12 text-muted-foreground">
                {t("workflows.initiator", { name: memberLabel(i.initiatorUserId, sessionCtx?.session?.userId, memberNames, locale) })}
              </span>
            </a>
            {i.status === "blocked_permission" ? (
              <p data-testid="workflow-run-blocked-hint" className="px-4 pb-3 text-12 text-warning">
                {t("workflows.blockedHint")}
                {canManageGrants ? (
                  <a href={`${WORKFLOW_GRANTS_HREF}?workflow=${encodeURIComponent(i.workflowKey)}`} data-testid="workflow-run-blocked-grant-link" className="ml-1 font-medium underline underline-offset-2">{t("workflows.grantLink")}</a>
                ) : <span data-testid="workflow-run-blocked-contact-admin" className="ml-1">{t("workflows.contactAdmin")}</span>}
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

const RUN_TONE: Record<WorkflowInstanceStatus, string> = {
  running: "bg-ai-tint text-ai-tint-foreground",
  awaiting_gate_decision: "bg-warning/15 text-warning",
  blocked_permission: "bg-warning/15 text-warning",
  cancelling: "bg-muted text-muted-foreground",
  succeeded: "bg-success/15 text-success",
  failed: "bg-destructive/15 text-destructive",
  cancelled: "bg-muted text-muted-foreground",
  rejected: "bg-muted text-muted-foreground",
  needs_attention: "bg-warning/15 text-warning",
};

export function WorkflowApprovalList(props: { readonly includeDecided?: boolean; readonly projectId?: string | null }) {
  const { t } = useI18n();
  const [items, setItems] = useState<WorkflowApprovalItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let live = true;
    listMyWorkflowApprovals(props.includeDecided ?? false, props.projectId)
      .then((r) => live && setItems(r.items))
      .catch((e) => live && setError(describeWorkflowError(workflowErrorCode(e))));
    return () => { live = false; };
  }, [props.includeDecided, props.projectId, reloadKey]);
  // 裁决后以服务端为准：关抽屉并重读列表（已裁决项从「待我审批」消失）。
  const onDecided = () => {
    setOpen(null);
    setReloadKey((k) => k + 1);
  };
  if (error) return <p role="alert">{error}</p>;
  if (items === null) return <p>加载中…</p>;
  if (items.length === 0) {
    return (
      <div data-testid="workflow-run-list-empty" className="rounded-lg border border-dashed border-border px-6 py-8 text-center">
        <p className="text-13 font-medium">{props.projectId ? t("workflows.projectApprovalsEmpty") : "没有待你审批的事项。"}</p>
        <p className="mt-1 text-12 text-muted-foreground">工作流走到需要你拍板的一步（例如对外发布、写入外部系统）时，会出现在这里，并通知你。处理过的记录见下方「已处理」。</p>
      </div>
    );
  }
  return (
    <ul data-testid="workflow-approval-list">
      {items.map((i) => {
        // gateId 只在单个运行内唯一（如每个 demo-approval 运行的门都是 publish-gate-1），故以 instanceId+gateId 为键。
        const rowKey = `${i.instanceId}-${i.gate.gateId}`;
        return (
        <li key={rowKey} data-gate-id={i.gate.gateId} data-instance-id={i.instanceId}>
          <button type="button" data-testid={`workflow-approval-open-${rowKey}`} onClick={() => setOpen(rowKey)}>
            {(() => { const t = gateDisplayTitle({ stageId: i.gate.stageId, summary: i.gate.effectPreview.summary }, i.workflowKey); return `${t.stage}${t.workflow ? ` · ${t.workflow}` : ""}`; })()}
          </button>
          {open === rowKey ? (
            <WorkflowApprovalDrawer
              instanceId={i.instanceId}
              workflowKey={i.workflowKey}
              gate={i.gate}
              initiatorUserId={i.initiatorUserId}
              agentId={i.agentId}
              onDecided={onDecided}
            />
          ) : null}
        </li>
        );
      })}
    </ul>
  );
}

const DECISION_TEXT: Record<string, string> = { approved: "已同意", denied: "已拒绝" };

/** 「已处理」历史：待我审批页下方，列出我处理过的审批（只读，点进对应运行）。 */
export function WorkflowDecidedApprovalList({ projectId }: { readonly projectId?: string | null }) {
  const [items, setItems] = useState<WorkflowApprovalItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    listMyWorkflowApprovals(true, projectId)
      .then((r) => live && setItems(r.items.filter((i) => i.gate.decision !== null)))
      .catch((e) => live && setError(describeWorkflowError(workflowErrorCode(e))));
    return () => { live = false; };
  }, [projectId]);
  if (error) return <p role="alert" className="text-12 text-muted-foreground">{error}</p>;
  if (items === null) return <p className="text-12 text-muted-foreground">加载中…</p>;
  if (items.length === 0) return <p data-testid="workflow-decided-empty" className="text-12 text-muted-foreground">还没有处理过的审批。</p>;
  return (
    <ul data-testid="workflow-decided-list" className="divide-y divide-border rounded-lg border border-border">
      {items.map((i) => {
        const t = gateDisplayTitle({ stageId: i.gate.stageId, summary: i.gate.effectPreview.summary }, i.workflowKey);
        return (
          <li key={`${i.instanceId}-${i.gate.gateId}`} className="flex items-center gap-3 px-3 py-2 text-12">
            <a href={scopedWorkflowHref(`/workflows/runs/${encodeURIComponent(i.instanceId)}`, projectId)} className="flex-1 truncate transition-colors duration-base hover:underline">
              {`${t.stage}${t.workflow ? ` · ${t.workflow}` : ""}`}
            </a>
            <span className="text-muted-foreground">{DECISION_TEXT[String(i.gate.decision)] ?? "已处理"}</span>
            {i.gate.decidedAt ? <time className="text-muted-foreground" dateTime={i.gate.decidedAt}>{formatDateTime(i.gate.decidedAt)}</time> : null}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * 「运行 Workflow」入口：无运行权限（服务端不返回可运行项 / 403 / 404）时不渲染。
 * 点击展开可运行列表，用户选定一个后调契约 `startInstance` 发起运行，成功跳到运行面板。
 * 该 Workflow 的 `inputSchema` 有必填字段时先展开 trigger 表单收集输入；无必填字段则一键发起。
 */
export function WorkflowRunEntry(props: {
  readonly agentId: string;
  /** 发起成功后回调；缺省时跳转 `/workflows/runs/<instanceId>`。 */
  readonly onStarted?: (instanceId: string) => void;
}) {
  const [items, setItems] = useState<RunnableWorkflow[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formFor, setFormFor] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    listRunnableWorkflows(props.agentId)
      .then((r) => live && setItems(r.items))
      .catch(() => live && setItems([]));
    return () => { live = false; };
  }, [props.agentId]);
  if (items.length === 0) return null;
  function pick(w: RunnableWorkflow) {
    setError(null);
    if (requiredTriggerFields(w.inputSchema).length > 0) setFormFor(`${w.key}@${w.version}`);
    else void start(w, {});
  }
  async function start(w: RunnableWorkflow, input: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await startWorkflowInstance({ key: w.key, version: w.version, agentId: props.agentId, input });
      if (props.onStarted) props.onStarted(res.instanceId);
      else window.location.assign(`/workflows/runs/${encodeURIComponent(res.instanceId)}`);
    } catch (e) {
      setError(describeWorkflowError(workflowErrorCode(e)));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div data-testid="workflow-run-entry-root">
      <button type="button" data-testid="workflow-run-entry" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        运行 Workflow
      </button>
      {open ? (
        <ul data-testid="workflow-run-picker">
          {items.map((w) => {
            const id = `${w.key}@${w.version}`;
            return (
              <li key={id}>
                <button type="button" disabled={busy} data-testid={`workflow-run-start-${w.key}`} onClick={() => pick(w)}>
                  {w.title}（{id}）
                </button>
                {formFor === id ? (
                  <WorkflowStartForm
                    workflowKey={w.key}
                    fields={requiredTriggerFields(w.inputSchema)}
                    busy={busy}
                    onSubmit={(input) => void start(w, input)}
                    onCancel={() => setFormFor(null)}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {error ? <p role="alert" data-testid="workflow-run-start-error">{error}</p> : null}
    </div>
  );
}
