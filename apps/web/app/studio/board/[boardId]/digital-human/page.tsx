import { CopilotKitV2Providers } from "@/app/chat/copilotkit-v2/copilotkit-v2-providers";
import { CopilotKitV2AgentSelectionProvider } from "@/lib/copilotkit-v2-agent-selection";
import { RealtimeDigitalHumanWorkspace } from "@/components/whiteboard/realtime-digital-human-workspace";

export default function RealtimeDigitalHumanBoardPage({ params, searchParams }: { params: { boardId: string }; searchParams?: { returnTo?: string } }): JSX.Element {
  const ref = searchParams?.returnTo;
  const returnTo = typeof ref === "string" && /^\/projects\/[\w-]+\?/.test(ref) ? ref : undefined;
  return (
    <CopilotKitV2AgentSelectionProvider>
      <CopilotKitV2Providers>
        <RealtimeDigitalHumanWorkspace boardId={params.boardId} returnTo={returnTo} />
      </CopilotKitV2Providers>
    </CopilotKitV2AgentSelectionProvider>
  );
}
