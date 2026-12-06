"use client";

import * as React from "react";
import { Send, Sparkles } from "lucide-react";
import { designWorkbench as C } from "@repo/contracts";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { planLocalThreeD, searchSand3D } from "@/lib/live-design-workbench";
import type { Part } from "./catalog";

export function ThreeDConversation({ name, parts, building, onBuild }: {
  name: string;
  parts: readonly Part[];
  building: boolean;
  onBuild: (plan: C.ThreeDPlan, reference: C.Sand3DResult) => Promise<boolean>;
}) {
  const [draft, setDraft] = React.useState("");
  const [turns, setTurns] = React.useState<C.ThreeDTurn[]>([]);
  const [plan, setPlan] = React.useState<C.ThreeDPlan>();
  const [results, setResults] = React.useState<C.Sand3DResult[]>([]);
  const [selected, setSelected] = React.useState(0);
  const [busy, setBusy] = React.useState<"model" | "search" | null>(null);
  const [error, setError] = React.useState("");
  const turnList = React.useRef<HTMLDivElement>(null);
  const reference = results[selected];

  React.useEffect(() => {
    turnList.current?.scrollTo({ top: turnList.current.scrollHeight });
  }, [turns]);

  async function lookup(next: C.ThreeDPlan) {
    setBusy("search");
    setError("");
    setResults([]);
    setSelected(0);
    try {
      const found = await searchSand3D(next.search);
      setResults(found.results);
      if (!found.results.length) setError("没有找到可导入的授权模型。可以继续对话，让 AI 换一组检索词。");
    } catch {
      setError("暂时无法连接 Sand3D，请重试检索。");
    } finally {
      setBusy(null);
    }
  }

  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim() || busy || building) return;
    const nextTurns = [...turns, { role: "user" as const, text: draft.trim() }].slice(-15);
    setBusy("model");
    setError("");
    try {
      const reply = await planLocalThreeD({
        name, turns: nextTurns,
        scene: parts.slice(0, 32).map((part) => ({
          id: part.id, label: part.label, engine: part.kind === "asset" ? "sand3d" : "forma",
          size: part.kind === "asset"
            ? part.asset.dimensions.map((value) => Math.min(100000, value * part.scale))
            : ["width", "height", "depth"].map((key) => Number(part.parameters[key] ?? 0)),
        })),
      });
      setDraft("");
      setTurns([...nextTurns, { role: "assistant", text: reply.message }]);
      if (reply.kind === "question") {
        setPlan(undefined);
        setResults([]);
        setBusy(null);
      } else {
        setPlan(reply.plan);
        await lookup(reply.plan);
      }
    } catch {
      setError("AI 暂时无法继续对话。你的输入已保留，可以重试。");
      setBusy(null);
    }
  }

  return (
    <section className="grid min-w-0 gap-2" aria-label="3D 原型对话" data-testid="three-d-conversation">
      <h2 className="flex items-center gap-2 text-13 font-semibold"><Sparkles aria-hidden className="size-4" /> 对话建模</h2>
      <div ref={turnList} className="grid max-h-52 gap-2 overflow-y-auto" aria-live="polite" data-testid="three-d-turns">
        {!turns.length && <p className="text-12 text-muted-foreground">描述要做的模型。AI 会根据当前场景确认用途或尺寸。</p>}
        {turns.map((turn, index) => (
          <p key={index} className={`break-words rounded-control border border-border px-2 py-1.5 text-12 ${turn.role === "user" ? "bg-muted" : "bg-card"}`}
            data-testid={`three-d-turn-${turn.role}`}>{turn.text}</p>
        ))}
      </div>
      <form className="grid gap-2" onSubmit={(event) => void send(event)}>
        <Textarea
          aria-label="描述 3D 模型" rows={3} maxLength={1200} value={draft}
          placeholder="例如：给当前底板设计一个传感器壳体"
          onChange={(event) => setDraft(event.target.value)} data-testid="three-d-chat-input"
        />
        <Button type="submit" variant="primary" size="sm" disabled={!draft.trim() || busy !== null || building} data-testid="three-d-chat-send">
          <Send aria-hidden className="size-4" />发送
        </Button>
      </form>
      {busy && <p role="status" className="text-11 text-muted-foreground">{busy === "model" ? "AI 正在整理需求…" : "正在检索 Sand3D 数据集…"}</p>}
      {error && <p role="alert" className="text-12 text-destructive">{error}</p>}
      {plan && (
        <div className="grid min-w-0 gap-2 rounded-control border border-border bg-card p-2" data-testid="three-d-plan">
          <h3 className="text-12 font-semibold">建模提示词</h3>
          <p className="break-words text-12">{plan.prompt}</p>
          <div className="text-11 text-muted-foreground">Sand3D 检索词 · {plan.search}</div>
          {results.length > 0 ? (
            <>
              <label className="grid gap-1 text-11">
                数据集参考模型
                <select
                  className="min-w-0 rounded-control border border-border bg-background p-1.5 text-12"
                  value={selected} onChange={(event) => setSelected(Number(event.target.value))} disabled={building} data-testid="three-d-dataset-result"
                >
                  {results.map((result, index) => <option key={result.assetId} value={index}>{result.title}</option>)}
                </select>
              </label>
              {reference && <a href={reference.datasetUrl} target="_blank" rel="noreferrer" className="text-11 text-muted-foreground underline">查看 Sand3D 数据集原条目</a>}
              <Button type="button" variant="primary" size="sm" disabled={building || busy !== null || !reference} data-testid="three-d-build-plan"
                onClick={() => { if (reference) void onBuild(plan, reference); }}>
                {building ? "正在用 Forma 构建…" : `生成 ${plan.variants.length} 个 Forma 方案`}
              </Button>
            </>
          ) : !busy && <Button type="button" size="sm" variant="outline" onClick={() => void lookup(plan)}>重试检索</Button>}
        </div>
      )}
    </section>
  );
}
