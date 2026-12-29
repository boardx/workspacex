import { completedWorkshopSteps, workshopSteps } from "../../../../aidt-studio/web/groupProgress";
import { AidtCoverPreview } from "./aidt-cover-picker";
import { useState } from "react";
import Link from "next/link";
import { ChevronDown, Pencil, UsersRound } from "lucide-react";
import type { AidtGroupSummary } from "@repo/contracts/aidt-groups";
import type { NonWorkshopMemberEntry } from "@/lib/live-project-collaborators";
import { groupMemberName } from "../lib/aidt-group-member-name";
import styles from "./aidt-group-card.module.css";

type Props = {
  group: AidtGroupSummary;
  projectName: string;
  membersById: ReadonlyMap<string, NonWorkshopMemberEntry>;
  mine: boolean;
  createdByMe: boolean;
  en: boolean;
  href: string;
  saving: boolean;
  onJoin?: () => void;
  onEdit?: () => void;
};

const updated = new Intl.DateTimeFormat("sv-SE", {
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});

function Cover({ group, mine, createdByMe, en }: Pick<Props, "group" | "mine" | "createdByMe" | "en">) {
  return <div className={styles.cover}>
    <AidtCoverPreview value={group.cover || ""} name={group.name} mine={mine} className="h-full w-full" />
    {createdByMe && <span className={`${styles.badge} ${styles.creator}`}>{en ? "Created by me" : "我创建的"}</span>}
    {mine && <span className={styles.badge}>{en ? "My group" : "我的小组"}</span>}
  </div>;
}

function Progress({ done, en }: { done: number; en: boolean }) {
  return <div className={styles.progress} role="progressbar" aria-label={en ? "Design steps completed" : "累计完成设计步骤"}
    aria-valuemin={0} aria-valuemax={workshopSteps} aria-valuenow={done}>
    {Array.from({ length: workshopSteps }, (_, i) => <svg key={i} viewBox="0 0 24 26" aria-hidden="true">
      <polygon points="12,1 23,7 23,19 12,25 1,19 1,7"
        fill={i < done ? "#22c55e" : "#e5e7eb"} stroke={i < done ? "#16a34a" : "#d1d5db"} />
      {i < done
        ? <path d="M7.5 13.2l3 3 6-6.4" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        : <text x="12" y="16.6" textAnchor="middle" fontSize="9.5" fill="#737987">{i + 1}</text>}
    </svg>)}
    <span>{done}/{workshopSteps}</span>
  </div>;
}

function GroupMembers({ group, membersById, en }: Pick<Props, "group" | "membersById" | "en">) {
  const [expanded, setExpanded] = useState(false);
  const count = group.memberIds.length;
  const shown = expanded ? group.memberIds : group.memberIds.slice(0, 3);
  const label = en ? `${count} member${count === 1 ? "" : "s"}` : `${count} 人`;
  return <div className={styles.members}>
    <UsersRound size={16} aria-hidden />
    {!count ? <span>{en ? "No members yet" : "暂无成员"}</span> : <>
      <div className={styles.names}>
        {shown.map((id, i) => <span key={id}>
          {i > 0 && (en ? ", " : "、")}{groupMemberName(membersById.get(id), en)}
        </span>)}
        {!expanded && count > shown.length && "…"}
      </div>
      {count > 3 ? <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? (en ? "Less" : "收起") : label}<ChevronDown size={14} aria-hidden />
      </button> : <span className={styles.count}>{label}</span>}
    </>}
  </div>;
}

export function AidtGroupCard({ group, projectName, membersById, mine, createdByMe, en, href, saving, onJoin, onEdit }: Props) {
  const reportStatus = group.reported ? (en ? "Report done" : "已成稿")
    : group.completedSteps === 6 ? (en ? "Report pending" : "待确认报告") : null;
  const heading = <>
    <Cover group={group} mine={mine} createdByMe={createdByMe} en={en} />
    <h3 className={styles.name} title={group.name}>{group.name}</h3>
  </>;

  return <li className={styles.card} data-mine={mine}>
    {group.canOpen ? <Link href={href} prefetch={false}>{heading}</Link> : heading}
    <div className={styles.body}>
      <div className={styles.project} title={projectName}>{projectName}</div>
      {group.description && <p className="break-words text-13">{group.description}</p>}
      {group.task && <p className="break-words text-13">{en ? "Task" : "任务"} · {group.task}</p>}
      {group.scenario && <p className="break-words text-13">{en ? "Scenario" : "负责场景"} · {group.scenario}</p>}
      {!!group.tags?.length && <div className={styles.tags}>
        {group.tags.map(tag => <span key={tag} title={tag}>#{tag}</span>)}
      </div>}
      <GroupMembers group={group} membersById={membersById} en={en} />
      <div className={styles.foot}>
        <Progress done={completedWorkshopSteps(group.completedSteps, group.reported)} en={en} />
        {reportStatus && <span className={styles.report}>{reportStatus}</span>}
        <time dateTime={group.updatedAt}>{updated.format(new Date(group.updatedAt))}</time>
      </div>
      <div className={styles.actions}>
        {group.canOpen ? <Link className={styles.open} href={href} aria-label={en ? "Open workshop" : "进入工作坊"}>
          {en ? "Open workshop" : "进入工作坊"}
        </Link> : onJoin ? <button className={styles.open} disabled={saving} onClick={onJoin}>
          {en ? "Join group" : "加入小组"}
        </button> : <span>{en ? "Group members only" : "仅本组成员可进入"}</span>}
        {onEdit && <button type="button" className={styles.edit} disabled={saving} onClick={onEdit} aria-label={(en ? "Edit group " : "编辑小组 ") + group.name}>
          <Pencil size={14} aria-hidden />{en ? "Edit group" : "编辑小组"}
        </button>}
      </div>
    </div>
  </li>;
}
