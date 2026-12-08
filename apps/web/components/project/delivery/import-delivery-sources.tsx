"use client";

import { useEffect, useState } from "react";
import { files as C } from "@repo/contracts";
import { consultingDeliveryStages } from "@repo/contracts/consulting-delivery-catalog";
import { useOptionalSession } from "@/components/session/session-provider";
import { listNonWorkshopMembers } from "@/lib/live-project-collaborators";
import { apiRequest, ApiError } from "@/lib/api-client";

const maximumItems = consultingDeliveryStages.reduce((count, stage) => count + stage.items.length, 0);

export default function ImportDeliverySources({ projectId, zh, refreshing, onImported }: {
  projectId: string;
  zh: boolean;
  refreshing: boolean;
  onImported: () => void;
}) {
  const userId = useOptionalSession()?.session?.userId;
  const [owner, setOwner] = useState(false);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState("");
  useEffect(() => {
    let active = true;
    setOwner(false);
    if (userId) void listNonWorkshopMembers(projectId).then(({ members }) => {
      if (active) setOwner(members.some(member => member.userId === userId && member.role === "owner"));
    }).catch(() => undefined);
    return () => { active = false; };
  }, [projectId, userId]);

  async function importFile(file: File | undefined) {
    if (!file || pending) return;
    setPending(true);
    const operation = C.operations.importProjectDeliverySource;
    let items: (typeof operation.in)["_output"][];
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error("too large");
      const data: unknown = JSON.parse(await file.text());
      if (!Array.isArray(data) || data.length < 1 || data.length > maximumItems) throw new Error("invalid package");
      items = data.map(row => operation.in.parse({ ...row, projectId }));
      if (new Set(items.map(row => row.deliveryCode)).size !== items.length) throw new Error("duplicate deliverable");
    } catch {
      setPending(false);
      setResult(zh ? "无法读取成果包，请检查编号和 Markdown 内容。" : "Check the deliverable codes and Markdown in the package.");
      return;
    }
    let ok = 0;
    const failed: string[] = [];
    setResult("");
    try {
      for (const row of items) {
        try {
          const path = operation.path.replace(":projectId", encodeURIComponent(projectId))
            .replace(":deliveryCode", encodeURIComponent(row.deliveryCode));
          operation.out.parse(await apiRequest(path, { method: operation.method, body: { markdown: row.markdown } }));
          ok += 1;
        } catch (error) {
          const conflict = error instanceof ApiError && error.reasonCode === "VERSION_CHANGED";
          failed.push(`${row.deliveryCode}${conflict ? (zh ? "（已有固定版）" : " (already pinned)") : ""}`);
        }
        setResult(zh ? `已绑定 ${ok}/${items.length} 项` : `Pinned ${ok}/${items.length}`);
      }
    } finally {
      if (failed.length) setResult(current => `${current} · ${zh ? "未导入" : "Skipped"} ${failed.join("、")}`);
      setPending(false);
      onImported();
    }
  }

  if (!owner) return null;
  return (
    <section className="space-y-2">
      <label className="block text-13 font-medium">
        {zh ? "导入实填成果包" : "Import prepared deliverables"}
        <input type="file" accept=".json,application/json" className="ml-2 max-w-full text-13"
          disabled={pending || refreshing} onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            void importFile(file);
          }} />
      </label>
      {result && <p role="status" className="text-13">{result}</p>}
    </section>
  );
}
