"use client";

import * as React from "react";
import { parseVfsUriString } from "@repo/contracts/agui-state-events";
import { isAidtStoryboardType, parseAidtStoryboard } from "@repo/contracts/aidt-workshop/guide";
import { ChatHostTextActionContext } from "@/components/chat/chat-host-panel";
import { ProducedFilesCtx } from "@/components/chat/copilotkit-v2-assistant-message";
import { useOptionalSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { apiUrl } from "@/lib/api-client";
import { fileToImageSrc } from "@/lib/prototype-image-upload";
import { isAidtImagePrototypeVersion, loadAidtPrototypeImagePreview, loadAidtPrototypeSnapshot, saveAidtPrototypeImage, type AidtPrototypeVersionReference } from "../lib/aidt-prototype-versions";
import { loadAidtPrototypeSketchMaterials, loadAidtConfirmedPrototypeText, loadAidtBoundPrototypeTextSources } from "../lib/aidt-prototype-confirmed-text";
import type { AidtPrototypeTextConfirmation, AidtPrototypeTextOutputBinding } from "../lib/aidt-prototype-text-state";
import { aidtPrototypeImageBrief, aidtPrototypeImageRequest } from "../lib/aidt-prototype-image-brief";
import { aidtPrototypePreparationError } from "../lib/aidt-prototype-handoff";

import { sketchesFor, saveSketch } from "../lib/aidt-prototype-gallery";
import { PrototypeRevisionContext } from "./aidt-native-turn-context";
import { AidtTestPrototypePreview } from "./aidt-test-prototype-preview";

const scenarios = ["🎞️ Storyboard 故事板", "📱 移动应用 / App", "💻 网页 / 桌面软件", "🤝 线下服务与空间", "🎬 视频 / 分镜脚本", "📦 硬件 / 产品设计", "🧩 社区活动 / 装置"];
const visualStyles = ["✏️ 手绘线框草图", "🎨 现代极简 UI", "📐 工业设计渲染", "🎞️ 电影感故事板", "🖍️ 温暖手绘插画", "📸 真实摄影场景"];

function StudioChoices({ label, values, selected, select, disabled }: {
  label: string; values: string[]; selected: string; select: (value: string) => void; disabled: boolean;
}) {
  return <fieldset disabled={disabled} className="space-y-2">
    <legend className="text-13 font-semibold">{label}</legend>
    <div className="flex flex-wrap gap-2">{values.map(value =>
      <button type="button" key={value} aria-pressed={value === selected} onClick={() => select(value)}
        className="rounded-full border border-border bg-card px-3 py-1.5 text-13 font-semibold aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background">{value}</button>)}</div>
  </fieldset>;
}

const raster = /^image\/(?:png|jpeg|webp|gif)$/;

export function AidtPrototypeImage({ projectId, designId, textConfirmation, materials, questionConfirmation, onSaved, onSketchSaved }: {
  projectId: string; designId: string; textConfirmation: AidtPrototypeTextConfirmation | null;
  materials?: Readonly<Record<string, string>>;
  questionConfirmation?: string;
  onSketchSaved?: (value: AidtPrototypeVersionReference) => Promise<void>;
  onSaved: (value: AidtPrototypeVersionReference, basis: AidtPrototypeTextConfirmation,
    metadata: Pick<AidtPrototypeTextOutputBinding, "kind" | "bindingMethod" | "boundBy" | "boundAt" | "textSha256" | "lineageSha256">) => void;
}) {
  const session = useOptionalSession()?.session;
  const { files, threadId } = React.useContext(ProducedFilesCtx);
  const host = React.useContext(ChatHostTextActionContext);
  const brief = textConfirmation ? aidtPrototypeImageBrief(materials) : materials?.purpose && materials.visualBrief ? [materials.purpose, materials.visualBrief].join("\n") : null;
  const type = materials?.prototypeType;
  const defaultScenario = isAidtStoryboardType(type) ? scenarios[0]!
    : /设施|空间|线下/u.test(type ?? "") ? scenarios[3]! : scenarios[1]!;
  const scenarioKey = JSON.stringify([projectId, designId, type]);
  const [scenarioChoice, setScenarioChoice] = React.useState<{ key: string; value: string } | null>(null);
  const scenario = scenarioChoice?.key === scenarioKey ? scenarioChoice.value : defaultScenario;
  const setScenario = (value: string) => setScenarioChoice({ key: scenarioKey, value });
  const [style, setStyle] = React.useState(visualStyles[1]!);
  const [localImageReady, setLocalImageReady] = React.useState(false);
  const hosted = Boolean(host);
  const sdAvailable = !hosted && localImageReady;
  const [steps, setSteps] = React.useState(6);
  const [size, setSize] = React.useState("auto");
  const [guidance, setGuidance] = React.useState(2);
  const [revisionNote, setRevisionNote] = React.useState("");
  const [gallery, setGallery] = React.useState<{url: string; blob: Blob; note: string}[]>([]);
  const revisionHandler = React.useContext(PrototypeRevisionContext);
  const galleryScope = JSON.stringify([session?.currentOrgId, session?.userId, projectId, designId, materials?.purpose, materials?.visualBrief]);
  const galleryUrls = React.useRef<string[]>([]);
  React.useEffect(() => {
    if (hosted || process.env.NODE_ENV !== "development") return;
    const abort = new AbortController();
    void fetch("/api/aidt/local-image", {signal: abort.signal})
      .then(response => response.json()).then(result => { if (!abort.signal.aborted) setLocalImageReady(result.available === true); })
      .catch(() => {});
    return () => abort.abort();
  }, [hosted]);
  React.useEffect(() => {
    let active = true;
    setGallery([]); setRevisionNote("");
    if (sdAvailable && session?.userId) void sketchesFor(galleryScope).then(items => {
      if (!active) return;
      setGallery(items.map(item => {
        const url = URL.createObjectURL(item.blob);
        galleryUrls.current.push(url);
        return {...item, url};
      }));
    }).catch(() => { if (active) setRequestStatus("候选版本读取失败，请刷新重试。"); });
    return () => { active = false; galleryUrls.current.forEach(url => URL.revokeObjectURL(url)); galleryUrls.current = []; };
  }, [galleryScope, sdAvailable, session?.userId]);
  const [requestStatus, setRequestStatus] = React.useState("");
  const [file, setFile] = React.useState<File>();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(false);
  const [saved, setSaved] = React.useState(false);
  const operation = React.useRef<AbortController | null>(null);
  const textBasisKey = JSON.stringify(textConfirmation);
  React.useEffect(() => {
    setBusy(false); setRequestStatus("");
    return () => operation.current?.abort();
  }, [projectId, designId, session?.currentOrgId, session?.sessionToken, session?.userId, threadId, textBasisKey, brief, questionConfirmation]);

  const generated = files.flatMap(item => {
    const uri = parseVfsUriString(item.uri);
    return item.source === "agent_run_output" && raster.test(item.mime ?? "") && uri?.domain === "attachment"
      ? [{ name: item.name, id: uri.id }] : [];
  });

  const canRequest = !!(brief && (sdAvailable || (textConfirmation && questionConfirmation && host?.available && !host.running && !host.occupied && host.projectId === projectId && threadId && host.threadId === threadId)));
  async function requestImage(note = revisionNote) {
    if (!canRequest || !session?.sessionToken || !brief || (operation.current && !operation.current.signal.aborted)) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true); setRequestStatus("正在核对已确认的图稿和来源…");
    try {
      if (sdAvailable) {
        setRequestStatus("本机 SD 正在生成原型图…");
        const response = await fetch("/api/aidt/local-image", {method:"POST", signal: controller.signal,
          headers: { "Content-Type":"application/json", Authorization: "Bearer " + session.sessionToken },
          body: JSON.stringify({ projectId, designId, basisRevision: textConfirmation?.stageRevision ?? null, questionConfirmation,
            scene: scenario, style, steps, guidance, size, revisionNote: [...gallery.map(version => version.note), note.trim()].filter(Boolean).join("；").slice(-650) })});
        if (!response.ok) throw new Error("SD_GENERATION_FAILED");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        await saveSketch(galleryScope, {id: Date.now().toString().padStart(16, "0") + crypto.randomUUID(), blob, note: note.trim()});
        if (controller.signal.aborted) return;
        const url = URL.createObjectURL(blob);
        galleryUrls.current.push(url);
        setGallery(previous => [...previous, {url, blob, note:note.trim()}]);
        setRevisionNote(""); setRequestStatus("请选择要输出到原型展示板的版本。");
        return true;
      }
      if (!host || !textConfirmation) return;
      const allowed = await loadAidtConfirmedPrototypeText({ projectId, designId, sessionToken: session.sessionToken, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (JSON.stringify(allowed.confirmation) !== textBasisKey || aidtPrototypeImageBrief(allowed.guideMaterials) !== brief)
        throw new Error("AIDT_PROTOTYPE_TEXT_VERSION_MISMATCH");
      if (allowed.draft.fields.verificationQuestionConfirmation !== questionConfirmation || aidtPrototypePreparationError(allowed.draft))
        throw new Error("AIDT_DESIGN_INPUTS_UNCONFIRMED");

      const sent = await host.sendText(aidtPrototypeImageRequest(brief + "\n原型场景：" + scenario + "\n视觉风格：" + style, allowed.confirmation, allowed.draft, crypto.randomUUID()));
      if (!controller.signal.aborted) setRequestStatus(sent
        ? "已发送生图请求。请在对话中查看结果，再选择要采用的图片。"
        : "本次请求尚未发送，请先处理对话中的草稿或正在进行的操作。");
    } catch (error) {
      if (!controller.signal.aborted && error instanceof Error && error.message === "SD_GENERATION_FAILED") setRequestStatus("本机生图失败，请检查模型状态后重试。");
      else if (!controller.signal.aborted) setRequestStatus("当前无法核对已确认图稿或来源。请重新读取小组记录后重试。");
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }

  React.useLayoutEffect(() => {
    if (!revisionHandler || !sdAvailable || !gallery.length || !canRequest) return;
    revisionHandler.current = async note => {
      if (busy || operation.current) throw new Error("正在生成原型，请稍后重试。");
      if (!await requestImage(note)) throw new Error("修改未能生成，请保留修改意见并重试。");
    };
    return () => { revisionHandler.current = null; };
  });

  async function create(name: string, load: (signal: AbortSignal) => Promise<Blob>) {
    if (operation.current && !operation.current.signal.aborted) return;
    if ((!textConfirmation && !onSketchSaved) || !session?.userId || !session.sessionToken) return;
    const controller = new AbortController();
    const { signal } = controller;
    operation.current = controller;
    setBusy(true); setError(false); setSaved(false); setRequestStatus("");
    try {
      if (!textConfirmation) {
        const scope = {projectId, designId, userId:session.userId, sessionToken:session.sessionToken, signal};
        if (await loadAidtPrototypeSketchMaterials(scope) !== brief) throw new Error("AIDT_SKETCH_SOURCE_CHANGED");
        const image = await fileToImageSrc(await load(signal), true);
        const version = await saveAidtPrototypeImage(scope, designId, image, name);
        if (signal.aborted) return;
        await onSketchSaved!(version);
        setSaved(true);
        return;
      }
      const allowed = await loadAidtConfirmedPrototypeText({ projectId, designId, sessionToken: session.sessionToken, signal });
      if (JSON.stringify(allowed.confirmation) !== JSON.stringify(textConfirmation)) throw new Error("AIDT_PROTOTYPE_TEXT_VERSION_MISMATCH");
      const image = await fileToImageSrc(await load(signal), true);
      if (signal.aborted) return;
      // Recheck consent and the confirmed revision after reading the image, before writing output.
      const current = await loadAidtConfirmedPrototypeText({ projectId, designId, sessionToken: session.sessionToken, signal });
      if (JSON.stringify(current.confirmation) !== JSON.stringify(textConfirmation)) throw new Error("AIDT_PROTOTYPE_TEXT_VERSION_MISMATCH");
      const version = await saveAidtPrototypeImage({
        projectId, sessionToken: session.sessionToken, userId: session.userId, signal,
      }, designId, image, name, { stageRevision: textConfirmation.stageRevision, textVersion: textConfirmation.textVersion });
      if (!signal.aborted) {
        await onSaved(version, textConfirmation, { ...current.hashes, kind: "image", bindingMethod: "application-image-save", boundBy: session.userId, boundAt: new Date().toISOString() });
        setSaved(true);
      }
    } catch {
      if (!signal.aborted) setError(true);
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        if (!signal.aborted) setBusy(false);
      }
    }
  }

  async function readGenerated(id: string, signal: AbortSignal) {
    if (!threadId || !session?.sessionToken) throw new Error("AIDT_PROTOTYPE_IMAGE_UNAVAILABLE");
    const response = await fetch(apiUrl(`/chat/threads/${encodeURIComponent(threadId)}/attachments/${encodeURIComponent(id)}/content`), {
      headers: { Authorization: `Bearer ${session.sessionToken}` }, signal,
    });
    if (!response.ok) throw new Error("AIDT_PROTOTYPE_IMAGE_UNAVAILABLE");
    return response.blob();
  }

  if (!session?.sessionToken) return null;
  return <section aria-label="原型共创工作台" className="space-y-4 rounded-xl border border-border bg-card p-4 shadow-sm">
    <h3 className="font-semibold">🎨 {sdAvailable ? "SD " : ""}原型共创工作台（四步引导 + 对话迭代）</h3>
    <p className="text-13 text-muted-foreground">选择场景与风格，生成第一版原型。可在下方对话中提出修改，再选用满意的一版制作展示板。</p>
    {sdAvailable && <details><summary>Steps {steps} · CFG {guidance} · {size === "auto" ? "自动尺寸" : size} · 调参</summary>
      <label>画面尺寸 <select value={size} onChange={event => setSize(event.target.value)}>{["auto", "768x512", "512x768", "768x768", "512x512"].map(value => <option key={value} value={value}>{value === "auto" ? "自动匹配场景" : value}</option>)}</select></label>
      <label>推理步数 <input type="range" min="1" max="12" value={steps} onChange={event => setSteps(Number(event.target.value))} /></label>
      <label>引导强度 <input type="range" min="0" max="8" step="0.5" value={guidance} onChange={event => setGuidance(Number(event.target.value))} /></label>
    </details>}
    <StudioChoices label="① 选择原型场景" values={scenarios} selected={scenario} select={setScenario} disabled={busy} />
    <StudioChoices label="② 选择视觉风格" values={visualStyles} selected={style} select={setStyle} disabled={busy} />
    {textConfirmation && <p className="text-12">制作依据：已确认文字设计 · 第 5 步 V{textConfirmation.stageRevision}。</p>}
    {materials && Object.keys(materials).length > 0 && <div className="space-y-1">
      {brief ? <details className="text-12"><summary className="cursor-pointer">查看本次已确认图稿</summary><p className="whitespace-pre-wrap">{brief}</p></details>
        : <p className="text-12">请先确认原型用途、展示图说明和形式；九宫格故事板还需确认九行分镜。</p>}
      <Button type="button" size="sm" disabled={busy || !canRequest} onClick={() => void requestImage()}>{`${sdAvailable ? "用本地 SD 模型" : ""}生成原型图（V${(sdAvailable ? gallery : generated).length + 1}）`}</Button>
      {requestStatus && <p role="status" className="text-12">{requestStatus}</p>}
    </div>}
    <p className="text-12 text-muted-foreground">上传小组作品，或在本对话生成图片后选择。静态图可验证理解或意向，购买、付费和实际耗时需要另行观察。</p>
    <label className="block text-12">📷 上传手绘草图
      <input aria-label="上传原型图片" type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={busy} className="mt-1 block w-full" onChange={event => setFile(event.currentTarget.files?.[0])} />
    </label>
    <Button type="button" size="sm" variant="primary" disabled={busy || (!textConfirmation && !onSketchSaved) || !file || !raster.test(file.type)} onClick={() => {
      if (file) void create(file.name, async () => file);
    }}>保存上传图片方案</Button>
    {gallery.length > 0 && <div className="space-y-3">
      <label className="block text-13">下一版修改意见<textarea value={revisionNote} maxLength={650} className="block w-full rounded-lg border p-2" onChange={event => setRevisionNote(event.target.value)} /></label>
      <ul className="grid grid-cols-2 gap-3">{gallery.map((version,index) => <li key={version.url} className="space-y-2 rounded-lg border p-2">
        {/* eslint-disable-next-line @next/next/no-img-element -- ephemeral preview from the local image engine */}
        <img src={version.url} alt={`原型 V${index + 1}`} width={512} height={512} />
        {version.note && <p className="text-13">{version.note}</p>}
        <Button type="button" disabled={busy || (!textConfirmation && !onSketchSaved)} onClick={() => void create("原型 V" + (index + 1),async () => version.blob)}>选用 V{index + 1}</Button>
      </li>)}</ul>
    </div>}
    {threadId && generated.length > 0 && <ul className="space-y-1">{generated.map(image =>
      <li key={image.id}><Button type="button" size="sm" variant="outline" disabled={busy || (!textConfirmation && !onSketchSaved)} onClick={() => void create(image.name, signal => readGenerated(image.id, signal))}>
        使用生成图片：{image.name}
      </Button></li>)}</ul>}
    {busy && !requestStatus && <p role="status">正在保存并核对版本…</p>}
    {saved && <p role="status">图片方案已保存，请确认要带入测试的版本。</p>}
    {error && <p role="alert">图片版本未能核对。原有方案仍可使用，请重试。</p>}
  </section>;
}

export function AidtPrototypeImagePreview({ projectId, reference, binding, board = false, storyboard }: {
  projectId: string; reference: AidtPrototypeVersionReference; binding?: AidtPrototypeTextOutputBinding | null;
  board?: boolean; storyboard?: string;
}) {
  const session = useOptionalSession()?.session;
  type Snapshot = Awaited<ReturnType<typeof loadAidtPrototypeSnapshot>>;
  const [state, setState] = React.useState<{ key: string; image?: { src: string; alt: string } | null; snapshot?: Snapshot }>();
  const key = JSON.stringify([projectId, session?.currentOrgId, session?.userId, session?.sessionToken, reference, binding, board]);
  const current = React.useRef(reference);
  current.current = reference;
  React.useEffect(() => {
    const version = current.current;
    const isImage = isAidtImagePrototypeVersion(version);
    if (!session?.userId || !session.sessionToken || (!board && !isImage)) return;
    const controller = new AbortController();
    const context = { projectId, userId: session.userId, sessionToken: session.sessionToken, signal: controller.signal };
    async function read() {
      if (binding) await loadAidtBoundPrototypeTextSources({ ...context, designId: version.designId }, binding);
      const result = isImage ? { image: await loadAidtPrototypeImagePreview(context, version) }
        : { snapshot: await loadAidtPrototypeSnapshot(context, version.designId, version.versionId) };
      if (!controller.signal.aborted) setState({ key, ...result });
    }
    void read().catch(() => { if (!controller.signal.aborted) setState({ key }); });
    return () => controller.abort();
  // The key includes the immutable reference, access scope and optional text binding.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if ((!board && !isAidtImagePrototypeVersion(reference)) || !session?.userId || !session.sessionToken) return null;
  if (state?.key !== key) return <p data-aidt-media-state="loading" role="status" className="text-12">正在核对图片版本…</p>;
  if (state.snapshot) return <div data-aidt-media-state="ready"><AidtTestPrototypePreview snapshot={state.snapshot} /></div>;
  if (!state.image) return <p data-aidt-media-state="error" role="alert" className="text-12">当前无法读取这个图片版本。</p>;
  const captions = parseAidtStoryboard(storyboard);
  return <figure data-aidt-media-state="ready" className="relative mx-auto w-fit max-w-full">
    {/* eslint-disable-next-line @next/next/no-img-element -- validated native Design raster data URL */}
    <img src={state.image.src} alt={state.image.alt} className={board ? "block h-auto max-h-[68vh] max-w-full rounded-control object-contain" : "max-h-64 w-full rounded-md object-contain"} />
    {board && captions && <ol aria-label="九格分镜说明" className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 gap-px p-px">
      {captions.map((caption, index) => <li key={index} className="min-w-0"><span className="line-clamp-2 bg-background/90 px-1 text-11 font-medium">{index + 1}. {caption}</span></li>)}
    </ol>}
  </figure>;
}
