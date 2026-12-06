// The Work Skill and W031 exchange funnel steps using their published field name.
export function readFunnelSteps(rows) {
  return rows.map(({ stepId, event }) => ({ funnelStepKey: stepId, event }));
}

export function publishFunnelRow({ funnelStepKey, ...row }) {
  return { stepId: funnelStepKey, ...row };
}
