"use client";

import * as React from "react";
import { useParams, useSearchParams } from "next/navigation";
import { CopilotKitV2Shell } from "./copilotkit-v2-shell";
import { useCopilotKitV2AgentSelection } from "@/lib/copilotkit-v2-agent-selection";
import { useOptionalSession } from "@/components/session/session-provider";
import { OrganizationDecisionReferenceProvider } from "./organization-decision-reference";
import { seedComposerDraft } from "@/lib/chat-workbench/use-composer-draft";

/**
 * 2026-09-02 人类实测反馈第五轮——round 4（PR #2506）把 `selectedThreadId` 改成
 * "只在首次挂载时读 `initialThreadId`"，本地真浏览器复现（A→B→C 快速连点）仍然
 * 跳：最后点的是 B，随后 30 秒里高亮与地址栏在 A/B/C 之间来回换了六次。
 *
 * ## 真正的根因：`CopilotKitV2Shell` 根本活不过一次线程切换
 *
 * 此前这层壳是由 `app/chat/(v2)/page.tsx` 与 `app/chat/(v2)/[threadId]/page.tsx`
 * 各自渲染的。`[threadId]` 是动态段——Next App Router 对动态段的每一个取值维护
 * **各自独立**的一棵子树（cache node 以段值为 key），`/chat/A` → `/chat/B` 不是
 * "同一个 page 用新 params 重渲染"，而是卸载 A 那棵、挂载 B 那棵。本地实测：
 * 侧栏 `<aside>` 的 DOM 节点在每次切换后都是新节点（在旧节点上打的标记消失）。
 *
 * 于是 round 4 "只在首次挂载读 `initialThreadId`" 这句话的前提不成立——每一次
 * 软导航结算都是一次"首次挂载"，`useState(initialThreadId)` 就是在用那次（可能已
 * 过期的）结算结果重新初始化显示状态。前四轮所有修法都写在这层壳的内部，而这层壳
 * 本身每次都被扔掉重来，内部记什么都记不住：`latestIntentRef`、防抖计时器、
 * `navigationGeneration` 全部随实例一起丢失。更糟的是旧实例 `pushThreadRoute` 的
 * 4 秒兜底 `setTimeout` **并不随卸载取消**，它闭包里的 `navigationGeneration`、
 * `confirmedThreadIdRef` 是旧实例自己的、永远不会再更新，到点必然判"没成功"再
 * `router.push` 一次旧目标——这就是"停下来之后还会跳回去"的直接来源。
 *
 * ## 修法：把壳提到 `(v2)/layout.tsx` 这一层挂载
 *
 * layout 在其子段切换时**保持实例**（这正是 #2067 把 AppShell 提进 layout 的同一个
 * 机制），壳因此真的只挂载一次，round 4 的"首次挂载"前提才成立。线程 id 不再由
 * page 的 `params` 传入，而是在这里用 `useParams()` 读——它在 layout 级客户端组件
 * 里同样能看到子段 `[threadId]` 的取值，软导航结算后只是 prop 变化、不是重挂载。
 * `CopilotKitV2Shell` 自己已经保证 `initialThreadId` 的后续变化不会碰显示状态
 * （只喂 `confirmedThreadIdRef` 这一份"路由真的结算了"的信号）。
 *
 * 两个 page.tsx 因此退化为空页——路由必须存在（否则 Next 不认这条 URL），但
 * 内容由 layout 提供。
 *
 * ## `?agent=` 深链（AG04，`/agent` 目录页「开始对话」CTA）
 *
 * `agent/page.tsx` 跳到 `/chat?agent=<agentId>`，但此前没有任何代码读这个 query——
 * 地址栏带着它、CopilotKit 请求却仍不带 `selectedAgentId` header，落到 org 默认
 * agent，点击「开始对话」看起来像一个死链接（review 指出的 R3.6 缺口）。这里补上
 * 读取与一次性写入：只在挂载时、且当前还没有别的选择（`selectedAgentId === null`）
 * 才把它写进 `CopilotKitV2AgentSelectionProvider`——与 `initialAgentId` 那条「只设
 * 初值，之后用户在 picker 里换 agent 照常生效」的纪律一致，不会覆盖用户后续的手动切换。
 */
export function CopilotKitV2ShellRoute(): JSX.Element {
  const params = useParams<{ threadId?: string }>();
  const search = useSearchParams();
  const projectId = search.get("projectId");
  const raw = params?.threadId ?? search.get("thread");
  const threadId = typeof raw === "string" && raw.length > 0 ? decodeURIComponent(raw) : null;
  const agentParam = search.get("agent");
  const { selectedAgentId, setSelectedAgentId } = useCopilotKitV2AgentSelection();
  const appliedAgentParamRef = React.useRef(false);
  React.useEffect(() => {
    if (appliedAgentParamRef.current) return;
    appliedAgentParamRef.current = true;
    if (agentParam !== null && agentParam.length > 0 && selectedAgentId === null) {
      /* `useSearchParams().get()` 已经 URL-解码过一次；`agentParam` 不能再 decode 第二次
       * ——否则 agent id 里带字面 `%` 时会被错误解码（AG04 review）。 */
      setSelectedAgentId(agentParam);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在挂载时判定一次（同 initialAgentId 纪律），不随后续 query 变化重跑
  }, []);
  /* `?prefill=` / `?prompt=` / `?q=`（首页 AI 指令栏、大脑页「记录第一条记忆」、数字专家详情「在对话中发起」）：
   * 只对新对话、只写一次、不覆盖用户已有草稿。同时兼容渲染期同步写入与会话异步就绪后补写。 */
  const prefill = search.get("prefill") ?? search.get("prompt") ?? search.get("q");
  const session = useOptionalSession()?.session ?? null;
  const seededPrefillRef = React.useRef(false);
  if (!seededPrefillRef.current && prefill && threadId === null && session?.currentOrgId && session.userId) {
    seededPrefillRef.current = true;
    seedComposerDraft({ orgId: session.currentOrgId, userId: session.userId, projectId, threadId: null }, prefill.slice(0, 2000));
  }
  React.useEffect(() => {
    if (!seededPrefillRef.current && prefill && threadId === null && session?.currentOrgId && session.userId) {
      seededPrefillRef.current = true;
      seedComposerDraft({ orgId: session.currentOrgId, userId: session.userId, projectId, threadId: null }, prefill.slice(0, 2000));
    }
  }, [prefill, projectId, session?.currentOrgId, session?.userId, threadId]);
  const shell = <CopilotKitV2Shell key={projectId ?? "personal"} initialThreadId={threadId} projectId={projectId} />;
  const decisionClaim = search.get("decisionClaim");
  return (
    <OrganizationDecisionReferenceProvider
      claimId={threadId === null && !projectId ? decisionClaim : null}
      orgId={session?.currentOrgId}
      userId={session?.userId}
    >
      {shell}
    </OrganizationDecisionReferenceProvider>
  );
}
