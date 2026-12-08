"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";

type Props = {
  scene: string; behavior: string; quote: string; excerpt: string; disabled: boolean;
  save: (scene: string, behavior: string, quote?: string) => Promise<void>;
  uploadPhoto: (file: File) => Promise<void>;
  returnToRecording: () => void;
};

async function preparePhoto(file: File) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("请选择 JPG、PNG 或 WebP 照片。");
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("无法处理照片，请重试。");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) throw new Error("无法保存照片，请重试。");
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", {type: blob.type});
  } finally { image.close(); }
}

export function AidtNotesDiscovery({scene, behavior, quote, excerpt, disabled, save, uploadPhoto, returnToRecording}: Props) {
  const [edits, setEdits] = React.useState<{scene?: string; behavior?: string}>({});
  const [message, setMessage] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const context = edits.scene ?? scene;
  const action = edits.behavior ?? behavior;
  const quotes = [...new Set(excerpt.split(/[\n]+/u).map(s => s.trim()).filter(s => s.length > 0 && s.length <= 800))];
  async function run(work: () => Promise<void>, status: string) {
    setPending(true); setMessage("");
    try { await work(); setMessage(status); }
    catch (cause) { setMessage(cause instanceof Error ? cause.message : "保存失败，请重试。"); }
    finally { setPending(false); }
  }
  return <fieldset disabled={disabled || pending} className="min-w-0 space-y-3">
    <p>从访谈笔记中选出最打动人的一句受访者原话，补充当时情境、观察到的行为与现场照片，右侧人物发现卡（2–2）将同步更新。</p>
    <div className="space-y-2 rounded-lg bg-muted p-3 text-13">{quote && <p>已选原话：{quote}</p>}{quotes.length ? <><strong>1. 选择一句受访者引言</strong>{quotes.map(text => <button type="button" className="block text-left underline" key={text} onClick={() => void run(() => save(context, action, text), "原话已保存。")}>{text}</button>)}</> : !quote && <p>尚未提炼受访者原话。你可以<button type="button" className="underline" onClick={returnToRecording}>返回录音访谈</button>，或在下方对话框发送「一句原话：受访者原话内容」。</p>}</div>
    <div className="space-y-3 border-t pt-3"><strong>2. 输入当时情境与行为描述</strong>
      <label className="block text-13">当时情境（当时发生了什么）<textarea rows={2} maxLength={1700} className="mt-1 block w-full rounded-lg border bg-card p-2" value={context} placeholder="例如：傍晚 18:00，园区晚高峰与一批模型训练排期重叠…" onChange={e => setEdits({...edits, scene:e.target.value})}/></label>
      <label className="block text-13">观察到的行为（关键动作与情绪细节）<textarea rows={2} maxLength={500} className="mt-1 block w-full rounded-lg border bg-card p-2" value={action} placeholder="例如：反复在两块屏幕间核对负载曲线，迟疑后才打电话确认…" onChange={e => setEdits({...edits, behavior:e.target.value})}/></label>
      <Button type="button" variant="primary" onClick={() => void run(() => save(context, action), "已保存到人物发现卡。")}>保存到人物发现卡</Button></div>
    <div className="space-y-2 border-t pt-3"><strong>3. 上传 / 更换现场照片</strong><p className="text-13 text-muted-foreground">支持 JPG / PNG / WebP，选择后自动压缩并同步至右侧人物发现卡（2–2）。</p>
      <input aria-label="上传或更换现场照片" type="file" accept="image/jpeg,image/png,image/webp" onChange={e => { const file=e.currentTarget.files?.[0]; e.currentTarget.value=""; if(file) void run(async () => uploadPhoto(await preparePhoto(file)), "现场照片已保存。"); }}/></div>
    {message && <p role="status">{message}</p>}
  </fieldset>;
}
