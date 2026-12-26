"use client";

import { useRouter, useSearchParams } from "next/navigation";
import React, { useState } from "react";
import { ResearchLoading } from "./guided-research-presentation";
import { ResearchIntake } from "./research-intake";
import { GuidedResearchSixStepShell } from "./guided-research-six-step-shell";
import { guidedResearchRoute } from "@/lib/guided-research-routes";
import { toGuidedResearchVisualStage } from "@/lib/guided-research-six-step";

import { withProjectId } from "@/components/project/project-links";
import { linkProjectResource } from "@/lib/live-project-resources";

export function ResearchNewRoute() {
  const router = useRouter();
  const projectId = useSearchParams().get("projectId");
  const [navigating, startNavigation] = React.useTransition();
  const [dirty, setDirty] = useState(false);

  return (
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
}
