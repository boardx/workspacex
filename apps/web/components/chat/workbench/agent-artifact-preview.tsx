"use client";

import * as React from "react";
import Image from "next/image";
import { Download, Maximize } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChatWordExcerpt } from "@/components/chat/chat-word-excerpt";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  ARTIFACT_DIFF_LINE_LIMIT, diffArtifactLines, fetchArtifactContent, isTextArtifact,
  type AgentArtifact, type AgentArtifactVersion,
} from "@/lib/chat-workbench/agent-artifacts";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

const PREVIEW_BYTES = 256 * 1024;

type Preview = { status: "loading" | "failed" } | {
  status: "ready"; url: string; bytes: number; text: string | null; textFailed: boolean;
};
type Comparison = { status: "idle" | "loading" | "failed" } | {
  status: "ready"; result: ReturnType<typeof diffArtifactLines>;
};

export function AgentArtifactPreview({ artifact, selected, sessionToken, toolbar, wordExcerpt = false }: {
  toolbar?: React.ReactNode;
  wordExcerpt?: boolean;
  artifact: AgentArtifact;
  selected: AgentArtifactVersion;
  sessionToken?: string;
}) {
  const { t } = useI18n();
  const { artifactId, name, kind } = artifact;
  const { version, basedOnVersion } = selected;
  const isText = isTextArtifact(name);
  const base = basedOnVersion ?? artifact.versions.filter((item) => item.version < version).at(-1)?.version;
  const [preview, setPreview] = React.useState<Preview>({ status: "loading" });
  const [comparison, setComparison] = React.useState<Comparison>({ status: "idle" });
  const [showComparison, setShowComparison] = React.useState(false);
  const [onlyChanges, setOnlyChanges] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);
  const [retry, setRetry] = React.useState(0);
  const compareAbort = React.useRef<AbortController | null>(null);
  const dialogTitle = React.useRef<HTMLHeadingElement>(null);

  React.useEffect(() => {
    const abort = new AbortController();
    let url: string | undefined;
    setPreview({ status: "loading" });
    setComparison({ status: "idle" });
    setShowComparison(false);
    setOnlyChanges(false);

    async function load() {
      try {
        const blob = await fetchArtifactContent(artifactId, version, sessionToken, abort.signal);
        let text: string | null = null;
        let textFailed = false;
        if (isText && !abort.signal.aborted) {
          try { text = await blob.slice(0, PREVIEW_BYTES).text(); } catch { textFailed = true; }
        }
        if (abort.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setPreview({ status: "ready", url, bytes: blob.size, text, textFailed });
      } catch {
        if (!abort.signal.aborted) setPreview({ status: "failed" });
      }
    }

    void load();
    return () => {
      abort.abort();
      compareAbort.current?.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [artifactId, isText, retry, sessionToken, version]);

  async function toggleComparison() {
    if (base === undefined || preview.status !== "ready" || preview.text === null || comparison.status === "loading") return;
    if (comparison.status === "ready") {
      setShowComparison(!showComparison);
      return;
    }
    const abort = new AbortController();
    compareAbort.current?.abort();
    compareAbort.current = abort;
    setComparison({ status: "loading" });
    try {
      const prior = await fetchArtifactContent(artifactId, base, sessionToken, abort.signal);
      const priorText = await prior.slice(0, PREVIEW_BYTES).text();
      if (abort.signal.aborted) return;
      const result = diffArtifactLines(priorText, preview.text);
      setComparison({
        status: "ready",
        result: { ...result, truncated: result.truncated || prior.size > PREVIEW_BYTES || preview.bytes > PREVIEW_BYTES },
      });
      setShowComparison(true);
    } catch {
      if (!abort.signal.aborted) setComparison({ status: "failed" });
    }
  }

  const retryPreview = () => {
    setPreview({ status: "loading" });
    setRetry((count) => count + 1);
  };
  if (preview.status !== "ready") {
    return <>
      {toolbar && <div className="mb-3 flex min-w-0 items-center gap-2">{toolbar}</div>}
      {preview.status === "loading"
      ? <p role="status" className="text-13 text-muted-foreground">{t("artifactVersions.loadingVersion")}</p>
      : <div role="alert" className="text-13">{t("artifactVersions.previewFailed")}
        <Button variant="ghost" size="sm" onClick={retryPreview}>{t("artifactVersions.retryPreview")}</Button>
      </div>}
    </>;
  }

  const canEnlarge = preview.text !== null || kind === "pdf" || kind === "png" || (wordExcerpt && kind === "docx");
  const mediaTitle = t("artifactVersions.mediaTitle", { name, version });
  const scrollHeight = expanded ? "max-h-[70dvh]" : toolbar ? "max-h-[60dvh]" : "max-h-64";
  const isComparing = comparison.status === "loading";
  const compare = showComparison && comparison.status === "ready" ? comparison.result : null;
  const download = () => {
    const anchor = document.createElement("a");
    anchor.href = preview.url;
    anchor.download = name;
    anchor.click();
  };

  let content: React.ReactNode;
  if (compare && base !== undefined) {
    const changes = compare.lines.filter((line) => line.kind !== "same");
    const added = changes.filter((line) => line.kind === "added").length;
    content = <>
      <p data-testid="chat-preview-diff-direction" className="text-13 font-medium tabular-nums">
        {t("chatInspector.overview.direction", { base, version })}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-1 text-12 text-muted-foreground">
        <span role="status" data-testid="chat-preview-diff-summary">
          {changes.length || compare.truncated
            ? t("chatInspector.overview.changes", { added, removed: changes.length - added })
            : t("chatInspector.overview.same")}
        </span>
        {changes.length > 0 && changes.length < compare.lines.length && (
          <Button variant="ghost" size="sm" aria-pressed={onlyChanges} data-testid="chat-preview-diff-only"
            className="aria-pressed:bg-muted aria-pressed:text-foreground"
            onClick={() => setOnlyChanges(!onlyChanges)}>
            {t("chatInspector.overview.onlyChanges")}
          </Button>
        )}
      </div>
      {compare.truncated && <p className="text-12 text-muted-foreground">{t("artifactVersions.comparisonLimit", { lines: ARTIFACT_DIFF_LINE_LIMIT, kib: PREVIEW_BYTES / 1024 })}</p>}
      <div data-testid="artifact-text-diff" className={cn("overflow-auto rounded-container border border-border p-3 font-mono text-12 leading-relaxed", scrollHeight)}>
      {(onlyChanges ? changes : compare.lines).map((line, index) => <div key={index}
        className={cn("whitespace-pre-wrap [overflow-wrap:anywhere]",
          line.kind === "added" && "bg-success/10", line.kind === "removed" && "bg-destructive/10")}
        aria-label={t(line.kind === "added" ? "artifactVersions.added" : line.kind === "removed" ? "artifactVersions.removed" : "artifactVersions.unchanged")}>
        {line.kind === "added" ? "+ " : line.kind === "removed" ? "− " : "  "}{line.text}
      </div>)}
      </div>
    </>;
  } else if (preview.text !== null) {
    content = preview.text === ""
      ? <p data-testid="chat-preview-empty" className="py-4 text-center text-13 text-muted-foreground" role="status">{t("chatInspector.overview.emptyText")}</p>
      : <pre data-testid="chat-preview-content" className={cn("overflow-auto whitespace-pre-wrap rounded-container border border-border p-3 text-11 [overflow-wrap:anywhere]", scrollHeight,
      toolbar && "bg-card p-5 text-14 leading-relaxed shadow-sm")}>{preview.text}</pre>;
  } else if (kind === "png") {
    content = <Image unoptimized src={preview.url} width={1024} height={768} alt={mediaTitle} className={cn("w-full rounded-container object-contain", scrollHeight)} />;
  } else if (kind === "pdf") {
    content = <iframe src={preview.url} title={mediaTitle} className={cn("w-full rounded-container border border-border", expanded ? "h-[70dvh]" : toolbar ? "h-[60dvh]" : "h-64")} />;
  } else if (wordExcerpt && kind === "docx") {
    content = <ChatWordExcerpt src={preview.url} />;
  } else {
    content = <p className="rounded-container border border-border p-3 text-13" role={preview.textFailed ? "alert" : undefined}>
      {t(preview.textFailed ? "artifactVersions.textPreviewFailed" : "artifactVersions.unsupported")}
    </p>;
  }
  const previewLimit = !compare && preview.text !== null && preview.bytes > PREVIEW_BYTES && (
    <p className="text-11 text-muted-foreground">{t("artifactVersions.previewLimit", { kib: PREVIEW_BYTES / 1024 })}</p>
  );

  return <Dialog open={expanded} onOpenChange={setExpanded}>
    <div className="min-w-0 space-y-2">
      <div className={cn("flex items-center gap-2", toolbar ? "min-w-0" : "flex-wrap")}>
        {toolbar}
        <Button data-testid="chat-task-workbench-artifact-export" variant={toolbar ? "ghost" : "outline"} size="sm"
          className={toolbar ? "h-8 w-8 shrink-0 px-0" : undefined} title={t("artifactVersions.download")} onClick={download}>
          <Download aria-hidden className="h-4 w-4" />
          <span className={toolbar ? "sr-only" : undefined}>{t("artifactVersions.download")}</span>
        </Button>
        {canEnlarge && <DialogTrigger asChild>
          <Button variant="ghost" size="sm" data-testid="artifact-version-enlarge"
            className={toolbar ? "h-8 w-8 shrink-0 px-0" : undefined} title={t("chatInspector.overview.document")}>
            <Maximize aria-hidden className="h-4 w-4" />
            <span className={toolbar ? "sr-only" : undefined}>{t("artifactVersions.enlarge")}</span>
          </Button>
        </DialogTrigger>}
      </div>
      {preview.text !== null && base !== undefined && (
        <Button variant="ghost" size="sm" data-testid="chat-preview-compare" aria-pressed={showComparison} disabled={isComparing} onClick={() => void toggleComparison()}>
          <span aria-live="polite">{isComparing ? t("artifactVersions.comparing")
            : showComparison ? t("artifactVersions.showVersion") : toolbar ? t("chatInspector.overview.direction", { base, version })
            : t("artifactVersions.compare", { version: base })}</span>
        </Button>
      )}
      {comparison.status === "failed" && <p role="alert" className="text-12 text-destructive">{t("artifactVersions.compareFailed")}</p>}
      {preview.textFailed && <Button variant="ghost" size="sm" onClick={retryPreview}>{t("artifactVersions.retryPreview")}</Button>}
      {!expanded && <>{content}{previewLimit}</>}
    </div>
    {canEnlarge && <DialogContent className="max-h-[92dvh] max-w-5xl gap-3 p-4" closeTestId="artifact-version-enlarge-close"
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        dialogTitle.current?.focus();
      }}
    >
      <div className="min-w-0 pr-10">
        <DialogTitle ref={dialogTitle} tabIndex={-1} className="truncate" title={name}>{name}</DialogTitle>
        <DialogDescription>{t("artifactVersions.version", { version })}</DialogDescription>
      </div>
      <div className="min-h-0 min-w-0 space-y-2 overflow-y-auto">{content}{previewLimit}</div>
    </DialogContent>}
  </Dialog>;
}
