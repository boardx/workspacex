export function escalationKey(
  orgId: string,
  scope: readonly string[],
  reason: string,
  kind: "functional" | "hierarchical",
): string;
