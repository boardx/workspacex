export type Clip = {
  key: string;
  actor: string;
  q: string;
  txt: string;
  time: string;
  person: string;
  num: number;
  expert?: number;
  note?: string;
  probe?: string;
  follow?: string;
  scope?: "common" | "personal";
  questionId?: string;
};
export type Kind = "sim" | "single" | "group";
export type Row = { cells: string[]; refs?: string[] };
export type Section = {
  title: string;
  lines?: string[];
  head?: string[];
  rows?: Row[];
  quote?: string;
  refs?: string[];
  closing?: string;
  groups?: Clip[][];
};
export type ReportData = { title: string; lead: string; sections: Section[] };
const row = (a: string, b: string, c: string, ...refs: string[]): Row => ({ cells: [a, b, c], refs });
function questionSections(clips: Clip[]): Section[] {
  const shared = new Map<string, Clip[]>(),
    common: Clip[][] = [],
    personal: Clip[][] = [],
    other: Clip[][] = [];
  for (const c of clips) {
    if (c.scope === "personal") {
      personal.push([c]);
      continue;
    }
    if (c.scope !== "common") {
      other.push([c]);
      continue;
    }
    const id = c.questionId?.trim();
    const group = id ? shared.get(id) : undefined;
    if (group) group.push(c);
    else {
      const first = [c];
      common.push(first);
      if (id) shared.set(id, first);
    }
  }
  const sections: Section[] = [];
  if (common.length) sections.push({ title: "共有题对照", groups: common });
  if (personal.length) sections.push({ title: "专属题回答", groups: personal });
  if (other.length)
    sections.push({ title: "其他回答", lines: ["这些记录没有标明问题范围，按原题单独列出。"], groups: other });
  return sections;
}
export function individual(kind: Exclude<Kind, "group">, clips: Clip[], brief: string): ReportData {
  if (kind === "sim") {
    const questions = questionSections(clips);
    const groups = questions.flatMap((section) => section.groups ?? []);
    const shared = groups.filter((group) => group[0]?.scope === "common");
    const compared = shared.filter((group) => new Set(group.map((c) => c.person)).size > 1).length;
    const personal = clips.filter((c) => c.scope === "personal").length;
    const overview = [
      shared.length ? "有回答的共有题共 " + shared.length + " 道，其中 " + compared + " 道有多位专家作答。" : "",
      personal ? "另有 " + personal + " 条专属题回答，仅代表对应专家的模拟观点。" : "",
    ]
      .join("")
      .replace(/^另有/, "有");
    return {
      title: "从模拟回答中确定下一轮要验证的问题",
      lead: brief,
      sections: [
        ...(overview ? [{ title: "模拟范围", lines: [overview] }] : []),
        ...questions,
        {
          title: "后续验证",
          lines: [
            compared
              ? "先从同一问题下找出不同的解释，请有近期经历的受访者重演一次决策，再找一位选择不同的人，比较当时的限制。"
              : "请有近期经历的受访者重演一次决策，再核对专家提出的解释。当前回答不足以判断跨专家共识。",
          ],
        },
        {
          title: "方法与局限",
          lines: [
            "仅收录已生成的模拟回答。题号沿用每位专家的提纲顺序，未作答不表示认同或反对。数字专家观点只用于提出假设，不代表实际用户。",
          ],
        },
      ],
    };
  }
  const first = clips.find((v) => v.note?.trim()) || clips[0];
  if (!first) return {title:"本场访谈记录",lead:brief,sections:[]};
  return {
    title: "本场访谈记录与待核实的问题",
    lead: brief,
    sections: [
      {
        title: "访谈摘要",
        lines: [
          "本场纳入 " +
            clips.length +
            " 条已确认回答。" +
            (first.note ? "研究员的初步解读是「" + first.note + "」。" : "其余回答未纳入本次分析。"),
        ],
        quote: first.key,
      },
      {
        title: "回答与解读",
        head: ["受访者", "原始表述", "研究员笔记"],
        rows: clips.map((v) => row(v.actor, v.txt, v.note || "待补充", v.key)),
      },
      {
        title: "后续验证",
        lines: [
          "请受访者回忆一次做出相反选择的经历，逐项核对当时的任务、参与人和结果。确认同类现象是否也在其他场次出现。",
        ],
      },
      { title: "方法与局限", lines: ["仅收录本场校对确认的内容。单场自述无法推断整体发生率。"] },
    ],
  };
}

type GroupInput = { clips: Clip[]; brief: string; name: string; plannedPeople?: number; plannedAnswers?: number };
const countPeople = (clips: Clip[]) => new Set(clips.map((c) => c.person)).size;
const excerpt = (s: string, n = 40) => {
  const chars = Array.from(s.trim());
  return chars.length > n ? chars.slice(0, n).join("") + "…" : chars.join("");
};
const personLabel = (c: Clip) => [c.person, c.actor].filter(Boolean).join(" · ");
function collectedSummary({ name, clips, brief }: GroupInput, shared: Clip[][]): ReportData {
  const comparable = shared.filter((g) => countPeople(g) > 1);
  const ordered = [...comparable].sort((a, b) => countPeople(b) - countPeople(a));
  const focus = ordered[0] ?? shared[0];
  const people = [...new Set(clips.map((c) => c.person))];
  const highlights = people.map((code) => {
    const own = clips.filter((c) => c.person === code);
    return own.find((c) => c.note?.trim()) ?? focus?.find((c) => c.person === code) ?? own[0]!;
  });
  const note = highlights.find((c) => c.note?.trim());
  const lead = note
    ? "研究员在 " +
      note.person +
      " 的回答旁记录了「" +
      excerpt(note.note!, 62) +
      "」。这条解读适用于该次经历，仍需与其他人的实际选择对照。"
    : focus
      ? "围绕「" +
        excerpt(focus[0]!.q, 55) +
        "」，" +
        focus[0]!.person +
        " 提到“" +
        excerpt(focus[0]!.txt, 58) +
        "”。" +
        (countPeople(focus) > 1
          ? "以下对照同题回答，保留各人的原意。"
          : "这道题目前只有一人的回答，暂时无法比较。")
      : highlights.length
        ? "从 " +
          highlights[0]!.person +
          " 的回答“" +
          excerpt(highlights[0]!.txt, 52) +
          "”开始复核。现有回答缺少可直接对照的共有题。"
        : "当前没有已确认的回答，请返回校对。";
  const sections: Section[] = [];
  if (highlights.length)
    sections.push({
      title: "关键信息摘要",
      lines: brief.trim() ? ["研究目标　" + brief.trim()] : [],
      head: ["受访者", "回答摘录", "研究员笔记"],
      rows: highlights.map((c) =>
        row(
          personLabel(c),
          "“" + excerpt(c.txt, 74) + "”",
          c.note?.trim() ? excerpt(c.note, 70) : "暂无笔记",
          c.key,
        ),
      ),
      closing: "每人选取一条已确认回答，优先展示有笔记的片段。完整回答按问题列在下方。",
    });
  if (ordered.length) {
    const contrasts = ordered.map((g) => {
      const distinct = g.filter((c, i) => g.findIndex((v) => v.person === c.person) === i);
      const a = distinct[0]!;
      const variants = distinct.filter((c, i) => distinct.findIndex((v) => v.txt.trim() === c.txt.trim()) === i);
      const observation =
        variants.length > 1
          ? variants
              .slice(0, 3)
              .map((c) => c.person + " “" + excerpt(c.txt, 38) + "”")
              .join("\n")
          : "已收录的回答表述相同。";
      const notes = distinct.filter((c) => c.note?.trim()).slice(0, 2);
      const reading = notes.length
        ? notes.map((c) => c.person + " 笔记　" + excerpt(c.note!, 36)).join("\n")
        : variants.length > 1
          ? "核实这些人描述的是同一环节，还是不同任务下的经历。"
          : "追问各自的理由，确认相同表述是否指向相同经历。";
      return row(
        excerpt(a.q, 36) + "\n" + distinct.length + " 位作答",
        observation,
        reading,
        ...g.map((c) => c.key),
      );
    });
    sections.push({
      title: "同题差异与解释",
      head: ["共有题", "对照摘录", "解读与待核实处"],
      rows: contrasts,
      closing: "摘录用于定位值得比较的内容。措辞差异不等于观点相反，研究员笔记也不能代替受访者的原话。",
    });
  } else if (clips.length)
    sections.push({
      title: "同题差异与解释",
      lines: [
        "当前没有一道共有题收录了两位以上受访者的已确认回答。专属题只说明个人经历，无法判断其他人的选择是否相同。",
      ],
    });
  if (clips.length) {
    const partial = shared.find((g) => countPeople(g) < people.length);
    const target = partial ?? focus;
    const follow = partial
      ? "优先补访「" +
        excerpt(partial[0]!.q) +
        "」。缺少回答时，先核对是否已询问、能否用于分析，避免把未提及当作否定。"
      : ordered.length
        ? "请回答过「" +
          excerpt(ordered[0]![0]!.q) +
          "」的人分别还原当时的动作、限制与结果。保持任务条件一致，再比较选择。"
        : "从「" +
          excerpt((target?.[0] ?? highlights[0]!).q) +
          "」提炼一个适用于多人的中性问题，在其他受访者中补问。";
    sections.push({
      title: "下一步建议",
      lines: [
        follow,
        note
          ? "请 " +
            note.person +
            " 举一次做法不同的经历，复核研究员对该条回答的解释。如果相同条件下出现相反选择，收窄建议的适用范围。"
          : "先记录受访者明确说出的原因，再单独补充研究员解读。优先寻找能改变当前判断的相反经历。",
      ],
      refs: Array.from(
        new Set([...(target ?? [highlights[0]!]).slice(0, 2).map((c) => c.key), ...(note ? [note.key] : [])]),
      ),
    });
  }
  return { title: name + " · 综合访谈报告", lead, sections };
}

export function groupReport(input: GroupInput): ReportData {
  const { clips, plannedPeople, plannedAnswers } = input;
  const people = [...new Set(clips.map((c) => c.person))];
  const ordered = people.flatMap((id) => clips.filter((c) => c.person === id).sort((a, b) => a.num - b.num));
  const questions = questionSections(ordered);
  const shared = questions.flatMap((s) => s.groups ?? []).filter((g) => g[0]?.scope === "common");
  const personal = clips.filter((c) => c.scope === "personal");
  const data = collectedSummary(input, shared);
  const perPerson = people
    .map((code) => code + " · " + clips.filter((c) => c.person === code).length + " 条")
    .join("　");
  const scopeLine =
    "纳入受访者 " +
    people.length +
    " / " +
    (plannedPeople ?? people.length) +
    " 位　　已确认回答 " +
    clips.length +
    " / " +
    (plannedAnswers ?? clips.length) +
    " 条";
  data.sections.unshift({ title: "研究目标与范围", lines: [input.brief, scopeLine, perPerson] });
  if (clips.length) {
    const partial = shared.find((g) => countPeople(g) < people.length);
    const target = partial?.[0] ?? clips.find((c) => c.note?.trim()) ?? clips[0]!;
    data.sections.push({
      title: "行动安排与验证",
      head: ["优先次序", "建议负责与验证任务", "失败信号与应对"],
      rows: [
        row(
          "先验证",
          "研究员 · 围绕「" + excerpt(target.q, 32) + "」补访一位经历不同的受访者。",
          "如同一任务下出现相反选择，记录差异条件，收窄结论。",
          target.key,
        ),
        row(
          "再试验",
          "产品负责人 · 让受访者还原任务，再比较现用方式与候选方案。",
          "若完成结果没有改善，回看原始回答，重新确认目标与限制。",
          target.key,
        ),
      ],
    });
  }
  const coverage = [
    "本次" +
      (plannedPeople != null ? "计划访谈 " + plannedPeople + " 位，" : "") +
      "纳入 " +
      people.length +
      " 位受访者的 " +
      clips.length +
      " 条已确认回答" +
      (plannedAnswers != null ? "，计划回答 " + plannedAnswers + " 条" : "") +
      "。",
    "共有题中有 " +
      shared.filter((g) => countPeople(g) > 1).length +
      " 道可跨人对照。" +
      (personal.length
        ? "另收录 " + countPeople(personal) + " 位受访者的 " + personal.length + " 条专属题回答。"
        : ""),
    "只使用本项目已获授权且确认的回答。同一人按受访者代号计一次。未确认内容不参与分析，未作答不表示认同或反对。",
  ].join("");
  const boundary: Section = {
    title: "样本边界与局限",
    lines: [
      coverage,
      "时间点仅在记录中已有时显示，导出文件不含音频。",
      "本页按回答和研究员笔记整理，结论需由研究员复核。" + "这些经历无法代表总体比例，也不能单独证明因果关系。",
    ],
  };
  return { ...data, sections: [...data.sections, boundary, ...questions] };
}
