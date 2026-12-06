export type WireFunnelStep = { stepId: string; event: string };
export type FunnelStep = { funnelStepKey: string; event: string };
export function readFunnelSteps(rows: WireFunnelStep[]): FunnelStep[];
export function publishFunnelRow<Row extends { funnelStepKey: string }>(row: Row): Omit<Row, "funnelStepKey"> & { stepId: string };
