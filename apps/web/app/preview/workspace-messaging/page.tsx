import { ConversationPreview, type PreviewState } from "@/components/workspace-messaging/conversation-preview";

import { mockIdentity } from "@/lib/identity";

const STATES: ReadonlySet<string> = new Set([
  "default", "loading", "empty", "invalid", "unavailable", "forbidden", "success",
]);

export default async function WorkspaceMessagingPreview({
  searchParams,
}: {
  searchParams: Promise<{ state?: string }>;
}) {
  const { state } = await searchParams;
  const previewState = state && STATES.has(state) ? state as PreviewState : "default";

  return <ConversationPreview key={previewState} state={previewState} identity={mockIdentity("org-yuanyang", null)} />;
}
