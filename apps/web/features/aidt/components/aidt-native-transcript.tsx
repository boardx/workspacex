"use client";
import { useEffect, useState } from "react";
import { AIDT_INTERVIEW_TRANSCRIPT_PATH } from "@repo/contracts/aidt-workshop/aidt-interviews";
import { apiRequest } from "@/lib/api-client";

export function AidtNativeTranscript({projectId,entityId,sessionToken,hash,name}: {
  projectId:string; entityId:string; sessionToken:string; hash:string; name:string;
}) {
  const [open,setOpen] = useState(false);
  const [result,setResult] = useState<{text:string;key:string}>();
  const key = JSON.stringify([projectId,entityId,hash,sessionToken]);
  useEffect(() => {
    if (!open) { setResult(undefined); return; }
    const controller = new AbortController();
    const path = AIDT_INTERVIEW_TRANSCRIPT_PATH.replace(":projectId",encodeURIComponent(projectId)).replace(":entityId",encodeURIComponent(entityId));
    void apiRequest<{text:string;hash:string}>(path, {method:"GET",sessionToken,signal:controller.signal}).then(value => {
      if (!controller.signal.aborted) setResult({key,text:value.hash === hash ? value.text : "本卡录音来源已更新，请重新打开。"});
    }).catch(() => { if (!controller.signal.aborted) setResult({key,text:"当前无法读取该录音的转写全文。"}); });
    return () => controller.abort();
  },[open,projectId,entityId,sessionToken,key,hash]);
  return <details onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer">查看录音转写全文 · {name}</summary>
    {open && <p className="whitespace-pre-wrap break-words">{result?.key === key ? result.text : "正在读取转写全文…"}</p>}
  </details>;
}
