"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { Button } from "@/components/ui/button";
import { displaySurveyMessage, type SurveyDisplayMessage } from "@/lib/survey/display-message";
import { Input } from "@/components/ui/input";
export type SurveyUpload = (
  file: File,
  questionId: string,
) => Promise<{ id: string; name: string }>;
export type SurveyRemoveUpload = (
  id: string,
  questionId: string,
) => Promise<void>;
function formatUploadLimit(bytes: number): string {
  if (bytes % (1024 * 1024) === 0) return `${bytes / (1024 * 1024)} MiB`;
  if (bytes % 1024 === 0) return `${bytes / 1024} KiB`;
  return `${bytes} B`;
}

export function QuestionMaterial({
  questionId,
  signature,
  value,
  onChange,
  upload,
  removeUpload,
  accept,
  maxFiles = 1,
  maxBytes,
  attachmentNames,
  onPreparationChange,
}: {
  questionId: string;
  signature?: boolean;
  value: string[];
  onChange: (value: string[]) => void;
  upload?: SurveyUpload;
  removeUpload?: SurveyRemoveUpload;
  accept?: string;
  maxFiles?: number;
  maxBytes?: number;
  attachmentNames?: Record<string, string>;
  onPreparationChange?: (active: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const [busy, setBusy] = React.useState(false);
  const [removing, setRemoving] = React.useState(false);
  const [error, setError] = React.useState<SurveyDisplayMessage | "emptyFile" | null>(null);
  const [pending, setPending] = React.useState<File>();
  const [localNames, setNames] = React.useState<Record<string, string>>({});
  const names = attachmentNames ?? localNames;
  const [typed, setTyped] = React.useState("");
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const lastPoint = React.useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const drawn = React.useRef(false);
  const lock = React.useRef(false);
  async function send(file: File) {
    if (!upload || lock.current) return;
    if (!file.size) {
      setPending(undefined);
      setError("emptyFile");
      return;
    }
    if (accept && !accept.split(",").some(extension => file.name.toLowerCase().endsWith(extension.trim().toLowerCase()))) {
      setPending(undefined);
      setError({ key: "survey.design.unsupportedFormat", params: { formats: accept } });
      return;
    }
    if (maxBytes && file.size > maxBytes) {
      setPending(undefined);
      setError(
        { key: "survey.design.fileTooLarge", params: { max: formatUploadLimit(maxBytes) } },
      );
      return;
    }
    lock.current = true;
    setBusy(true);
    setError(null);
    setPending(file);
    try {
      const asset = await upload(file, questionId);
      if (!asset.id?.trim() || !asset.name?.trim() || value.includes(asset.id)) {
        setError({ key: "survey.design.uploadFailed" });
        return;
      }
      if (!attachmentNames) setNames((current) => ({ ...current, [asset.id]: asset.name }));
      onChange([...value, asset.id]);
      setPending(undefined);
    } catch {
      setError({ key: "survey.design.uploadFailed" });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function clear() {
    const element = canvas.current;
    if (element)
      element.getContext("2d")?.clearRect(0, 0, element.width, element.height);
    drawn.current = false;
    lastPoint.current = null;
    setPending(undefined);
    setError(null);
    setTyped("");
  }
  function saveSignature() {
    if (lock.current || !upload || value.length) return;
    const element = canvas.current;
    if (!element || (!typed.trim() && !drawn.current)) {
      setError({ key: "survey.design.signatureRequired" });
      return;
    }
    // Canvas encoding is asynchronous. Protect both the draft and the surrounding form
    // during the gap before the upload obtains its own lock.
    lock.current = true;
    lastPoint.current = null;
    setBusy(true);
    setError(null);
    setPending(undefined);
    onPreparationChange?.(true);
    const finish = (blob: Blob | null) => {
      lock.current = false;
      setBusy(false);
      onPreparationChange?.(false);
      if (blob?.size) void send(new File([blob], "signature.png", { type: "image/png" }));
      else setError({ key: "survey.design.signatureFailed" });
    };
    try {
      const context = element.getContext("2d");
      if (!context) return finish(null);
      if (typed.trim()) {
        context.clearRect(0, 0, element.width, element.height);
        context.font = "28px sans-serif";
        context.fillStyle = "#111111";
        context.fillText(typed.trim(), 12, 70, element.width - 24);
      }
      element.toBlob(finish, "image/png");
    } catch {
      finish(null);
    }
  }
  function endStroke(event: React.PointerEvent<HTMLCanvasElement>) {
    if (lastPoint.current?.pointerId === event.pointerId) lastPoint.current = null;
  }
  return (
    <div className="space-y-3">
      {!upload && (
        <p className="text-12 text-muted-foreground">{t("survey.design.materialPreview")}</p>
      )}
      {signature ? (
        <>
          <p className="text-12 text-muted-foreground">
            {t("survey.design.signatureHint")}
          </p>
          <canvas
            ref={canvas}
            width={600}
            height={320}
            aria-label={t("survey.design.signatureCanvas")}
            className="h-auto w-full touch-none rounded-md border border-border bg-white"
            onPointerDown={(event) => {
              if (busy || value.length || lastPoint.current || event.button > 0) return;
              const element = event.currentTarget;
              element.setPointerCapture(event.pointerId);
              lastPoint.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
              const rect = element.getBoundingClientRect();
              const ctx = element.getContext("2d");
              ctx?.beginPath();
              ctx?.moveTo(
                ((event.clientX - rect.left) * element.width) / rect.width,
                ((event.clientY - rect.top) * element.height) / rect.height,
              );
            }}
            onPointerMove={(event) => {
              const previous = lastPoint.current;
              if (!previous || previous.pointerId !== event.pointerId || busy || value.length ||
                  (previous.x === event.clientX && previous.y === event.clientY)) return;
              lastPoint.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
              const element = event.currentTarget,
                rect = element.getBoundingClientRect(),
                ctx = element.getContext("2d");
              if (ctx) {
                if (typed) {
                  ctx.clearRect(0, 0, element.width, element.height);
                  setTyped("");
                }
                setPending(undefined);
                ctx.lineWidth = 3;
                ctx.strokeStyle = "#111111";
                ctx.lineTo(
                  ((event.clientX - rect.left) * element.width) / rect.width,
                  ((event.clientY - rect.top) * element.height) / rect.height,
                );
                ctx.stroke();
                drawn.current = true;
                setError(null);
              }
            }}
            onPointerUp={endStroke}
            onPointerCancel={endStroke}
            onLostPointerCapture={endStroke}
          />
          <label className="block text-12">
            {t("survey.design.typeSignature")}
            <Input
              aria-label={t("survey.design.typeSignature")}
              maxLength={80}
              value={typed}
              disabled={busy || !!value.length}
              onChange={(event) => {
                clear();
                setTyped(event.target.value);
              }}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy || !!value.length}
              onClick={clear}
            >
              {t("survey.design.clearSignature")}
            </Button>
            <Button variant="primary"
              type="button"
              disabled={!upload || busy || !!value.length}
              onClick={saveSignature}
            >
              {t("survey.design.saveSignature")}
            </Button>
          </div>
        </>
      ) : (
        <label className="block text-12">
          {t("survey.design.chooseFile")}
          <span className="mt-1 block text-muted-foreground">{t("survey.design.fileCount", { count: value.length, max: maxFiles })}</span>
          {accept && <span className="mt-1 block text-muted-foreground">{t("survey.design.acceptedFormats", { formats: accept })}</span>}
          {maxBytes !== undefined && (
            <span id={`file-limit-${questionId}`} className="mt-1 block text-muted-foreground">
              {locale === "en" ? "Maximum per file" : "单个文件上限"} {formatUploadLimit(maxBytes)}
            </span>
          )}
          <Input
            type="file"
            aria-describedby={maxBytes !== undefined ? `file-limit-${questionId}` : undefined}
            aria-label={t("survey.design.chooseFile")}
            accept={accept}
            disabled={!upload || busy || value.length >= maxFiles}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void send(file);
              event.target.value = "";
            }}
          />
        </label>
      )}
      {busy && (
        <p role="status" className="text-12">
          {t(removing ? "survey.design.removing" : "survey.design.uploading")}
        </p>
      )}
      {error && (
        <div role="alert" className="text-12 text-destructive">
          {error === "emptyFile"
            ? (locale === "en" ? "The file is empty. Choose a non-empty file." : "文件为空，请重新选择有内容的文件。")
            : displaySurveyMessage(error, t, locale)}
        </div>
      )}
      {pending && !busy && (
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-12">
          <span className="min-w-0 break-all">{pending.name} · {formatUploadLimit(pending.size)}</span>
          <Button type="button" onClick={() => void send(pending)}>
            {t("survey.design.retryUpload")}
          </Button>
          {!signature && (
            <Button type="button" variant="ghost" onClick={() => { setPending(undefined); setError(null); }}>
              {locale === "en" ? "Discard failed file" : "放弃此文件"}
            </Button>
          )}
        </div>
      )}
      <ul className="space-y-2">
        {value.map((id) => (
          <li
            key={id}
            className="flex items-center justify-between gap-2 text-12"
          >
            <span className="break-all">{names[id] ?? t("survey.design.uploadedMaterial")}</span>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              className="max-sm:min-h-11"
              aria-label={t("survey.design.deleteNamedMaterial", { name: names[id] ?? t("survey.design.uploadedMaterial") })}
              onClick={async () => {
                if (lock.current) return;
                lock.current = true;
                setBusy(true);
                setRemoving(true);
                setError(null);
                try {
                  await removeUpload?.(id, questionId);
                  if (signature) clear();
                  if (pending) setError({ key: "survey.design.uploadFailed" });
                  onChange(value.filter((item) => item !== id));
                } catch {
                  setError({ key: "survey.design.removeFailed" });
                } finally {
                  lock.current = false;
                  setBusy(false);
                  setRemoving(false);
                }
              }}
            >
              {t("survey.design.deleteMaterial")}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
