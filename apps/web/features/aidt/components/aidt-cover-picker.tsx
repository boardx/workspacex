"use client";

import * as React from "react";
import { ApiError, apiRequest } from "@/lib/api-client";
import { AidtCover, operations } from "@repo/contracts/aidt-groups";
import { RotateCcw, Sparkles, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useIsLocalEdition } from "@/lib/edition";
import { fileToImageSrc } from "@/lib/prototype-image-upload";
import { cn } from "@/lib/utils";
import { groupCoverArtwork, hashString, projectLandscape } from "../../../../aidt-studio/web/localProjectArtwork";
import { createTitleCover } from "../../../../aidt-studio/web/localTitleCover";
import formStyles from "./aidt-group-form.module.css";

type Cover = { name: string; value: string; variant?: "project" | "group" };
const coverLimitMB = 20;

function ProjectLandscape({ hash, className }: { hash: number; className: string }) {
  const { sky, transform, sun, hills, waves, birds } = projectLandscape(hash);
  return <svg viewBox="0 0 640 360" aria-hidden="true" className={className}>
    <rect width="640" height="360" fill={sky} />
    <g transform={transform}>
      <circle {...sun} />
      {hills.map(hill => <path key={hill.d} {...hill} />)}
      <g stroke={sky} strokeWidth="1.5" opacity=".45" fill="none">
        {waves.map(wave => <path key={wave.transform} {...wave} />)}
      </g>
      <path {...birds} strokeWidth="2.8" strokeLinecap="round" fill="none" />
    </g>
  </svg>;
}

export function AidtCoverPreview({ name, value, variant, className }: Cover & {
  className?: string;
}) {
  const [failed, setFailed] = React.useState<string | null>(null);
  const style = cn("block aspect-video w-full object-cover", className);
  if (value && value !== failed && AidtCover.safeParse(value).success) {
    // eslint-disable-next-line @next/next/no-img-element -- bounded, embedded JPEG thumbnail
    return <img className={style} alt="" src={value} loading="lazy" onError={() => setFailed(value)} />;
  }
  const title = name.trim();
  if (variant === "project") return <ProjectLandscape hash={hashString(title)} className={style} />;
  const { colors: [from, to], glyph, size, shapes } = groupCoverArtwork(title, title);
  return <svg viewBox="0 0 640 360" fill="white" aria-hidden="true" className={style}
    style={{ background: `linear-gradient(to bottom right, ${from}, ${to})` }}>
    {shapes.map(shape => <polygon key={shape.points} {...shape} />)}
    <text x="54" y="226" fontSize={size} fontWeight="800" opacity=".92">
      {glyph}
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

function serviceError(code: string | null, en: boolean) {
  switch (code) {
    case "AIDT_IMAGE_TARIFF_MISSING":
      return en ? "Ask a platform administrator to activate pricing for this image model."
        : "当前图片模型尚未定价，请联系平台管理员启用生图费率。";
    case "AIDT_IMAGE_QUOTA_UNSUPPORTED":
      return en ? "The current quota policy does not support AI covers."
        : "当前额度策略暂不支持 AI 生成封面。";
    case "CREDIT_ACCOUNTING_UNAVAILABLE":
      return en ? "Image billing is unavailable. Ask an administrator to check image pricing and metering."
        : "生图计费服务暂不可用，请联系管理员检查生图费率和计量服务。";
    case "AIDT_IMAGE_NOT_CONFIGURED":
      return en ? "Ask an administrator to configure an image model." : "尚未配置可用的图片模型，请联系管理员。";
    case "AIDT_GROUP_MODEL_UNAVAILABLE":
      return en ? "The image service could not deliver a cover." : "图片服务未能返回可用的封面。";
    case "AIDT_GROUP_UNAVAILABLE":
      return en ? "The project service is temporarily unavailable." : "项目服务暂不可用，请稍后再试。";
    default:
      return en ? "The cover service is temporarily unavailable." : "封面服务暂不可用，请稍后再试。";
  }
}

export function AidtCoverPicker({ name, value, variant, onChange, disabled, en, onBusy, tags }: Cover & {
  tags?: readonly string[];
  onChange: (dataUrl: string) => void; disabled: boolean; en: boolean; onBusy: (busy: boolean) => void;
}) {
  const local = useIsLocalEdition();
  const group = variant === "group";
  const input = React.useRef<HTMLInputElement>(null);
  const active = React.useRef<AbortController | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [offerTitle, setOfferTitle] = React.useState(false);
  React.useEffect(() => () => active.current?.abort(), []);

  function useTitle() {
    if (disabled || active.current || !name.trim()) return;
    let cover: string;
    try {
      cover = createTitleCover(name.trim(), group ? "group" : "project");
    } catch {
      setError(en ? "Could not create a title cover. Try again or upload an image." : "文字封面制作失败，请重试或上传图片。");
      return;
    }
    setError("");
    setOfferTitle(false);
    onChange(cover);
  }

  async function prepare(file?: File) {
    if (disabled || active.current) return;
    setOfferTitle(false);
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
      setOfferTitle(!file);
      setError(en ? "Cover preparation timed out. Try again or use the default cover." : "封面处理超时，请重试或使用默认封面。");
    }, 300_000);
    try {
      const image = file ?? await generate(title, local, controller.signal, tags);
      if (typeof image !== "string" && (!/^image\/(?:png|jpeg|webp)$/i.test(image.type) || !image.size || image.size > coverLimitMB * 1024 * 1024)) {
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
        if (cause.status >= 500) {
          setOfferTitle(true);
          return setError(serviceError(cause.reasonCode, en));
        }
      }
      setOfferTitle(!file && !(cause instanceof ApiError));
      setError(file
        ? en ? `Choose a valid JPG, PNG or WebP up to ${coverLimitMB} MB.` : `请选择不超过 ${coverLimitMB} MB 的有效 JPG、PNG 或 WebP 图片。`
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
    <AidtCoverPreview name={name.trim() || (group ? en ? "New group" : "新建小组" : en ? "New project" : "新建项目")}
      value={value} variant={variant} className={group ? formStyles.preview : "max-w-sm rounded-card"} />
    <div className={group ? formStyles.tools : "space-y-2"}>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="primary" disabled={disabled || busy || !name.trim()} onClick={() => void prepare()}>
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
        <Button type="button" size="sm" variant="ghost" disabled={disabled || busy || !value} onClick={() => { setError(""); setOfferTitle(false); onChange(""); }}>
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
      {!busy && !error && <p className="text-12 text-muted-foreground">
        {en ? `Upload JPG, PNG or WebP up to ${coverLimitMB} MB.` : `支持上传 JPG、PNG 或 WebP 图片，最大 ${coverLimitMB} MB。`}
      </p>}
      {error && <p role="alert" className="text-12 text-destructive">{error}</p>}
      {offerTitle && !busy && <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" disabled={disabled || !name.trim()} onClick={useTitle}>
          {en ? "Create title cover" : "制作文字封面"}
        </Button>
        <span className="text-12 text-muted-foreground">
          {en ? "Made on this device. No AI credits used." : "在本机制作，不消耗 AI 额度。"}
        </span>
      </div>}
    </div>
  </div>;
}
