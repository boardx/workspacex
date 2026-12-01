/** Only an explicit, complete confirmation may publish the currently reviewed artifact. */
export function isAidtArtifactConfirmation(message: string, output: string): boolean {
  const value = message.trim().replace(/[。！!]$/u, "");
  if (value === "确认") return true;
  const names = output === "观察发现卡" ? [output, "发现卡"]
    : output === "HMW 问题卡" ? [output, "HMW问题卡", "HMW"] : [output];
  const escaped = names.map(name => name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")).join("|");
  return new RegExp(`^(?:(?:请|我(?:们)?)(?:现在)?|现在)?(?:确认(?:并)?生成(?:这张)?|确认(?:这张)?|生成(?:这张)?)(?:${escaped})$`, "u").test(value);
}
