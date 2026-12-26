"use client";

import * as React from "react";
import { ApiError, apiRequest } from "@/lib/api-client";
import { AidtCover, operations } from "@repo/contracts/aidt-groups";
import { RotateCcw, Sparkles, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useIsLocalEdition } from "@/lib/edition";
import { fileToImageSrc } from "@/lib/prototype-image-upload";
import { cn } from "@/lib/utils";
import formStyles from "./aidt-group-form.module.css";

type Cover = { name: string; value: string; variant?: "project" | "group" };

// Keep the Studio lobby palette and the existing group number treatment.
const colors = [
  ["#4f46e5", "#6366f1"], ["#2563eb", "#60a5fa"], ["#16a34a", "#22c55e"],
  ["#ea580c", "#f59e0b"], ["#e11d48", "#f97316"], ["#991b1b", "#dc2626"],
] as const;

function coverHash(seed: string) {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
  return hash >>> 0;
}

// Default project artwork is reproducible offline, including in the creation preview.
const landscapes = [
  ["#f5e9de", "#d77551", "#bd7656", "#934934", "#532f31"],
  ["#f4efdf", "#eeaa55", "#99aa7d", "#4a8070", "#184c49"],
  ["#f3ecf4", "#e79983", "#a7a0c7", "#766893", "#403758"],
  ["#e9f0f4", "#f39a6d", "#8eafc5", "#4c7b98", "#203f60"],
] as const;

function ProjectLandscape({ hash, className }: { hash: number; className: string }) {
  const [sky, sun, far, mid, near] = landscapes[hash % landscapes.length]!;
  const horizon = 150 + (hash >>> 6) % 72;
  return <svg viewBox="0 0 640 360" aria-hidden="true" className={className}>
    <rect width="640" height="360" fill={sky} />
    <g transform={hash & 4096 ? "translate(640 0) scale(-1 1)" : undefined}>
      <circle cx={350 + (hash >>> 9) % 150} cy="106" r="58" fill={sun} />
      <path d="M0 156 Q70 93 122 117 T243 146 Q298 104 352 145 T510 141 Q570 91 640 116 V360 H0Z" fill={far} opacity=".34" />
      <path d={`M0 100 C96 108 167 232 332 ${horizon} S531 113 640 174 V360 H0Z`} fill={far} />
      <path d="M0 249 C125 207 222 304 407 222 S549 169 640 155 V360 H0Z" fill={mid} />
      <path d="M0 180 C190 189 215 291 395 290 S565 274 640 307 V360 H0Z" fill={near} />
      <g stroke={sky} strokeWidth="1.5" opacity=".45" fill="none">
        {Array.from({ length: 12 }, (_, i) => <path key={i} transform={`translate(0 ${i * 12})`}
          d="M-5 194 C178 199 198 303 395 303 S560 289 645 322" />)}
      </g>
      <path d="M173 76q8 -1 12 6q4 -9 13 -10 M216 58q6 0 9 5q2 -6 9 -8 M224 93q5 -1 7 3q3 -5 8 -6"
        stroke={near} strokeWidth="2.8" strokeLinecap="round" fill="none" />
    </g>
  </svg>;
}

export function AidtCoverPreview({ name, value, variant, mine, seed, className }: Cover & {
  mine?: boolean; seed?: string; className?: string;
}) {
  const [failed, setFailed] = React.useState<string | null>(null);
  const style = cn("block aspect-video w-full object-cover", className);
  if (value && value !== failed && AidtCover.safeParse(value).success) {
    // eslint-disable-next-line @next/next/no-img-element -- bounded, embedded JPEG thumbnail
    return <img className={style} alt="" src={value} loading="lazy" onError={() => setFailed(value)} />;
  }
  const title = name.trim();
  const hash = coverHash(seed ?? title);
  if (variant === "project") return <ProjectLandscape hash={hash} className={style} />;
  const [from, to] = mine ? colors[5] : colors[hash % colors.length]!;
  const ordinal = title.match(/^第\s*([一二三四五六七八九十百零〇两0-9]{1,3})\s*组/u)?.[1]
    ?? title.match(/^Group\s+(\d{1,3})\b/i)?.[1];
  return <svg viewBox="0 0 640 360" fill="white" aria-hidden="true" className={style}
    style={{ background: `linear-gradient(to bottom right, ${from}, ${to})` }}>
    <polygon points="498,-30 602,30 602,150 498,210 394,150 394,30" opacity=".12" />
    <polygon points="560,180 629,220 629,300 560,340 491,300 491,220" opacity=".1" />
    <polygon points="99,210 177,255 177,345 99,390 21,345 21,255" opacity=".08" />
    <polygon points="330,-6 370,17 370,63 330,86 290,63 290,17" opacity=".1" />
    <text x="54" y="226" fontSize={ordinal?.length === 3 ? 118 : 150} fontWeight="800" opacity=".92">
      {ordinal ?? Array.from(title)[0] ?? "+"}
    </text>
  </svg>;
}

function usesWorkspaceImages(local: boolean) {
  return !local && process.env.NEXT_PUBLIC_AIDT_EXTERNAL_ENGINE !== "1";
}

async function generate(name: string, local: boolean, signal: AbortSignal, tags?: readonly string[]): Promise<Blob | string> {
  if (usesWorkspaceImages(local)) {
    const op = operations.cover;
    const result = await apiRequest<unknown>(op.path, { method: op.method, signal, body: { name } });
    return op.out.parse(result).dataUrl;
  }
  // Only use the name and explicit tags. Never forward members, files or tokens.
  const topic = tags?.length ? `${name} · ${tags.join(", ")}` : name;
  const prompt = `Editorial illustration for “${topic}”, landscape cover, centered subject, vivid colors, no text or logos.`;
  const result = await fetch(local ? "/_core/models/image/generate" : "/_aidt/api/image/test", {
    method: "POST", signal, redirect: "error", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(local
      ? { prompt, policyPreset: "local-only" }
      : { projectName: name, ...(tags?.length && { projectTags: tags }), prompt, steps: 4, width: 640, height: 384 }),
  });
  if (!result.ok) throw new Error("COVER_UNAVAILABLE");
  const image = await result.json();
  if (image?.ok !== true || image.isBlack) throw new Error("COVER_UNAVAILABLE");
  if (local && image.target === "local" && typeof image.imageUrl === "string" &&
      /^\/_core\/generated-images\/[a-zA-Z0-9_-]+\.png$/.test(image.imageUrl)) {
    const response = await fetch(image.imageUrl, { signal, redirect: "error" });
    if (response.ok) return response.blob();
  }
  // A separately configured Studio engine returns its original raster for local compression.
  if (!local && typeof image.dataUrl === "string" && image.dataUrl.length <= 28_000_000) {
    const match = /^data:(image\/(?:png|jpeg|webp));base64,([a-zA-Z0-9+/]+={0,2})$/.exec(image.dataUrl);
    if (match) return new Blob([Uint8Array.from(atob(match[2]!), c => c.charCodeAt(0))], { type: match[1] });
  }
  throw new Error("COVER_UNAVAILABLE");
}

export function AidtCoverPicker({ name, value, variant, onChange, disabled, en, onBusy, tags, mine }: Cover & {
  tags?: readonly string[];
  mine?: boolean;
  onChange: (dataUrl: string) => void; disabled: boolean; en: boolean; onBusy: (busy: boolean) => void;
}) {
  const local = useIsLocalEdition();
  const group = variant === "group";
  const input = React.useRef<HTMLInputElement>(null);
  const active = React.useRef<AbortController | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  React.useEffect(() => () => active.current?.abort(), []);

  async function prepare(file?: File) {
    if (disabled || active.current) return;
    const title = name.trim();
    if (!file && !title) {
      setError(en ? "Enter a name first." : "请先填写名称。");
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setError("");
    setBusy(true);
    onBusy(true);
    const timer = window.setTimeout(() => {
      if (controller.signal.aborted) return;
      controller.abort();
      setError(en ? "Cover preparation timed out. Try again or use the default cover." : "封面处理超时，请重试或使用默认封面。");
    }, 300_000);
    try {
      const image = file ?? await generate(title, local, controller.signal, tags);
      if (typeof image !== "string" && (!/^image\/(?:png|jpeg|webp)$/i.test(image.type) || !image.size || image.size > 20 * 1024 * 1024)) {
        throw new Error("INVALID_COVER");
      }
      const thumbnail = typeof image === "string" ? image : AidtCover.parse(await fileToImageSrc(image));
      if (!controller.signal.aborted) onChange(thumbnail);
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause instanceof ApiError) {
        if (cause.status === 402) return setError(en ? "Not enough credits to generate a cover." : "可用额度不足，暂时无法生成封面。");
        if (cause.status === 401) return setError(en ? "Sign in again to generate a cover." : "请重新登录后生成封面。");
        if (cause.status === 403) return setError(en ? "Image generation is not available in this workspace." : "当前工作区不允许生成图片。");
        if (cause.status === 503) return setError(en ? "Image service unavailable. Check the model and billing settings."
          : "图片服务暂不可用，请联系管理员检查图片模型和计费配置。");
      }
      setError(file
        ? en ? "Choose a valid JPG, PNG or WebP up to 20 MB." : "请选择不超过 20 MB 的有效 JPG、PNG 或 WebP 图片。"
        : local
          ? en ? "Check your local image model and drawing runtime in Models." : "请在模型管理中检查本地图片模型及绘图运行时。"
          : en ? "No image was generated. Upload an image or use the default cover." : "未能生成封面，请上传图片或使用默认封面。");
    } finally {
      window.clearTimeout(timer);
      active.current = null;
      setBusy(false);
      onBusy(false);
    }
  }

  return <div className={group ? formStyles.cover : "space-y-2"} aria-busy={busy}>
    <AidtCoverPreview name={name} value={value} variant={variant} mine={mine} className={group ? formStyles.preview : "max-w-sm rounded-card"} />
    <div className={group ? formStyles.tools : "space-y-2"}>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="primary" disabled={disabled || busy} onClick={() => void prepare()}>
          {!group && <Sparkles aria-hidden className="mr-1 h-3.5 w-3.5" />}{en ? "Generate with AI" : "AI 生成封面"}
        </Button>
        <Button type="button" size="sm" variant={group ? "ghost" : "outline"} disabled={disabled || busy} onClick={() => input.current?.click()}>
          {!group && <Upload aria-hidden className="mr-1 h-3.5 w-3.5" />}{en ? "Upload image" : "上传图片"}
        </Button>
        <input ref={input} type="file" hidden aria-label={en ? "Cover image" : "封面图片"} accept="image/jpeg,image/png,image/webp"
          disabled={disabled || busy} onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void prepare(file);
          }} />
        <Button type="button" size="sm" variant="ghost" disabled={disabled || busy || !value} onClick={() => { setError(""); onChange(""); }}>
          {!group && <RotateCcw aria-hidden className="mr-1 h-3.5 w-3.5" />}{en ? "Default cover" : "默认封面"}
        </Button>
      </div>
      {busy ? <div role="status" className="flex items-center gap-2 text-12">
        {en ? "Preparing cover…" : "正在准备封面…"}
        <Button type="button" variant="ghost" size="xs" onClick={() => active.current?.abort()}>{en ? "Cancel" : "取消处理"}</Button>
      </div> : <p className="text-12 text-muted-foreground">{usesWorkspaceImages(local)
        ? en ? "Only the name is sent to the workspace image service." : "生成时仅发送名称给工作区图片服务。"
        : group
        ? local ? en ? "AI uses the name and tags on this device." : "AI 根据名称和标签在本机生成封面。"
          : en ? "The configured engine uses the group name and tags." : "独立引擎根据小组名称和标签生成封面。"
        : local ? en ? "AI uses the name on this device." : "AI 根据名称在本机生成封面。"
          : en ? "The configured engine uses the name." : "独立引擎根据名称生成封面。"}</p>}
      {error && <p role="alert" className="text-12 text-destructive">{error}</p>}
    </div>
  </div>;
}
