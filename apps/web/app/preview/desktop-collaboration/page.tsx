import type { Metadata } from "next";
import { DesktopCollaborationPreview } from "@/components/desktop-collaboration/desktop-collaboration-preview";
import { mockIdentity } from "@/lib/identity";

export const metadata: Metadata = { title: "WorkspaceX 桌面协作原型" };

export default function DesktopCollaborationPage({ searchParams }: { searchParams: { view?: string; state?: string } }) {
  const state = searchParams.state;
  return <DesktopCollaborationPreview
    onlineIdentity={mockIdentity("org-yuanyang", null)}
    localIdentity={mockIdentity("org-local", null)}
    initialView={searchParams.view === "messages" ? "messages" : "projects"}
    state={state === "loading" || state === "empty" || state === "invalid" || state === "unavailable" || state === "forbidden" || state === "success"
      ? state : "default"}
  />;
}
