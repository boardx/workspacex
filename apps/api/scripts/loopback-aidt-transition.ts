import { randomUUID } from "node:crypto";
import { AidtGuideState, AidtGuideField } from "@repo/contracts/aidt-workshop/guide";
import { AIDT_TRANSITION_TOOL, AidtTransitionInput, AidtTransitionOutput } from "@repo/contracts/standard-aidt-tool";
import { NativeSessionBindingRef, NativeSessionResolved } from "@repo/contracts/native-session-binding";
import { z } from "zod";

type Message = { readonly id?: unknown; readonly content?: unknown; readonly role?: string };
type Callback = { baseUrl: string; key: string; runId: string; identity: Record<string, unknown> };
const stepInfo = z.object({ state: AidtGuideState, fields: z.array(AidtGuideField) });
export type LoopbackAidtTurn = { messages: unknown[]; reply: string };

export function aidtHistoryProbe(message: string, upstream: unknown): string | undefined {
  const marker = process.env.LOOPBACK_AIDT_PRIVATE_MARKER;
  if (!marker || message !== process.env.LOOPBACK_AIDT_HISTORY_PROBE) return;
  return JSON.stringify(upstream).includes(marker) ? "[material present]" : "[material absent]";
}

/** Controlled native model upstream. Tool execution and state changes belong to the real API. */
export async function loopbackAidtTransition(messages: readonly Message[], binding: unknown, callback: Callback | undefined): Promise<LoopbackAidtTurn | undefined> {
  const reference = NativeSessionBindingRef.safeParse(binding);
  if (!reference.success || !callback) return;
  const prefix = "wsx-turn:" + callback.runId + ":";
  const info = [...messages].reverse().find(message => typeof message.id === "string" && message.id.startsWith(prefix + "h")
    && message.role === "user" && typeof message.content === "string" && message.content.startsWith("Trusted AIDT StepInfo "));
  if (!info || typeof info.content !== "string") return;
  const headers = { "content-type":"application/json", "x-deep-agent-internal-key":callback.key };
  const { orgId, attemptId, leaseEpoch } = callback.identity;
  const resolved = await fetch(new URL("/internal/native-sessions/" + reference.data.bindingId + "/resolve", callback.baseUrl), {
    method:"POST", headers, body:JSON.stringify({orgId,attemptId,leaseEpoch,runId:callback.runId}), signal:AbortSignal.timeout(30_000),
  });
  if (!resolved.ok) throw new Error("AIDT native session resolution returned HTTP " + resolved.status);
  const policy = NativeSessionResolved.shape.interruptOn.parse((await resolved.json()).interruptOn);
  if (policy[AIDT_TRANSITION_TOOL] !== false) throw new Error("AIDT transition not installed for this native binding");
  const { state, fields } = stepInfo.parse(JSON.parse(info.content.slice(info.content.indexOf("\n") + 1)));
  const user = messages.find(message => message.id === prefix + "user");
  if (!user || typeof user.content !== "string") throw new Error("AIDT loopback requires the bound user turn");
  const text = user.content;
  const control = /^(?:请)?结束本轮[。！!]?$/u.test(text) ? "requestEnd" : text === "直接结束本轮" ? "endDirect"
    : text === "请推理补充剩余信息" ? "inferMissing" : undefined;
  const field = fields.find(item => item.id === state.currentField?.id);
  const inference = control === "inferMissing" && state.stageId === 1 ? [{fieldId:"scene",value:"可以先在课后等待接驳车的场景验证。"}] : undefined;
  // Material declarations are handled by the interview's explicit material controls.
  const material = state.stageId === 2 && /^(?:已获授权|撤回授权|原文)[：:]/u.test(text);
  const answers = !control && !material && field ? [{ fieldId: field.id, value: text }] : [];
  const args = AidtTransitionInput.parse({ expectedRevision: state.revision, expectedArtifactRevision: state.artifactRevision,
    interpreted: { intent: answers.length ? "answer" : "clarify", answers, reply: "已核对当前讨论。",
      roundAction: control, suggestions: inference } });
  const id = randomUUID();
  const response = await fetch(new URL("/internal/agent-runs/" + encodeURIComponent(callback.runId) + "/standard-aidt/invoke", callback.baseUrl), {
    method: "POST", headers,
    body: JSON.stringify({ ...callback.identity, toolName: AIDT_TRANSITION_TOOL, toolCallId: id, toolArgs: args }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error("AIDT transition returned HTTP " + response.status);
  const result = AidtTransitionOutput.parse(await response.json());
  const quotedSource = material && text.startsWith("原文：") && text.split("\n").at(-1);
  const reply = quotedSource ? "你粘贴的最后一段是：" + quotedSource
    : result.state.round?.phase === "choosing" ? "要让 AI 推理补充剩余信息，还是直接结束？"
    : result.state.round?.phase === "review" ? "请核对本轮摘要和缺失信息。" : result.state.waitingFor || result.state.currentField?.prompt || "本轮材料已就绪，请核对。";
  return {reply, messages:[{type:"human",id:user.id,content:text}, {type:"ai",content:"",tool_calls:[{id,name:AIDT_TRANSITION_TOOL,args}]},
    {type:"tool",name:AIDT_TRANSITION_TOOL,tool_call_id:id,content:JSON.stringify(result)}, {type:"ai", id:prefix+"answer",content:reply}]};
}
