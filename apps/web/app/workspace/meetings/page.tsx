import { MeetingEntry } from "@/components/workspace-messaging/meeting/meeting-entry";
import { AppShell } from "@/components/shell/app-shell";
import { WorkspaceMeetingsScreen } from "@/components/workspace-messaging/meeting/workspace-meetings-screen";

export default function WorkspaceMeetingsPage() {
  return (
    <MeetingEntry>
      <AppShell previewRole={null} hideTopBar>
        <WorkspaceMeetingsScreen />
      </AppShell>
    </MeetingEntry>
  );
}
