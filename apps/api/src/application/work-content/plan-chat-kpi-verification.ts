import { KpiVerificationIntent, planKpiVerification } from "./plan-kpi-verification";

export interface ChatKpiPlanPins {
  readonly designVersionId: string;
  readonly recomputeVersionId: string;
  readonly runPinnedVersionIds: readonly string[];
}

export function planChatKpiVerification(pins: ChatKpiPlanPins | null, rawIntent: unknown) {
  const intent = KpiVerificationIntent.safeParse(rawIntent);
  if (!pins || !intent.success) return { status: "unavailable" } as const;
  try {
    const plan = planKpiVerification({
      authorizedVersionIds: pins.runPinnedVersionIds,
      designVersionId: pins.designVersionId,
      recomputeVersionId: pins.recomputeVersionId,
    }, intent.data);
    return {
      status: "planned", ...plan,
      handoff: plan.designSource === "new-run"
        ? "persisted-current-invocation-design"
        : "exact-saved-design-and-current-chat-attachment",
    } as const;
  } catch {
    return { status: "unavailable" } as const;
  }
}
