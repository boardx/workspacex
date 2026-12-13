"use client";

import * as React from "react";

export interface SimulatedEvidenceBadgeProps {
  readonly simulated: boolean;
  readonly modelId?: string;
  readonly locale?: "zh" | "en";
}

/**
 * RT2-601: 强制区分「模拟访谈证据（simulated: true）」与「真实田野研究证据」。
 */
export function SimulatedEvidenceBadge(
  props: SimulatedEvidenceBadgeProps,
): React.ReactElement {
  const locale = props.locale ?? "zh";
  if (props.simulated) {
    return (
      <span
        data-testid="simulated-evidence-badge"
        data-simulated="true"
        className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"
        title={props.modelId ? `Model: ${props.modelId}` : undefined}
      >
        {locale === "zh" ? "模拟访谈证据 (AI)" : "Simulated Interview (AI)"}
      </span>
    );
  }

  return (
    <span
      data-testid="simulated-evidence-badge"
      data-simulated="false"
      className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground"
    >
      {locale === "zh" ? "真实访谈证据" : "Real Field Evidence"}
    </span>
  );
}
