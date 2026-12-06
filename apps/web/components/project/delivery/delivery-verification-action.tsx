"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CONSULTING_PILOT_KEY, CONSULTING_VERIFICATION_KEY, ConsultingPilotScope, ConsultingVerificationScope } from "@repo/contracts/workflow-runtime";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { listAgentDirectory, type AgentDirectoryCard } from "@/lib/agent-directory";
import { listRunnableWorkflows, startWorkflowInstance } from "@/lib/workflow-runtime-api";
import { scopedWorkflowHref } from "@/lib/workflow-navigation";

const copy = {
  zh: {
    open: "运行固定版核验", pick: "选择负责核验的数字人", start: "核验原件",
    pilotOpen: "申请隔离试点", pilotStart: "提交试点审批", queue: "队列代号", sampleLimit: "样本上限",
    pilotHint: "由该固定版的评审人审批。通过后在 WorkSpaceX 开通隔离批次。",
    pilotFailed: "试点未启动。请确认 A16 固定版、队列和样本上限。",
    loading: "正在加载…", noAgents: "当前组织没有可选的数字人。",
    unavailable: "这个数字人无法运行核验，请检查工作流是否可用。",
    failed: "核验未启动。请刷新成果，确认当前固定版仍已通过评审。",
  },
  en: {
    open: "Verify pinned version", pick: "Choose a digital teammate", start: "Verify original",
    pilotOpen: "Request isolated pilot", pilotStart: "Submit for approval", queue: "Queue code", sampleLimit: "Sample limit",
    pilotHint: "The version reviewer will approve the request before WorkSpaceX opens an isolated batch.",
    pilotFailed: "The pilot did not start. Check the pinned A16, queue code and sample limit.",
    loading: "Loading…", noAgents: "No digital teammates are available.",
    unavailable: "This teammate cannot run verification. Check whether the workflow is available.",
    failed: "Verification did not start. Refresh the deliverable and check its current review status.",
  },
};

export function DeliveryVerificationAction({ scope, zh, pilot = false }: {
  scope: z.infer<typeof ConsultingVerificationScope>;
  zh: boolean;
  pilot?: boolean;
}) {
  const t = zh ? copy.zh : copy.en;
  const router = useRouter();
  const [agents, setAgents] = useState<readonly AgentDirectoryCard[] | null>(null);
  const [agentId, setAgentId] = useState("");
  const [queue, setQueue] = useState("");
  const [sampleLimit, setSampleLimit] = useState(20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function open() {
    setBusy(true);
    setError("");
    try {
      const directory = await listAgentDirectory({ locale: zh ? "zh-CN" : "en" });
      setAgents(directory);
      if (directory.length === 1) setAgentId(directory[0]!.agentId);
    } catch {
      setError(pilot ? t.pilotFailed : t.failed);
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    setBusy(true);
    setError("");
    try {
      const { items } = await listRunnableWorkflows(agentId);
      const workflow = items.find(item => item.key === (pilot ? CONSULTING_PILOT_KEY : CONSULTING_VERIFICATION_KEY));
      if (!workflow) {
        setError(t.unavailable);
        return;
      }
      const run = await startWorkflowInstance({ key: workflow.key, version: workflow.version, agentId, input: pilot ? { ...scope, queue, sampleLimit } : scope });
      router.push(scopedWorkflowHref(`/workflows/runs/${encodeURIComponent(run.instanceId)}`, scope.projectId));
    } catch {
      setError(pilot ? t.pilotFailed : t.failed);
    } finally {
      setBusy(false);
    }
  }

  const canStart = Boolean(agentId) && !busy && (!pilot || ConsultingPilotScope.safeParse({ ...scope, queue, sampleLimit }).success);
  const fieldClass = "h-8 max-w-full rounded-control border border-border bg-background px-2";
  return <div className="space-y-2 text-13">
    {agents === null && <Button size="sm" variant="outline" onClick={() => void open()} disabled={busy}>
      {busy ? t.loading : pilot ? t.pilotOpen : t.open}
    </Button>}
    {agents?.length === 0 && <p role="status">{t.noAgents}</p>}
    {pilot && agents && agents.length > 0 && <p className="text-muted-foreground">{t.pilotHint}</p>}
    {agents && agents.length > 0 && <form className="flex flex-wrap items-end gap-2"
      onSubmit={event => { event.preventDefault(); if (canStart) void start(); }}>
      <label className="flex min-w-0 flex-col gap-1">
        {t.pick}
        <select className={fieldClass}
          value={agentId} disabled={busy} onChange={event => setAgentId(event.currentTarget.value)}>
          <option value="">{t.pick}</option>
          {agents.map(agent => <option key={agent.agentId} value={agent.agentId}>{agent.name}</option>)}
        </select>
      </label>
      {pilot && <>
        <label className="flex flex-col gap-1">{t.queue}
          <input className={fieldClass} value={queue} maxLength={40} required
            onChange={event => setQueue(event.currentTarget.value)} />
        </label>
        <label className="flex flex-col gap-1">{t.sampleLimit}
          <input className={fieldClass} type="number" min={1} max={100} value={sampleLimit || ""}
            onChange={event => setSampleLimit(Number(event.currentTarget.value))} required />
        </label>
      </>}
      <Button size="sm" type="submit" disabled={!canStart}>{busy ? t.loading : pilot ? t.pilotStart : t.start}</Button>
    </form>}
    {error && <p role="alert" className="text-muted-foreground">{error}</p>}
  </div>;
}
