import { AppShell } from "@/components/shell/app-shell";
import { WorkspaceFriendsScreen } from "@/components/workspace-messaging/workspace-friends-screen";

export default function WorkspaceMessagesPage() {
  return <AppShell previewRole={null} hideTopBar><WorkspaceFriendsScreen /></AppShell>;
}
