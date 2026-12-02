"use client";

import * as React from "react";
import { parseVfsUriString } from "@repo/contracts/agui-state-events";
import { parseAidtStoryboard } from "@repo/contracts/aidt-workshop/guide";
import { ChatHostTextActionContext } from "@/components/chat/chat-host-panel";
import { ProducedFilesCtx } from "@/components/chat/copilotkit-v2-assistant-message";
import { useOptionalSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { apiUrl } from "@/lib/api-client";
import { fileToImageSrc } from "@/lib/prototype-image-upload";
import { isAidtImagePrototypeVersion, loadAidtPrototypeImagePreview, loadAidtPrototypeSnapshot, saveAidtPrototypeImage, type AidtPrototypeVersionReference } from "../lib/aidt-prototype-versions";
import { loadAidtConfirmedPrototypeText, loadAidtBoundPrototypeTextSources } from "../lib/aidt-prototype-confirmed-text";
import type { AidtPrototypeTextConfirmation, AidtPrototypeTextOutputBinding } from "../lib/aidt-prototype-text-state";
import { aidtPrototypeImageBrief, aidtPrototypeImageRequest } from "../lib/aidt-prototype-image-brief";
import { aidtPrototypePreparationError } from "../lib/aidt-prototype-handoff";

import { AidtTestPrototypePreview } from "./aidt-test-prototype-preview";

const raster = /^image\/(?:png|jpeg|webp|gif)$/;

export function AidtPrototypeImage({ projectId, designId, textConfirmation, materials, questionConfirmation, onSaved }: {
  projectId: string; designId: string; textConfirmation: AidtPrototypeTextConfirmation;
  materials?: Readonly<Record<string, string>>;
  questionConfirmation?: string;
  onSaved: (value: AidtPrototypeVersionReference, basis: AidtPrototypeTextConfirmation,
    metadata: Pick<AidtPrototypeTextOutputBinding, "kind" | "bindingMethod" | "boundBy" | "boundAt" | "textSha256" | "lineageSha256">) => void;
}) {
  const session = useOptionalSession()?.session;
  const { files, threadId } = React.useContext(ProducedFilesCtx);
  const host = React.useContext(ChatHostTextActionContext);
  const brief = aidtPrototypeImageBrief(materials);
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

  const canRequest = !!(brief && questionConfirmation && host?.available && !host.running && !host.occupied && host.projectId === projectId && threadId && host.threadId === threadId);
  async function requestImage() {
    if (!canRequest || !host || !session?.sessionToken || !brief || (operation.current && !operation.current.signal.aborted)) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true); setRequestStatus("正在核对已确认的图稿和来源…");
    try {
      const allowed = await loadAidtConfirmedPrototypeText({ projectId, designId, sessionToken: session.sessionToken, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (JSON.stringify(allowed.confirmation) !== textBasisKey || aidtPrototypeImageBrief(allowed.guideMaterials) !== brief)
        throw new Error("AIDT_PROTOTYPE_TEXT_VERSION_MISMATCH");
      if (allowed.draft.fields.verificationQuestionConfirmation !== questionConfirmation || aidtPrototypePreparationError(allowed.draft))
        throw new Error("AIDT_DESIGN_INPUTS_UNCONFIRMED");
      const sent = await host.sendText(aidtPrototypeImageRequest(brief, allowed.confirmation, allowed.draft, crypto.randomUUID()));
      if (!controller.signal.aborted) setRequestStatus(sent
        ? "已发送生图请求。请在对话中查看结果，再选择要采用的图片。"
        : "本次请求尚未发送，请先处理对话中的草稿或正在进行的操作。");
    } catch {
      if (!controller.signal.aborted) setRequestStatus("当前无法核对已确认图稿或来源。请重新读取小组记录后重试。");
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }

  async function create(name: string, load: (signal: AbortSignal) => Promise<Blob>) {
    if (operation.current && !operation.current.signal.aborted) return;
    if (!session?.userId || !session.sessionToken) return;
    const controller = new AbortController();
    const { signal } = controller;
    operation.current = controller;
    setBusy(true); setError(false); setSaved(false); setRequestStatus("");
    try {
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
        onSaved(version, textConfirmation, { ...current.hashes, kind: "image", bindingMethod: "application-image-save", boundBy: session.userId, boundAt: new Date().toISOString() });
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
  return <details className="space-y-2">
    <summary className="cursor-pointer font-medium">用图片制作静态原型</summary>
    <p className="text-12">制作依据：已确认文字设计 · 第 5 步 V{textConfirmation.stageRevision}。</p>
    {materials && Object.keys(materials).length > 0 && <div className="space-y-1">
      {brief ? <details className="text-12"><summary className="cursor-pointer">查看本次已确认图稿</summary><p className="whitespace-pre-wrap">{brief}</p></details>
        : <p className="text-12">请先确认原型用途、展示图说明和形式；九宫格故事板还需确认九行分镜。</p>}
      <Button type="button" size="sm" disabled={busy || !canRequest} onClick={() => void requestImage()}>按确认图稿生成一张主图</Button>
      {requestStatus && <p role="status" className="text-12">{requestStatus}</p>}
    </div>}
    <p className="text-12 text-muted-foreground">上传小组作品，或在本对话生成图片后选择。静态图可验证理解或意向，购买、付费和实际耗时需要另行观察。</p>
    <label className="block text-12">上传图片
      <input aria-label="上传原型图片" type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={busy} className="mt-1 block w-full" onChange={event => setFile(event.currentTarget.files?.[0])} />
    </label>
    <Button type="button" size="sm" variant="outline" disabled={busy || !file || !raster.test(file.type)} onClick={() => {
      if (file) void create(file.name, async () => file);
    }}>保存上传图片方案</Button>
    {threadId && generated.length > 0 && <ul className="space-y-1">{generated.map(image =>
      <li key={image.id}><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void create(image.name, signal => readGenerated(image.id, signal))}>
        使用生成图片：{image.name}
      </Button></li>)}</ul>}
    {busy && !requestStatus && <p role="status">正在保存并核对版本…</p>}
    {saved && <p role="status">图片方案已保存，请确认要带入测试的版本。</p>}
    {error && <p role="alert">图片版本未能核对。原有方案仍可使用，请重试。</p>}
  </details>;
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
