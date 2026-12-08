import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Compass, FileText, Layers3, Lightbulb, LockKeyhole, RefreshCw, ScanLine, UsersRound } from "lucide-react";
import { AIDT_STEPS } from "../lib/project-aidt";
import styles from "./aidt-workshop.module.css";

const icons = [Compass, UsersRound, ScanLine, Lightbulb, Layers3, RefreshCw, FileText] as const;
export const WORKSHOP_TILES = [...AIDT_STEPS, {
  id: 7, task: "逐章核对前六步的证据与成果，补充小组结论，确认后导出报告。", outcome: "附有来源版本的小组项目报告。", title: "生成项目报告", summary: "汇总已确认成果，按六章编辑并导出 PDF。",
}] as const;

export function workshopProgressLabel(count: number, reportConfirmed?: boolean) {
  const stagesComplete = count === AIDT_STEPS.length;
  return `已确认 ${count + Number(stagesComplete && Boolean(reportConfirmed))} / ${WORKSHOP_TILES.length} 步`;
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
  const Icon = icons[step.id - 1]!;
  const content = <>
    <span className={styles["tile-top"]}><Icon size={24} strokeWidth={1.5} aria-hidden /><span>{String(step.id).padStart(2, "0")}</span></span>
    <h2 id={`aidt-step-title-${step.id}`} className={styles["tile-title"]}>{step.title}</h2>
    <p id={`aidt-step-description-${step.id}`} className={styles["tile-summary"]}>{step.summary}</p>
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

export function WorkshopOverview({ action, feedback, children, projectName, progress, completed, current, reportConfirmed, testId = "aidt-dashboard" }: {
  projectName?: string; progress?: number; completed?: ReadonlySet<number> | null; current?: number; reportConfirmed?: boolean;
  action: ReactNode; feedback?: ReactNode; children: ReactNode; testId?: string;
}) {
  return <section className={styles.overview} aria-label="AIDT 设计思维" data-testid={testId}>
    <p className={styles.eyebrow}>AIDT · 设计思维</p>
    <header className={styles.hero}>
      <div><h1>设计思维七步工作坊</h1>{projectName && <strong>当前小组 · {projectName}</strong>}<p>从现场观察到项目报告{progress !== undefined && ` · ${workshopProgressLabel(progress, reportConfirmed)}`}</p></div>
      {action}
    </header>
    {feedback}
    <ol className={styles.rail} aria-label="七步进度">{WORKSHOP_TILES.map(s => <li key={s.id} data-done={s.id === 7 ? reportConfirmed : completed?.has(s.id)} aria-current={s.id === current ? "step" : undefined}>{String(s.id).padStart(2,"0")} {s.title}</li>)}</ol>
    <div className={styles.tiles}>{children}</div>
  </section>;
}

export function WorkshopReviewLink({ href }: { href: string }) {
  return <Link href={href} className={styles.primary} data-testid="aidt-review-completed">回顾成果<ArrowRight size={16} aria-hidden /></Link>;
}
