"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CONSULTING_VERIFICATION_KEY, ConsultingVerificationScope } from "@repo/contracts/workflow-runtime";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { listAgentDirectory, type AgentDirectoryCard } from "@/lib/agent-directory";
import { listRunnableWorkflows, startWorkflowInstance } from "@/lib/workflow-runtime-api";
import { scopedWorkflowHref } from "@/lib/workflow-navigation";

const copy = {
  zh: {
    open: "运行固定版核验", pick: "选择负责核验的数字人", start: "核验原件",
    loading: "正在加载…", noAgents: "当前组织没有可选的数字人。",
    unavailable: "这个数字人无法运行核验，请检查工作流是否可用。",
    failed: "核验未启动。请刷新成果，确认当前固定版仍已通过评审。",
  },
  en: {
    open: "Verify pinned version", pick: "Choose a digital teammate", start: "Verify original",
    loading: "Loading…", noAgents: "No digital teammates are available.",
    unavailable: "This teammate cannot run verification. Check whether the workflow is available.",
    failed: "Verification did not start. Refresh the deliverable and check its current review status.",
  },
};

export function DeliveryVerificationAction({ scope, zh }: {
  scope: z.infer<typeof ConsultingVerificationScope>;
  zh: boolean;
}) {
  const t = zh ? copy.zh : copy.en;
  const router = useRouter();
  const [agents, setAgents] = useState<readonly AgentDirectoryCard[] | null>(null);
  const [agentId, setAgentId] = useState("");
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
      setError(t.failed);
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    setBusy(true);
    setError("");
    try {
      const { items } = await listRunnableWorkflows(agentId);
      const workflow = items.find(item => item.key === CONSULTING_VERIFICATION_KEY);
      if (!workflow) {
        setError(t.unavailable);
        return;
      }
      const run = await startWorkflowInstance({ key: workflow.key, version: workflow.version, agentId, input: scope });
      router.push(scopedWorkflowHref(`/workflows/runs/${encodeURIComponent(run.instanceId)}`, scope.projectId));
    } catch {
      setError(t.failed);
    } finally {
      setBusy(false);
    }
  }

  return <div className="space-y-2 text-13">
    {agents === null && <Button size="sm" variant="outline" onClick={() => void open()} disabled={busy}>
      {busy ? t.loading : t.open}
    </Button>}
    {agents?.length === 0 && <p role="status">{t.noAgents}</p>}
    {agents && agents.length > 0 && <form className="flex flex-wrap items-end gap-2"
      onSubmit={event => { event.preventDefault(); if (agentId && !busy) void start(); }}>
      <label className="flex min-w-0 flex-col gap-1">
        {t.pick}
        <select className="h-8 max-w-full rounded-control border border-border bg-background px-2"
          value={agentId} disabled={busy} onChange={event => setAgentId(event.currentTarget.value)}>
          <option value="">{t.pick}</option>
          {agents.map(agent => <option key={agent.agentId} value={agent.agentId}>{agent.name}</option>)}
        </select>
      </label>
      <Button size="sm" type="submit" disabled={!agentId || busy}>{busy ? t.loading : t.start}</Button>
    </form>}
    {error && <p role="alert" className="text-muted-foreground">{error}</p>}
  </div>;
}
