"use client";

import { DecisionFramingDraft, DecisionFramingOutput } from "@repo/contracts/decision-framing-preview";
import type { z } from "zod";
import { useI18n } from "@/lib/i18n/provider";

export function parseDecisionFramingDraft(raw: string) {
  try {
    const result = DecisionFramingOutput.safeParse(JSON.parse(raw));
    return result.success && result.data.status === "draft" ? result.data.draft : null;
  } catch {
    return null;
  }
}

type DecisionDraft = z.infer<typeof DecisionFramingDraft>;

export function DecisionScenarioResult({
  scenario,
}: { scenario: NonNullable<DecisionDraft["scenarioPreparation"]> }) {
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

export function DecisionComparisonStop({
  comparison, options, criteria,
}: {
  comparison: NonNullable<DecisionDraft["comparisonStop"]>;
  options: DecisionDraft["options"];
  criteria: DecisionDraft["criteria"];
}) {
  const { t } = useI18n();
  const optionTitles = new Map(options.map(option => [option.optionId, option.title]));
  const criterionLabels = new Map(criteria.map(criterion => [criterion.criterionId, criterion.label]));
  return (
    <section aria-label={t("chatTools.comparisonStop.heading")} data-testid="chat-decision-comparison-stop"
      className="flex flex-col gap-1 border-t border-border-subtle pt-1.5">
      <p className="font-medium">{t("chatTools.comparisonStop.heading")}</p>
      <p>{t("chatTools.comparisonStop.nextAction")}</p>
      <ul className="list-inside list-disc">
        {comparison.cells.map(cell => (
          <li key={JSON.stringify([cell.optionId, cell.criterionId])}>
            {t("chatTools.comparisonStop.cell", {
              option: optionTitles.get(cell.optionId) ?? cell.optionId,
              criterion: criterionLabels.get(cell.criterionId) ?? cell.criterionId,
              claim: cell.claimId,
            })}
          </li>
        ))}
      </ul>
      <p className="break-all text-muted-foreground">{t("chatTools.scenario.receipt", { receipt: comparison.receipt.trialRunId })}</p>
    </section>
  );
}
