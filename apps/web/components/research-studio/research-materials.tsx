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
        change(event.target.checked ? [] : null);
        if (event.target.checked && status === "idle") void load();
      }}/>{t("research.intake.materials")}</label>
    {ids && <div className="space-y-2 rounded-lg border p-3">
      <p>{t("research.intake.scope")} · {ids.length}/100</p>
      <div className="max-h-48 space-y-2 overflow-y-auto">
        {files.map(({artifactId, name}) => <label key={artifactId} className="flex items-center gap-2 break-all">
          <input type="checkbox" checked={ids.includes(artifactId)} disabled={ids.length >= 100 && !ids.includes(artifactId)}
            onChange={event => change(event.target.checked ? [...ids, artifactId] : ids.filter(id => id !== artifactId))}/>{name}
        </label>)}
      </div>
      {status === "busy" && <p role="status">{t("research.intake.loadingFiles")}</p>}
      {status === "ready" && !files.length && <p>{t("research.intake.noFiles")}</p>}
      {(status === "failed" || status === "idle" || (cursor && status === "ready")) &&
        <button type="button" className="underline" onClick={() => void load()}>{t(status === "failed" ? "research.intake.retryFiles" : "research.intake.moreFiles")}</button>}
    </div>}
  </fieldset>;
}
