"use client";

import { useRouter, useSearchParams } from "next/navigation";
import React, { useEffect, useState } from "react";
import { ResearchLoading } from "./guided-research-presentation";
import { ResearchIntake } from "./research-intake";
import { GuidedResearchSixStepShell } from "./guided-research-six-step-shell";
import { guidedResearchRoute } from "@/lib/guided-research-routes";
import { toGuidedResearchVisualStage } from "@/lib/guided-research-six-step";
import { getStoredSessionToken } from "@/lib/api-client";
import {
  GuestSessionProvider,
  useOptionalSession,
} from "@/components/session/session-provider";
import {
  GUEST_LOCAL_IDENTITY,
  isGuestAllowedPath,
  isGuestModeActive,
  setGuestModeActive,
} from "@/lib/onboarding/user-journey";

import { withProjectId } from "@/components/project/project-links";
import { linkProjectResource } from "@/lib/live-project-resources";

export function ResearchNewRoute() {
  const router = useRouter();
  const projectId = useSearchParams().get("projectId");
  const optionalSession = useOptionalSession();
  const [navigating, startNavigation] = React.useTransition();
  const [dirty, setDirty] = useState(false);

  const hasStoredOrActiveSession = Boolean(
    optionalSession?.session?.sessionToken || getStoredSessionToken(),
  );
  const shouldUseGuestSession =
    !optionalSession?.session &&
    !hasStoredOrActiveSession &&
    (isGuestModeActive() ||
      (typeof window !== "undefined" && isGuestAllowedPath(window.location.pathname)));

  useEffect(() => {
    if (!shouldUseGuestSession) return;
    setGuestModeActive(true);
  }, [shouldUseGuestSession]);

  const shell = (
    <GuidedResearchSixStepShell
      hideSteps
      current="import"
      available={["import"]}
      hasUnsavedChanges={dirty}
      onBack={() => router.push(withProjectId("/research", projectId))}
      onNavigate={() => undefined}
      main={
        navigating ? <ResearchLoading node="outline" /> : <ResearchIntake
          key={projectId}
          projectId={projectId}
          session={null}
          workflow={null}
          onCreated={async (resourceId) => {
            if (projectId) {
              await linkProjectResource({
                projectId,
                kind: "guided_research",
                resourceId,
              });
            }
          }}
          onDirtyChange={setDirty}
          onPending={() => undefined}
          onSession={() => undefined}
          onWorkflow={() => undefined}
          onNavigate={(step, id) => {
            if (id) {
              startNavigation(() => router.push(
                withProjectId(
                  guidedResearchRoute(
                    id,
                    toGuidedResearchVisualStage({
                      currentNode:
                        step === "search"
                          ? "research"
                          : step === "home"
                            ? "brief"
                            : step,
                      availableNodes: [],
                    }).current,
                  ),
                  projectId,
                ),
              ));
            }
          }}
        />
      }
    />
  );

  if (shouldUseGuestSession && typeof GuestSessionProvider === "function") {
    return (
      <GuestSessionProvider identity={GUEST_LOCAL_IDENTITY}>
        {shell}
      </GuestSessionProvider>
    );
  }

  return shell;
}
