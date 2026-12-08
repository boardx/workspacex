"use client";
import { useEffect } from "react";

export function AidtStageEntry({ href }: { href: string }) {
  useEffect(() => { window.history.replaceState(null, "", href); }, [href]);
  return <p role="status">正在打开本步工作区…</p>;
}
