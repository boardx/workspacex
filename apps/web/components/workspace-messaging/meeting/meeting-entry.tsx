"use client";

import * as React from "react";
import { flushSync } from "react-dom";
import { useSearchParams } from "next/navigation";
import { useOptionalSession } from "@/components/session/session-provider";
import { useEdition } from "@/lib/edition";
import { GuestMeeting } from "./guest-meeting";

// Only this route has an anonymous surface. It never mounts the workspace
// shell, its navigation, or the organization's messaging client for visitors.
export function MeetingEntry({ children }: { children: React.ReactNode }) {
  const session = useOptionalSession();
  const edition = useEdition();
  if (edition === "local" || session?.status !== "anonymous") return <>{children}</>;
  return <React.Suspense fallback={null}><Visitor /></React.Suspense>;
}

function Visitor() {
  const query = useSearchParams()?.toString() ?? "";
  const [visible, setVisible] = React.useState(true);
  React.useEffect(() => {
    // A page in the back/forward cache keeps its React state. Tear down
    // preview devices, the call and its single-use pass before it freezes.
    const hide = () => flushSync(() => setVisible(false));
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) setVisible(true);
    };
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  return visible ? <GuestMeeting query={query} key={query} /> : null;
}
