"use client";

import * as React from "react";

type Action = "view" | "print";
export type InterviewOutputHandlers = Map<string, (action: Action) => void>;
export const InterviewOutputContext = React.createContext<InterviewOutputHandlers | null>(null);

export function useAidtInterviewOutputCommand() {
  const handlers = React.useContext(InterviewOutputContext);
  return React.useCallback((text: string) => {
    const command = text.trim().match(/^(?:请)?(查看|打开|放大|预览|打印|导出)\s*(访谈提纲|提纲|访谈问题清单|问题清单|观察计划|人物发现卡|观察发现卡|发现卡)(?:\s*(?:为\s*)?PDF)?[。！!]?$/i);
    if (!command || !handlers) return false;
    const code = command[2]!.endsWith("发现卡") ? "2-2" : "2-1";
    const handle = handlers.get(code);
    if (!handle) throw new Error("当前还没有可查看的已确认产物。");
    handle(["打印", "导出"].includes(command[1]!) ? "print" : "view");
    return true;
  }, [handlers]);
}
