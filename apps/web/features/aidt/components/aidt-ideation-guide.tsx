"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";

const prompts = {
  "S · 替换": "换掉哪一个人、工具或环节，会让这个点子更有效？",
  "C · 组合": "可以把哪两种做法结合起来？",
  "A · 借鉴": "其他场景有什么做法可以借来试？",
  "M · 调整": "改变哪个环节的时长、形式或规模会有帮助？",
  "P · 转作他用": "现有材料或成果在什么地方还能派上用场？",
  "E · 去除": "去掉哪一步或限制，用户仍然能完成任务？",
  "R · 反转或重排": "如果交换角色或改变先后顺序，会发生什么？",
};

export function AidtIdeationGuide({ hmw, ideas, onRecord }: {
  hmw: string;
  onRecord?: (idea: { title: string; description: string }) => Promise<boolean>;
  ideas: readonly { id: string; title: string }[];
}) {
  const [deadline, setDeadline] = React.useState<number | null>(null);
  const [remaining, setRemaining] = React.useState(480);
  const [sharing, setSharing] = React.useState(false);
  const [seed, setSeed] = React.useState("");
  const [dimension, setDimension] = React.useState<keyof typeof prompts>("S · 替换");
  React.useEffect(() => {
    if (deadline === null || sharing) return;
    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setRemaining(seconds);
      if (seconds === 0) setSharing(true);
    }, 250);
    return () => window.clearInterval(timer);
  }, [deadline, sharing]);

  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const selected = ideas.find(idea => idea.id === seed);
  async function record() {
    if (!onRecord || saving || title.trim().length < 2 || description.trim().length < 5) return;
    setSaving(true);
    setStatus("");
    try {
      if (await onRecord({ title: title.trim(), description: description.trim() })) {
        setTitle("");
        setDescription("");
        setStatus("点子已记录。");
        return;
      }
      setStatus("点子未保存。请核对场次容量或已有点子后重试。");
    } catch {
      setStatus("点子未保存。请重试。");
    } finally {
      setSaving(false);
    }
  }
  return <section aria-label="发散活动" className="space-y-2 rounded-container border border-border p-3">
    <p className="break-words font-medium">本轮 HMW · {hmw}</p>
    <h3 className="font-medium">第一轮 · Crazy 8s</h3>
    <p className="text-muted-foreground">每人独立画八格，每分钟换一格，每格表达一个点子。</p>
    {deadline === null && !sharing && <Button size="sm" variant="outline" onClick={() => setDeadline(Date.now() + 480_000)}>开始 Crazy 8s</Button>}
    {deadline !== null && !sharing && <p role="timer">第 {8 - Math.floor((Math.max(1, remaining) - 1) / 60)} / 8 格 · {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}</p>}
    {!sharing && <Button size="sm" variant="ghost" onClick={() => setSharing(true)}>进入分享</Button>}
    {sharing && <>
      <p>逐人分享一个速写点子，记录后选择一个作为改造起点。</p>
      <h3 className="font-medium">第二轮 · SCAMPER</h3>
      <label className="block">改造起点
        <select className="ml-2 max-w-full rounded-control border border-border bg-background p-1" value={selected?.id ?? ""} onChange={event => setSeed(event.target.value)}>
          <option value="">选择已记录的点子</option>
          {ideas.map(idea => <option key={idea.id} value={idea.id}>{idea.title}</option>)}
        </select>
      </label>
      {selected && <>
        <label className="block">改造维度
          <select className="ml-2 rounded-control border border-border bg-background p-1" value={dimension} onChange={event => setDimension(event.target.value as keyof typeof prompts)}>
            {Object.keys(prompts).map(key => <option key={key}>{key}</option>)}
          </select>
        </label>
        <p>{selected.title} · {prompts[dimension]}</p>
        <p className="text-muted-foreground">把改造后的点子记录为新候选，再与原始点子一起筛选。</p>
      </>}
      {onRecord && <div className="space-y-2">
        <label className="block">{selected ? "改造点子名称" : "速写点子名称"}
          <input className="block w-full rounded-control border border-border bg-background p-2" value={title} maxLength={120} disabled={saving} onChange={event => setTitle(event.target.value)} />
        </label>
        <label className="block">帮助谁、怎么帮
          <textarea className="block w-full rounded-control border border-border bg-background p-2" value={description} maxLength={1000} disabled={saving} onChange={event => setDescription(event.target.value)} />
        </label>
        <Button size="sm" variant="outline" disabled={saving || title.trim().length < 2 || description.trim().length < 5} onClick={() => void record()}>记录为候选</Button>
        {status && <p role="status">{status}</p>}
      </div>}
    </>}
  </section>;
}
