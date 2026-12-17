import { useState } from "react";
import { listProjectArtifacts, type FileNode } from "@/lib/live-files";
import { useI18n } from "@/lib/i18n/provider";

export function ResearchMaterials({ projectId, ids, change }: {
  projectId: string; ids: string[] | null; change: (ids: string[] | null) => void;
}) {
  const { t } = useI18n();
  const [files, setFiles] = useState<FileNode[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "busy" | "ready" | "failed">("idle");
  const [query, setQuery] = useState("");
  const [only, setOnly] = useState(false);
  const term = query.trim().toLowerCase();
  const visible = files.filter(file => (!only || ids?.includes(file.artifactId)) && file.name.toLowerCase().includes(term));
  const additions = visible.filter(file => !ids?.includes(file.artifactId)).map(file => file.artifactId);
  async function load() {
    setStatus("busy");
    try {
      const page = await listProjectArtifacts(projectId, {cursor, pageSize: 25});
      setFiles(prev => Array.from(new Map([...prev, ...page.nodes].map(file => [file.artifactId, file])).values()));
      setCursor(page.cursor);
      setStatus("ready");
    } catch { setStatus("failed"); }
  }
  return <fieldset className="space-y-2 text-sm">
    <label className="flex items-center gap-2"><input type="checkbox" checked={ids !== null}
      onChange={event => {
        setQuery("");
        setOnly(false);
        change(event.target.checked ? [] : null);
        if (event.target.checked && status === "idle") void load();
      }}/>{t("research.intake.materials")}</label>
    {ids && <div className="space-y-2 rounded-lg border p-3">
      <p>{t("research.intake.scope")} · {ids.length}/100</p>
      {files.length > 0 && <>
        <input type="search" className="min-h-10 w-full rounded-lg border bg-card px-3" aria-label={t("research.files.find")}
          placeholder={t("research.files.find")} value={query} onChange={event => setQuery(event.target.value)} />
        <div className="flex flex-wrap items-center gap-x-4 text-xs">
          <label className="flex min-h-10 items-center gap-2"><input type="checkbox" checked={only} onChange={event => setOnly(event.target.checked)} />{t("research.files.only")}</label>
          <button type="button" className="min-h-10 underline disabled:bg-disabled disabled:text-disabled-foreground" disabled={!additions.length || ids.length >= 100}
            onClick={() => change([...ids, ...additions.slice(0, 100 - ids.length)])}>{t("research.files.all")}</button>
          <button type="button" className="min-h-10 underline disabled:bg-disabled disabled:text-disabled-foreground" disabled={!ids.length}
            onClick={() => { change([]); setOnly(false); }}>{t("research.files.clear")}</button>
        </div>
        <p className="text-xs text-muted-foreground" role="status">{t("research.files.loaded", { count: files.length })}
          {ids.length >= 100 && " · " + t("research.files.max")}
          {!visible.length && " · " + t("research.files.none")}</p>
      </>}
      <div className="max-h-52 overflow-y-auto overscroll-contain">
        {visible.map(({artifactId, name}) => <label key={artifactId} className="flex min-h-10 cursor-pointer items-center gap-2 [overflow-wrap:anywhere]">
          <input type="checkbox" checked={ids.includes(artifactId)} disabled={ids.length >= 100 && !ids.includes(artifactId)}
            onChange={event => change(event.target.checked ? [...ids, artifactId] : ids.filter(id => id !== artifactId))}/>{name}
        </label>)}
      </div>
      {status === "failed" && <p role="alert">{t("research.files.fail")}</p>}
      {status === "busy" && <p role="status">{t("research.intake.loadingFiles")}</p>}
      {status === "ready" && !files.length && <p>{t("research.intake.noFiles")}</p>}
      {(status === "failed" || status === "idle" || (cursor && status === "ready")) &&
        <button type="button" className="underline" onClick={() => void load()}>{t(status === "failed" ? "research.intake.retryFiles" : "research.intake.moreFiles")}</button>}
    </div>}
  </fieldset>;
}
