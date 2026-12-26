import { AidtCoverPreview } from "./aidt-cover-picker";
import Link from "next/link";
import type { AidtGroupSummary } from "@repo/contracts/aidt-groups";
import styles from "./aidt-group-card.module.css";

type Props = {
  group: Pick<AidtGroupSummary, "description" | "task" | "scenario" | "tags" | "cover" | "id" | "name" | "canOpen" | "updatedAt" | "completedSteps" | "reported">;
  projectName: string;
  courseTags: readonly string[];
  mine: boolean;
  en: boolean;
  href: string;
  saving: boolean;
  onJoin?: () => void;
};

const updated = new Intl.DateTimeFormat("sv-SE", {
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});

function Cover({ group, mine, en }: Pick<Props, "group" | "mine" | "en">) {
  return <div className={styles.cover}>
    <AidtCoverPreview value={group.cover || ""} name={group.name} seed={group.id} mine={mine} className="h-full w-full" />
    {mine && <span className={styles.badge}>{en ? "My group" : "我的小组"}</span>}
  </div>;
}

function Progress({ done, en }: { done: number; en: boolean }) {
  return <div className={styles.progress} role="progressbar" aria-label={en ? "Design steps completed" : "累计完成设计步骤"}
    aria-valuemin={0} aria-valuemax={6} aria-valuenow={done}>
    {Array.from({ length: 6 }, (_, i) => <svg key={i} viewBox="0 0 24 26" aria-hidden="true">
      <polygon points="12,1 23,7 23,19 12,25 1,19 1,7"
        fill={i < done ? "#22c55e" : "#e5e7eb"} stroke={i < done ? "#16a34a" : "#d1d5db"} />
      {i < done
        ? <path d="M7.5 13.2l3 3 6-6.4" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        : <text x="12" y="16.6" textAnchor="middle" fontSize="9.5" fill="#737987">{i + 1}</text>}
    </svg>)}
    <span>{done}/6</span>
  </div>;
}

export function AidtGroupCard({ group, projectName, courseTags, mine, en, href, saving, onJoin }: Props) {
  const status = group.reported ? (en ? "Report done" : "已成稿")
    : group.completedSteps === 6 ? (en ? "Report pending" : "待确认报告") : (en ? "In progress" : "进行中");
  const heading = <>
    <Cover group={group} mine={mine} en={en} />
    <h3 className={styles.name} title={group.name}>{group.name}</h3>
  </>;

  return <li className={styles.card} data-mine={mine}>
    {group.canOpen ? <Link href={href} prefetch={false}>{heading}</Link> : heading}
    <div className={styles.body}>
      <div className={styles.project} title={projectName}>{projectName}</div>
      {group.description && <p className="break-words text-13">{group.description}</p>}
      {group.task && <p className="break-words text-13">{en ? "Task" : "任务"} · {group.task}</p>}
      {group.scenario && <p className="break-words text-13">{en ? "Scenario" : "负责场景"} · {group.scenario}</p>}
      <div className={styles.tags}>
        {(group.tags?.length ? group.tags : courseTags.length ? courseTags.slice(0, 3) : ["Design Thinking"]).map(tag =>
          <span key={tag} title={tag}>#{tag}</span>)}
        <span>#{status}</span>
      </div>
      <div className={styles.foot}>
        <Progress done={group.completedSteps} en={en} />
        <time dateTime={group.updatedAt}>{updated.format(new Date(group.updatedAt))}</time>
      </div>
      <div className={styles.actions}>
        {group.canOpen ? <Link className={styles.open} href={href} aria-label={en ? "Open workshop" : "进入工作坊"}>
          {en ? "Open" : "进入"}
        </Link> : onJoin ? <button className={styles.open} disabled={saving} onClick={onJoin}>
          {en ? "Join group" : "加入小组"}
        </button> : <span>{en ? "Group members only" : "仅本组成员可进入"}</span>}
      </div>
    </div>
  </li>;
}
