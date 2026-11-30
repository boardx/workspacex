"use client";

import { DecisionFramingOutput } from "@repo/contracts/decision-framing-preview";
import { useI18n } from "@/lib/i18n/provider";

export function parseDecisionScenarioResult(raw: string) {
  try {
    const result = DecisionFramingOutput.safeParse(JSON.parse(raw));
    return result.success && result.data.status === "draft" ? result.data.draft.scenarioPreparation ?? null : null;
  } catch {
    return null;
  }
}

export function DecisionScenarioResult({
  scenario,
}: { scenario: NonNullable<ReturnType<typeof parseDecisionScenarioResult>> }) {
  const { t, locale } = useI18n();
  const format = new Intl.NumberFormat(locale);
  const { draft, conditionalRange, optionId, receipt } = scenario;
  const metric = draft.scenarios[0]!.metric;
  return (
    <section aria-label={t("chatTools.scenario.heading")} data-testid="chat-decision-scenario" className="flex flex-col gap-1 border-t border-border-subtle pt-1.5">
      <p className="font-medium">{t("chatTools.scenario.heading")}</p>
      <p>{t("chatTools.scenario.range", {
        option: optionId, minimum: format.format(conditionalRange.minimum), maximum: format.format(conditionalRange.maximum), unit: metric.unit,
      })}</p>
      <p>{t("chatTools.scenario.downside", { count: conditionalRange.downsideCount, total: draft.scenarios.length })}</p>
      <ul className="list-inside list-disc">
        {draft.scenarios.map(item => {
          const assignment = item.assignment.map(axis => `${axis.driverId} = ${axis.valueId}`).join(" / ");
          return <li key={assignment}>{assignment} · {format.format(item.metric.result)} {item.metric.unit}</li>;
        })}
      </ul>
      <p className="text-muted-foreground">{t("chatTools.scenario.historical")}</p>
      <p className="break-all text-muted-foreground">{t("chatTools.scenario.receipt", { receipt: receipt.trialRunId })}</p>
    </section>
  );
}
