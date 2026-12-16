"use client";
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Compass, FileText, Layers3, Lightbulb, LockKeyhole, RefreshCw, ScanLine, UsersRound } from "lucide-react";
import type { Locale } from "@/lib/i18n/locale";
import { translate, type MessageKey } from "@/lib/i18n/messages";
import { useI18n } from "@/lib/i18n/provider";
import { whiteboardProjectBilingualZhCN } from "@/lib/i18n/namespaces/whiteboard-project-bilingual";
import { AIDT_STEPS } from "../lib/project-aidt";
import styles from "./aidt-workshop.module.css";

const icons = [Compass, UsersRound, ScanLine, Lightbulb, Layers3, RefreshCw, FileText] as const;
export const WORKSHOP_TILES = [...AIDT_STEPS, {
  id: 7,
  task: whiteboardProjectBilingualZhCN["aidtHost.stepTask.7"],
  outcome: whiteboardProjectBilingualZhCN["aidtHost.stepOutcome.7"],
  title: whiteboardProjectBilingualZhCN["aidtHost.stepTitle.7"],
  summary: whiteboardProjectBilingualZhCN["aidtHost.stepSummary.7"],
}] as const;

export function localizeAidtStepTitle(stepNumber: number, fallbackTitle: string, locale: Locale, t: (key: MessageKey) => string): string {
  const defaultTile = WORKSHOP_TILES[stepNumber - 1];
  if (locale === "en" && defaultTile && fallbackTitle === defaultTile.title) {
    return t(`aidtHost.stepTitle.${stepNumber}` as MessageKey);
  }
  return fallbackTitle;
}

export function localizeAidtStepSummary(stepNumber: number, fallbackSummary: string, locale: Locale, t: (key: MessageKey) => string): string {
  const defaultTile = WORKSHOP_TILES[stepNumber - 1];
  if (locale === "en" && defaultTile && fallbackSummary === defaultTile.summary) {
    return t(`aidtHost.stepSummary.${stepNumber}` as MessageKey);
  }
  return fallbackSummary;
}

export function workshopProgressLabel(count: number, reportConfirmed?: boolean, locale: Locale = "zh-CN") {
  const stagesComplete = count === AIDT_STEPS.length;
  return translate(locale, "aidtHost.overview.confirmedProgress", {
    confirmed: count + Number(stagesComplete && Boolean(reportConfirmed)),
    total: WORKSHOP_TILES.length,
  });
}

type Tile = (typeof WORKSHOP_TILES)[number];
type TileProps = {
  step: Tile;
  status?: ReactNode;
  locked?: boolean;
  href?: string;
  onSelect?: (trigger: HTMLButtonElement) => void;
  actionId?: string;
  label?: string;
};

export function WorkshopStepTile({ step, status, locked, href, onSelect, actionId, label }: TileProps) {
  const { locale, t } = useI18n();
  const Icon = icons[step.id - 1]!;
  const stepTitle = localizeAidtStepTitle(step.id, step.title, locale, t);
  const stepSummary = localizeAidtStepSummary(step.id, step.summary, locale, t);
  const content = <>
    <span className={styles["tile-top"]}><Icon size={24} strokeWidth={1.5} aria-hidden /><span>{String(step.id).padStart(2, "0")}</span></span>
    <h2 id={`aidt-step-title-${step.id}`} className={styles["tile-title"]}>{stepTitle}</h2>
    <p id={`aidt-step-description-${step.id}`} className={styles["tile-summary"]}>{stepSummary}</p>
    <div className={styles["tile-footer"]}>
      <div id={`aidt-step-status-${step.id}`} className={styles["tile-status"]}>{status}</div>
      <span className={styles["tile-arrow"]} data-testid={actionId}>{locked ? <LockKeyhole size={16} aria-hidden /> : <ArrowRight size={18} aria-hidden />}</span>
    </div>
  </>;
  const attrs = { className: styles.tile, "data-testid": `aidt-step-${step.id}` };
  if (locked) return <div {...attrs} aria-disabled="true">{content}</div>;
  if (href) return <Link {...attrs} href={href} aria-label={label} aria-describedby={label ? `aidt-step-title-${step.id} aidt-step-description-${step.id} aidt-step-status-${step.id}` : undefined}>{content}</Link>;
  return <button {...attrs} type="button" onClick={event => onSelect?.(event.currentTarget)}>{content}</button>;
}

export function WorkshopOverview({ action, feedback, children, projectName, progress, completed, current, reportConfirmed, stepHref, testId = "aidt-dashboard" }: {
  projectName?: string; progress?: number; completed?: ReadonlySet<number> | null; current?: number; reportConfirmed?: boolean;
  stepHref?: (step: number) => string | undefined;
  action: ReactNode; feedback?: ReactNode; children: ReactNode; testId?: string;
}) {
  const { locale, t } = useI18n();
  const confirmedCount = progress === undefined ? undefined : progress + Number(progress === AIDT_STEPS.length && Boolean(reportConfirmed));
  return <section className={styles.overview} aria-label={t("aidtHost.overview.regionAria")} data-testid={testId}>
    <p className={styles.eyebrow}>{t("aidtHost.overview.eyebrow")}</p>
    <header className={styles.hero}>
      <div><h1>{t("aidtHost.overview.heroTitle")}</h1>{projectName && <strong>{t("aidtHost.overview.currentGroup", { name: projectName })}</strong>}<p>{t("aidtHost.overview.subtitle")}{progress !== undefined && ` · ${workshopProgressLabel(progress, reportConfirmed, locale)}`}</p>{confirmedCount !== undefined && <progress className={styles.progress} aria-label={t("aidtHost.overview.progressAria")} max={WORKSHOP_TILES.length} value={confirmedCount} />}</div>
      {action}
    </header>
    {feedback}
    <ol className={styles.rail} aria-label={t("aidtHost.overview.railAria")}>{WORKSHOP_TILES.map((step) => {
      const href = stepHref?.(step.id);
      const stepTitle = localizeAidtStepTitle(step.id, step.title, locale, t);
      const title = `${String(step.id).padStart(2, "0")} ${stepTitle}`;
      return <li key={step.id} data-done={step.id === 7 ? reportConfirmed : completed?.has(step.id)}
        aria-current={step.id === current ? "step" : undefined}>
        {href ? <Link href={href} aria-label={t("aidtHost.overview.railLinkAria", { title })}>{title}</Link> : <span>{title}</span>}
      </li>;
    })}</ol>
    <div className={styles.tiles}>{children}</div>
  </section>;
}

export function WorkshopReviewLink({ href }: { href: string }) {
  const { t } = useI18n();
  return <Link href={href} className={styles.primary} data-testid="aidt-review-completed">{t("aidtHost.overview.reviewCompleted")}<ArrowRight size={16} aria-hidden /></Link>;
}
