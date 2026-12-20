import { z } from "zod";
import { forMember, keyOf, readAnswer, type Item, type Entry } from "./questions";
import { pretty } from "./material";
import { profileSchema, type Expert } from "./catalog";
import type { StudioData, Summary } from "./studio-types";
const member = z.number().int().nonnegative();
const items = z.array(z.object({ id: z.string(), owner: member.nullable(), label: z.string(), text: z.string() }));
const entries = z.record(
  z.string(),
  z.object({ a: z.string(), question: z.string(), probe: z.string().optional(), follow: z.string().optional() }),
);
const payload = z
  .object({
    profiles: z.array(profileSchema),
    selected: z.array(member),
    expert: member,
    position: member,
    items,
    entries,
    drafts: z.record(z.string(), z.string()),
    planned: z.boolean(),
    locked: z.boolean(),
    generated: z.boolean(),
    version: z.number().int().positive(),
    history: z.array(z.object({ items, answers: entries, members: z.array(member), ver: z.number() })),
  })
  .refine((s) => {
    const known = (n: number) => Boolean(s.profiles[n]);
    return (
      s.selected.every(known) &&
      (!s.selected.length || s.selected.includes(s.expert)) &&
      s.items.every((q) => q.owner === null || s.selected.includes(q.owner)) &&
      s.history.every((h) => h.members.every(known))
    );
  });
export type SimState = z.infer<typeof payload>;
export const roleText = (p: Expert) =>
  pretty((p.role || p.category).replace(/^（[^）]*）\s*核心贡献：\s*/, "").replace(/\s*\n\s*/g, ""), 24);
const focus = (p: Expert) => pretty(p.focus.split(/[。\n]/)[0] || p.category, 40);
export function restore(data: StudioData): SimState | null {
  const value = data.payload;
  if (Object.keys(value).some((k) => k !== "expertId")) return payload.safeParse(value).data ?? null;
  const title = pretty(data.title, 50);
  const goal = pretty(data.brief, 60);
  return {
    profiles: [],
    selected: [],
    expert: 0,
    position: 0,
    items: [
      {
        id: "c0",
        owner: null,
        label: "关键决策",
        text: "在「" + title + "」中，哪一步最容易改变最终选择？谁会参与决定？",
      },
      { id: "c1", owner: null, label: "影响因素", text: "针对「" + goal + "」，你会先核实哪些影响因素？" },
      {
        id: "c2",
        owner: null,
        label: "其他解释",
        text: "还有哪些原因可能产生相同的结果？什么证据会推翻最初的判断？",
      },
    ],
    entries: {},
    drafts: {},
    planned: false,
    locked: false,
    generated: false,
    version: 1,
    history: [],
  };
}
export function answered(s: SimState) {
  return s.selected.flatMap((e) =>
    forMember(s.items, e).flatMap((q, i) => {
      const t = readAnswer(s.entries, e, q);
      return t ? [{ e, i, q, t }] : [];
    }),
  );
}
export function summary(s: SimState): Summary {
  return {
    people: s.selected.length,
    done: answered(s).length,
    total: s.selected.reduce((n, e) => n + forMember(s.items, e).length, 0),
    recordings: 0,
    roster: s.selected
      .map((i) => s.profiles[i]!.name)
      .join("、")
      .slice(0, 8192),
  };
}
export function revise(s: SimState, items: Item[], selected = s.selected): SimState {
  const answers: Record<string, Entry> = {};
  for (const e of selected)
    for (const q of forMember(items, e)) {
      const answer = readAnswer(s.entries, e, q);
      const before = s.items.find((old) => old.id === q.id);
      if (answer && before?.owner === q.owner) answers[keyOf(e, q)] = answer;
    }
  const expert = selected.includes(s.expert) ? s.expert : (selected[0] ?? 0);
  return {
    ...s,
    selected,
    expert,
    position: 0,
    items,
    entries: answers,
    locked: false,
    generated: false,
    history: s.locked
      ? [...s.history, { items: s.items, members: s.selected, answers: s.entries, ver: s.version }]
      : s.history,
    version: s.version + Number(s.locked),
  };
}
export function toggleMember(s: SimState, p: Expert, title: string): SimState {
  const before = s.selected.find((i) => s.profiles[i]!.id === p.id) ?? -1;
  if (s.selected.includes(before)) {
    const selected = s.selected.filter((n) => n !== before);
    return {
      ...revise(
        s,
        s.items.filter((q) => q.owner !== before),
        selected,
      ),
      planned: s.planned && !!selected.length,
    };
  }
  // Never recycle a removed index. Historical answers retain the original snapshot.
  const owner = s.profiles.length;
  const extra = [
    {
      id: "p" + owner + "-0",
      owner,
      label: "专业判断",
      text: "在「" + pretty(title, 40) + "」中，作为" + roleText(p) + "，你最希望先核实哪项风险？",
    },
    {
      id: "p" + owner + "-1",
      owner,
      label: "验证依据",
      text: "结合你在「" + focus(p) + "」上的经验，哪些记录能帮助验证你的判断？",
    },
  ];
  return { ...revise(s, [...s.items, ...extra], [...s.selected, owner]), profiles: [...s.profiles, p] };
}
export function guestAnswer(p: Expert, q: Item, title: string, probe?: string): string {
  const direction = focus(p);
  const subject = pretty(title, 40);
  if (probe)
    return (
      "对于「" +
      pretty(probe, 60) +
      "」，可以找两次结果相反的经历，核对「" +
      direction +
      "」是否发生变化，再判断它能否解释差异。"
    );
  const anchor = "以" + roleText(p) + "的视角，";
  if (q.id === "c0")
    return (
      anchor +
      "我会先复盘「" +
      subject +
      "」中的第一次关键选择，区分谁做决定、谁承担结果，再核对「" +
      direction +
      "」对双方的影响。"
    );
  if (q.id === "c1")
    return (
      anchor +
      "我关心的是「" +
      direction +
      "」。可以请使用者和决策者分别说明怎样才算成功，再核实二者的优先级是否不同。"
    );
  if (q.id === "c2")
    return (
      anchor +
      "另一种解释是现有方案已经足够方便。我会对比「" +
      subject +
      "」中继续使用和中途放弃两类经历，检查「" +
      direction +
      "」能否解释差异。"
    );
  return (
    anchor +
    "围绕「" +
    pretty(q.text, 55) +
    "」，我会请对方还原一次具体经历，再对照实际操作记录，核实「" +
    direction +
    "」在哪个环节影响了结果。"
  );
}
