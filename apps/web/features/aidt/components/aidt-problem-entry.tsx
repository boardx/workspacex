"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { addAidtProblem, listAidtProblems } from "../lib/aidt-problem-entities";
import type { AidtUiStageDraft } from "../lib/aidt-ui-drafts";

export function AidtProblemEntry({ draft, save, canWrite, directoryHref }: {
  draft?: AidtUiStageDraft;
  save: (change: (old: AidtUiStageDraft) => AidtUiStageDraft) => Promise<boolean>;
  canWrite: boolean;
  directoryHref: string;
}) {
  const items = draft ? listAidtProblems(draft).filter(item => !item.archived) : [];
  const target = items.find(item => item.id === draft?.fields.problemHandoffEntity)?.id ?? items[0]?.id;
  const creation = useRef<Promise<string | null> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    const location = window.location.href;
    function open(id: string | null) {
      if (!active || location !== window.location.href) return;
      if (!id) { setFailed(true); return; }
      const url = new URL(location);
      url.searchParams.set("entity", id);
      window.history.replaceState(null, "", url);
    }
    if (target) open(target);
    else if (canWrite) {
      if (!creation.current) {
        const id = crypto.randomUUID();
        creation.current = save(old => addAidtProblem(old, id, "本轮研究问题")).then(ok => ok ? id : null, () => null);
      }
      void creation.current.then(open);
    }
    return () => { active = false; };
  }, [target, canWrite, save]);
  return <section className="p-4"><p role="status">{failed ? "未能打开讨论。" : !canWrite && !target ? "本组尚无研究问题。" : "正在打开本组讨论…"}</p><Link href={directoryHref}>查看问题列表</Link></section>;
}
