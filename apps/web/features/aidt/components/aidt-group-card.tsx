import Link from "next/link";
import type { AidtGroupSummary } from "@repo/contracts/aidt-groups";
import styles from "./aidt-group-card.module.css";

type Props = {
  group: AidtGroupSummary;
  projectName: string;
  courseTags: readonly string[];
  names: ReadonlyMap<string, string>;
  mine: boolean;
  en: boolean;
  href: string;
  saving: boolean;
  onJoin?: () => void;
  onAssign?: () => void;
};

// Same six design-thinking colors and name hash as the Studio lobby.
const colors = [
  ["#4f46e5", "#6366f1"], ["#2563eb", "#60a5fa"], ["#16a34a", "#22c55e"],
  ["#ea580c", "#f59e0b"], ["#e11d48", "#f97316"], ["#991b1b", "#dc2626"],
] as const;

function palette(seed: string) {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
  return colors[(hash >>> 0) % colors.length]!;
}

const updated = new Intl.DateTimeFormat("sv-SE", {
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});

function Cover({ group, mine, en }: Pick<Props, "group" | "mine" | "en">) {
  const [from, to] = mine ? colors[5] : palette(group.id);
  // Numbered groups would otherwise all have the same 第 or G on their cover.
  const ordinal = group.name.match(/^第\s*([一二三四五六七八九十百零〇两0-9]{1,3})\s*组/u)?.[1]
    ?? group.name.match(/^Group\s+(\d{1,3})\b/i)?.[1];
  return <div className={styles.cover}>
    <svg viewBox="0 0 640 360" fill="white" aria-hidden="true"
      style={{ background: `linear-gradient(to bottom right, ${from}, ${to})` }}>
      <polygon points="498,-30 602,30 602,150 498,210 394,150 394,30" opacity=".12" />
      <polygon points="560,180 629,220 629,300 560,340 491,300 491,220" opacity=".1" />
      <polygon points="99,210 177,255 177,345 99,390 21,345 21,255" opacity=".08" />
      <polygon points="330,-6 370,17 370,63 330,86 290,63 290,17" opacity=".1" />
      <text x="54" y="226" fontSize={ordinal?.length === 3 ? 118 : 150} fontWeight="800" opacity=".92">{ordinal ?? Array.from(group.name)[0]}</text>
    </svg>
    {mine && <span className={styles.badge}>{en ? "My group" : "我的小组"}</span>}
  </div>;
}

function Members({ group, names, en }: Pick<Props, "group" | "names" | "en">) {
  const members = group.memberIds.map(id => ({ id, name: names.get(id)?.trim() || (en ? "Member" : "组员") }));
  const more = members.slice(4);
  return <div className={styles.members}>
    {!members.length && (en ? "No members yet" : "尚未分配组员")}
    {members.slice(0, 4).map(({ id, name }) => <span key={id} className={styles.member} title={name}>
      <span aria-hidden="true" style={{ backgroundColor: palette(name)[0] }}>{Array.from(name)[0]}</span>
      <span>{name}</span>
    </span>)}
    {more.length > 0 && <details className={styles.more}>
      <summary aria-label={en ? `${more.length} more members` : `另有 ${more.length} 位组员`}>+{more.length}</summary>
      <p>{more.map(m => m.name).join(en ? ", " : "、")}</p>
    </details>}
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

export function AidtGroupCard({ group, projectName, courseTags, names, mine, en, href, saving, onJoin, onAssign }: Props) {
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
      <Members group={group} names={names} en={en} />
      <div className={styles.tags}>
        {(courseTags.length ? courseTags.slice(0, 3) : ["Design Thinking"]).map(tag =>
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
        {onAssign && <button className={styles.assign} disabled={saving} onClick={onAssign}>{en ? "Assign" : "分配组员"}</button>}
      </div>
    </div>
  </li>;
}
