"use client";

import * as React from "react";
import { segmentKey, type meetingDigest } from "@/lib/workspace-messaging/meeting-report";

type Task = ReturnType<typeof meetingDigest>["tasks"][number];

// The call and report are consecutive views. Keep only the check marks in their
// shared owner, never the transcript or a browser-persistent checklist.
function useChecklist() {
  const [checks, setChecks] = React.useState<ReadonlySet<string>>(() => new Set());
  return React.useMemo(() => ({
    checks,
    toggle(key: string) {
      setChecks((previous) => {
        const next = new Set(previous);
        if (!next.delete(key)) next.add(key);
        return next;
      });
    },
  }), [checks]);
}

const Context = React.createContext<ReturnType<typeof useChecklist> | null>(null);

export function MeetingTaskProvider({ children }: { children: React.ReactNode }) {
  return <Context.Provider value={useChecklist()}>{children}</Context.Provider>;
}

export function useMeetingTasks(meetingId: string) {
  const local = useChecklist();
  const { checks, toggle } = React.useContext(Context) ?? local;
  // Start and length disambiguate overlapping phrases without retaining the transcript.
  const key = ({ source, text }: Task) =>
    JSON.stringify([meetingId, segmentKey(source), source.text.indexOf(text), text.length]);
  return {
    checked: (task: Task) => checks.has(key(task)),
    toggleTask: (task: Task) => toggle(key(task)),
  };
}
