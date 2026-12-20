import { z } from "zod";
import { forMember, keyOf, validPlan, type Item, type Entry, type Snapshot } from "./questions";
import type { Clip } from "./research";
import type { StudioData, Summary } from "./studio-types";
import { topicExcerpt } from "./material";

// The API stores a private working copy. Parse it before using participant IDs
// as indexes. Audio URLs always come from this browser, never from a payload.
const participantId = z.number().int().min(0).max(8191);
const sound = z.object({
  id: z.string().uuid(),
  name: z.string(),
  duration: z.number().nonnegative(),
  bytes: z.number().int().positive(),
});
const note = z.object({
  text: z.string(),
  time: z.string(),
  idea: z.string(),
  confirmed: z.boolean(),
  prior: z.string().optional(),
  changed: z.boolean().optional(),
});
const person = z.object({
  id: participantId,
  code: z.string().trim().min(1).max(12),
  role: z.string().trim().min(1).max(24),
  focus: z.string(),
  consent: z.boolean(),
  rows: z.record(note),
  file: sound.optional(),
  question: z.string().optional(),
});
const question = z.object({
  id: z.string().min(1),
  owner: participantId.nullable(),
  label: z.string(),
  text: z.string(),
});
const history = z.object({
  ver: z.number().int().positive(),
  members: z.array(participantId).min(1),
  items: z.array(question),
  answers: z.record(z.object({ a: z.string(), question: z.string() })),
});
const schema = z.object({
  members: z.array(person),
  items: z.array(question),
  locked: z.boolean(),
  generated: z.boolean(),
  past: z.array(history),
  who: participantId,
});
export type Sound = z.infer<typeof sound>;
export type Note = z.infer<typeof note>;
export type Person = z.infer<typeof person>;
export type Study = z.infer<typeof schema>;
export const blank: Note = { text: "", time: "", idea: "", confirmed: false };

export function personal(p: Person): Item[] {
  const focus = p.focus || p.role + "的日常工作";
  return [
    {
      id: "p" + p.id + "-0",
      owner: p.id,
      label: "具体经历",
      text: "在「" + focus + "」这件事上，你上次遇到的困难是什么？",
    },
    {
      id: "p" + p.id + "-1",
      owner: p.id,
      label: "个人判断",
      text: "作为" + p.role + "，你当时怎样判断这件事已经解决了？",
    },
  ];
}

export function readStudy(data: StudioData): Study | null {
  if (Object.keys(data.payload).length === 0) {
    return {
      members: [],
      past: [],
      who: 0,
      locked: false,
      generated: false,
      items: [
        {
          id: "c0",
          owner: null,
          label: "经历背景",
          text: "请回忆最近一次与「" + topicExcerpt(data.brief) + "」有关的经历，当时想完成什么？",
        },
        { id: "c1", owner: null, label: "操作过程", text: "你当时是怎么开始的？可以按顺序讲讲吗？" },
        { id: "c2", owner: null, label: "判断依据", text: "在哪一步你需要作出选择？当时考虑了什么？" },
        { id: "c3", owner: null, label: "后续结果", text: "之后你是怎么处理的，结果怎么样？" },
      ],
    };
  }
  const parsed = schema.safeParse(data.payload);
  if (!parsed.success) return null;
  const study = parsed.data;
  const ids = study.members.map((p) => p.id);
  if (
    new Set(ids).size !== ids.length ||
    new Set(study.members.map((p) => p.code.toLowerCase())).size !== ids.length ||
    new Set(study.items.map((q) => q.id)).size !== study.items.length ||
    study.items.some((q) => q.owner !== null && !ids.includes(q.owner)) ||
    (study.locked && !validPlan(study.items, ids))
  )
    return null;
  return study;
}

// The same projection supplies the progress card, coverage matrix and report.
// Unconfirmed text can never become a report citation.
export function projectStudy({ items, members, locked }: Study) {
  const answers: Record<string, Entry> = {};
  const clips: Clip[] = [];
  const stats = members.map((p) => {
    const qs = forMember(items, p.id);
    let got = 0,
      confirmed = 0;
    qs.forEach((q, i) => {
      const n = p.rows[q.id];
      if (!n?.text.trim()) return;
      got++;
      if (!p.consent) return;
      answers[keyOf(p.id, q)] = { a: n.text, question: q.text };
      if (!n.confirmed) return;
      confirmed++;
      clips.push({
        key: p.code + "-" + (i + 1),
        person: p.code,
        actor: p.role,
        num: i + 1,
        txt: n.text,
        time: n.time,
        q: q.text,
        note: n.idea,
        questionId: q.id,
        scope: q.owner === null ? "common" : "personal",
      });
    });
    return { p, qs, got, confirmed, total: qs.length, complete: confirmed > 0 && confirmed === qs.length };
  });
  const summary: Summary = {
    people: members.length,
    done: clips.length,
    total: stats.reduce((n, x) => n + x.total, 0),
    recordings: members.filter((p) => p.file && p.consent).length,
    roster: members
      .map((p) => p.code + " " + p.role)
      .join(" ")
      .slice(0, 8192),
  };
  const covered = stats.filter((x) => x.confirmed > 0).length;
  const canGenerate = locked && covered >= (members.length > 1 ? 2 : 1);
  return { answers, stats, clips, summary, covered, canGenerate };
}

// Keep only answers whose question, participant and scope all still match.
// On the first change to a confirmed guide, preserve the prior version once.
export function reviseStudy(db: Study, bank: Item[], people = db.members): Study {
  const past: Snapshot[] = db.locked
    ? [
        ...db.past,
        {
          ver: db.past.length + 1,
          items: db.items,
          members: db.members.map((p) => p.id),
          answers: projectStudy(db).answers,
        },
      ]
    : db.past;
  const changed = people.map((m) => {
    const valid = forMember(bank, m.id).filter((q) =>
      db.items.some((prev) => prev.id === q.id && prev.text === q.text && prev.owner === q.owner),
    );
    const rows: Record<string, Note> = {};
    for (const q of valid) {
      const n = m.rows[q.id];
      if (n) rows[q.id] = n;
    }
    return { ...m, rows };
  });
  return { ...db, items: bank, members: changed, locked: false, generated: false, past };
}

export function toggleConsent(db: Study, person: Person): Study {
  const rows = Object.fromEntries(
    Object.entries(person.rows).map(([key, n]) => [key, { ...n, confirmed: false }]),
  );
  const members = db.members.map((p) => (p.id === person.id ? { ...p, consent: !p.consent, rows } : p));
  // Revoked answers must not be exposed in historical guide previews.
  const past = person.consent
    ? db.past.map((s) => ({
        ...s,
        answers: Object.fromEntries(
          Object.entries(s.answers).filter(([key]) => !key.startsWith(person.id + "|")),
        ),
      }))
    : db.past;
  return { ...db, members, past, generated: false };
}
