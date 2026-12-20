import type { Deep } from "./deep-model";
import type { Clip, Kind } from "./research";

// Cues choose a line of inquiry, never a sentiment, a vote or an established cause.
const cues = {
  sparse: {
    cue: /^(?:嗯+|对|是的?|不是|没有|不知道|不清楚|没印象|不了解|记不清了?|不确定|同意|不同意|yes|no|unknown|n\/a)?[\s。！？、.!?~-]*$/i,
    focus: "缺失的情境",
    question: "怎样补问才能还原当时的情况？",
    measure: { name: "具体经历覆盖", calc: "分别记录两种问法下能说清情境、行为与结果的访谈数。", trap: "主动跳过的问题要单列，不能为了凑齐细节而引导回答。" },
    ask: "你有亲自经历过这件事吗？如果有，请从最近一次开始讲起。",
    test: "先区分没有经历、记不清和不方便回答。只在当事人愿意时补问具体过程。",
    challenge: "若当事人没有参与这件事，改向直接经手人了解情况。",
    change: "改用具体事件提问",
    benefit: "让能回忆起具体经历的人交代条件、行动和结果。",
    trade: "过度提示可能引导回答，应允许受访者跳过问题。",
  },
  exception: {
    cue: /反例|除非|例外|相反|未必|并非|否则|另一种解释|推翻|unless|exception/i,
    focus: "适用边界",
    question: "什么情况下，原有判断会失效？",
    measure: { name: "例外情境下的回退", calc: "按预先定义的条件分组，分别记录原本达标、调整后未达标的任务及原因。", trap: "看过结果再划分组别，很容易把偶然差异当成规律。" },
    ask: "能举一次条件相似、最后选择却不同的例子吗？",
    test: "把成立和不成立的两次经历放在一起，逐项核对不同条件。",
    challenge: "若同一条件下结果仍相反，重新检查任务目的和参与角色。",
    change: "按条件分流",
    benefit: "只对满足条件的任务调整处理方式，其余保留原选择。",
    trade: "需要在决策前准确识别条件，错误分流可能让少数情境受损。",
  },
  workaround: {
    cue: /改用|改成|转而|转用|换成|绕过|替代|单独发|instead|switched/i,
    focus: "替代路径",
    question: "换一种做法能解决问题，还是只转移了工作？",
    measure: { name: "换用其他路径后的完成率", calc: "通过其他路径完成的任务数除以尝试换路径的任务数。", trap: "换路径的人可能面对更复杂的任务，须按难度分组复核。" },
    ask: "你当时考虑过哪些做法？最后选了哪一种，结果如何？",
    test: "并排记录原做法和替代做法的结果、耗时与后续返工。",
    challenge: "若换了路径仍无法完成，优先查两条路径共有的限制。",
    change: "保留替代入口",
    benefit: "让有不同约束的人选择更合适的交付方式。",
    trade: "多入口可能增加理解成本，还会把同一任务的记录分散到不同位置。",
  },
  rework: {
    cue: /退回|补齐|补交|重填|返工|缺少|重新确认|rework|resubmit/i,
    focus: "退回与返工",
    question: "返工发生在提交前就能检查的环节吗？",
    measure: { name: "可预防的退回率", calc: "按相同任务类型统计提交时已能识别的缺项所致退回件数，除以提交总件数。", trap: "把提交后才变更的要求单列，避免把所有退回都算作疏漏。" },
    ask: "最近一次退回时，对方要求补什么？你最早在什么时候能拿到这些信息？",
    test: "找一份退回记录和一份一次通过的记录，对照提交当时已知的要求，标出最早能发现缺项的步骤。",
    challenge: "若要求在提交后才变化，提前检查无法减少这类退回，应先查要求如何传达。",
    change: "提交前核对必要信息",
    benefit: "在发起人仍能补充资料时发现缺项，减少往返等待。",
    trade: "对特殊情况设置统一的强制项可能拦住本来可以通过的申请。",
  },
  ownership: {
    cue: /谁做决定|决定者|拍板|否决|谁承担|决策者|decision maker/i,
    focus: "决策权与责任",
    question: "决定方案和承担结果的是同一个人吗？",
    measure: { name: "决策后重议率", calc: "按决策角色分组，将确认后因遗漏关键意见而重议的事项数除以同组已确认事项数。", trap: "因外部条件变化而重议的事项要单列。" },
    ask: "上次谁先提出方案？最后是谁改变或确认了决定，当时有哪些不同意见？",
    test: "沿一次实际决策的时间线，分别找出提议人、最终决定人和结果承担人，核对谁改变了方案。",
    challenge: "若角色重合且意见一致，优先核对当时可选方案、预算与时间限制。",
    change: "提前确认决策角色",
    benefit: "关键意见能在不可逆的选择发生前被听到。",
    trade: "过早把所有相关人都拉入讨论会拖慢简单决定。",
  },
  obstacle: {
    cue: /等待|卡住|中断|放弃|停下|不能|无法|没法|麻烦|反复|耗时|失败|担心|风险|waited|stuck|failed/i,
    focus: "中断风险",
    question: "在哪一步介入才可能避免中断？",
    measure: { name: "中断后恢复率", calc: "中断后恢复并完成的任务数除以所有中断任务数。", trap: "区分主动暂停复核与被迫等待。减少必要的复核可能增加错误。" },
    ask: "当时到了哪一步？接下来你做了什么？",
    test: "标出第一次停顿，核对当时缺的信息、等待的人和最后的结果。",
    challenge: "若停顿是在主动防错，先检查取消确认会带来什么代价。",
    change: "提前提示限制",
    benefit: "把可能影响下一步的条件提前展示，让操作者有时间做选择。",
    trade: "频繁提示可能打断熟练操作，提示本身也不能解除外部限制。",
  },
  reason: {
    cue: /因为|由于|取决于|导致|只有|只要|因此|如果|若|because|depends on/i,
    focus: "判断依据",
    question: "改变一个条件，最终选择会跟着变吗？",
    measure: { name: "决定改变率", calc: "只改变待核实条件，记录配对任务中选择发生改变的比例。", trap: "选择改变不等于结果改善，仍要检查交付质量。" },
    ask: "你当时根据什么做了决定？后来怎样知道它是否奏效？",
    test: "寻找只有所述条件不同的两次经历，分别核对选择和结果。",
    challenge: "若改变条件后结果相同，需查是否存在更早的决定因素。",
    change: "先核对前提",
    benefit: "在做决定前给出相关信息，让需要核实的人少走一次回头路。",
    trade: "如果决定早已作出，新信息可能来得太迟，增加无效步骤。",
  },
  intent: {
    cue: /希望|愿意|应该|我会|建议|想要|最好|可以考虑|would|prefer/i,
    focus: "意愿与行动",
    question: "有了真实选择，表达的偏好还会兑现吗？",
    measure: { name: "偏好兑现率", calc: "在事先表达偏好且有选择机会的人中，记录实际采用该做法的人数占比。", trap: "排除系统默认代选的情况，另列没有选择机会的人数。" },
    ask: "最近一次遇到类似情况时，你实际选择了哪种做法？",
    test: "先观察不提供提示时的自然选择，再询问理想做法，分别记录。",
    challenge: "若实际选择与设想不同，先核对当时的时间、资源和责任约束。",
    change: "试用可选方案",
    benefit: "让参与者在现实约束下主动选择，观察表达的偏好能否兑现。",
    trade: "试用的新鲜感会影响首次选择，需要在后续任务中再次核实。",
  },
};
const lenses = Object.values(cues);
const general = {
  focus: "结果标准",
  question: "执行者与接收者对完成标准的理解一致吗？",
  measure: { name: "验收一致率", calc: "两位评审独立给出相同判断的任务数除以双方都评过的任务数。", trap: "分别复核都通过与都未通过的情况。判断一致也可能同时漏掉关键要求。" },
  ask: "请带我回顾一次具体经历。你怎么判断事情已经办完了？",
  test: "让执行人和接收结果的人独立说明什么算完成，再核对实际产出。",
  challenge: "若双方标准一致仍有差异，转查执行过程中的信息和资源条件。",
  change: "明确交付标准",
  benefit: "在开始前约定什么算完成，减少交付后的反复确认。",
  trade: "过早统一标准可能忽略例外任务，需要允许标记不适用的情形。",
};

const excerpt = (value: string, max: number) => {
  const chars = Array.from(value.trim().replace(/\s+/g, " "));
  return chars.length <= max ? chars.join("") : chars.slice(0, max - 1).join("") + "…";
};

function extract(c: Clip, n: number, simulation: boolean) {
  // Never normalize or add ellipses inside a quotation. n stays tied to the
  // original source index even if ranking/filtering changes the display order.
  const raw = c.txt.trim();
  // Omit the repeated guest simulation prompt before detecting sentence boundaries.
  const text = simulation && raw.replace(/^以[^，]{1,60}的视角，我会先复盘「[^」]+」中的/u, "") || raw;
  const lens = lenses.find((l) => l.cue.test(text));
  const at = lens ? text.search(lens.cue) : 0;
  const start = text.slice(0, at).split(/[。！？\n]/u).pop() ?? "";
  const end = text.slice(at).match(/^[^。！？\n]*[。！？]?/u)?.[0] ?? "";
  // For a long statement, prefer the clause containing the cue. This avoids
  // clipping a name in half or repeating the same introduction for each role.
  const clause = start.split(/[，；]/u).pop() ?? "";
  const before = Array.from(start).length > 36 ? clause : start;
  const window = Array.from(before).slice(-36).join("") + end;
  const candidate = Array.from(window).slice(0, 72).join("");
  const boundary = Math.max(candidate.lastIndexOf("，"), candidate.lastIndexOf("；"));
  const quote = (candidate.length < window.length && boundary > before.length ? candidate.slice(0, boundary) : candidate).trim();
  const clean = quote.replace(/^[」”』，、。；]+/u, "").trim();
  return { c, n, quote: clean || quote, lens: lens ?? general };
}
type Source = ReturnType<typeof extract>;

function comparison(sources: Source[]) {
  // Distinct owners of the same saved common question. Similar wording
  // across personal questions, or across guide revisions, is insufficient.
  const questions = new Map<string, Map<string, Source>>();
  for (const src of sources) {
    const { scope, questionId, person, q } = src.c;
    if (scope !== "common" || !questionId?.trim() || !q.trim() || !person.trim()) continue;
    const key = JSON.stringify([questionId, q.trim()]);
    const group = questions.get(key) ?? new Map<string, Source>();
    if (!group.has(person.trim())) group.set(person.trim(), src);
    questions.set(key, group);
  }
  let largest: Source[] = [];
  let count = 0;
  for (const group of questions.values()) {
    if (group.size < 2) continue;
    count++;
    if (group.size > largest.length) largest = Array.from(group.values());
  }
  return { count, largest };
}

function identify(c: Clip, sim: boolean) {
  return sim ? excerpt(c.actor.split(" · ")[0]?.trim() || c.person.trim() || "数字专家", 22) : excerpt(c.person.trim() || "受访者", 16);
}

function topicFor(name: string, brief: string, first: Clip) {
  const title = [name, brief, first.q].map((s) => s.trim()).find((s) =>
    s && !/^(?:未命名(?:访谈)?|测试|test|untitled)[\s\d-]*$/i.test(s) && !s.includes("未命名访谈"),
  );
  return title ? excerpt(title, 48) : "待确认的访谈主题";
}

// Caller supplies only the matching, permitted answers of a frozen guide.
// This is a local reading aid, not a replacement for a successful model result.
export function localAnalysis(kind: Kind, clips: Clip[], name: string, brief: string): Deep {
  const sources = clips.flatMap((c, i) => c.txt.trim() ? [extract(c, i + 1, kind === "sim")] : []);
  if (!sources.length) throw new RangeError("没有可供分析的回答");
  const sim = kind === "sim";
  const people = new Set(sources.map((s) => s.c.person.trim())).size;
  const { largest, count } = comparison(sources);
  const pool = largest.length ? largest : sources;
  const concrete = pool.filter((s) => s.lens !== cues.sparse);
  const lead = concrete.find((s) => s.lens !== general) ?? concrete[0] ?? pool[0]!;
  const peers = largest.filter((s) => s !== lead);
  const peer = peers.find((s) => s.lens !== cues.sparse && s.c.txt.trim() !== lead.c.txt.trim()) ?? peers[0];
  const personal = sources.find((s) => s.c.scope === "personal");
  const follow = sources.find((s) => s.c.follow?.trim());
  const exception = sources.find((s) => s.lens === cues.exception);
  const selected = new Set<Source>([lead]);
  for (const candidate of [peer, exception, personal, follow, ...peers, ...sources]) {
    if (selected.size === 5) break;
    if (candidate) selected.add(candidate);
  }

  const topic = topicFor(name, brief, lead.c);
  const question = excerpt(lead.c.q.includes("未命名访谈") || lead.c.q.includes("「") ? topic : lead.c.q || topic, 42);
  const who = identify(lead.c, sim);
  const lens = lead.lens;
  const ids = peer ? [lead.n, peer.n] : [lead.n];
  const same = peer && peer.c.txt.trim() === lead.c.txt.trim();
  const viewpoint = sim ? "模拟观点" : "已确认回答";
  const authors = sim ? "数字专家" : "受访者";
  const contrast = peer
    ? same
      ? "同题回答用词一致，仍需分别核对理由及成立条件。"
      : "两份同题回答的完整表述有差别。" + (peer.lens !== lens
        ? "复核 " + who + " 的回答时关注" + lens.focus + "，复核 " + identify(peer.c, sim) + " 的回答时关注" + peer.lens.focus + "。"
        : "先核实各自面对的约束，再判断建议是否冲突。")
    : people > 1
      ? "现有材料没有两位不同参与者回答的同一道共有题。补问前不能比较立场。"
      : "材料来自同一人，多条回答不能当成相互独立的佐证。";
  const alternate = Array.from(selected).find((s) => s.lens !== lens);
  const second = alternate?.lens ?? (lens !== general ? general : cues.reason);
  const focusLabel = excerpt(question, 28);
  const phrase = (src: Source) => {
    const body = (sim ? src.quote.replace(/^以[^，]{1,28}的视角，/u, "") : src.quote).replace(/[。！？]$/u, "") || src.quote;
    const short = sim && body.split(/，再核对「/u)[0] || body;
    return "“" + short + "”";
  };
  const anchor = phrase(lead);
  const sparse = !concrete.length;
  const next = sparse ? "这道题的回答不足以还原当时的情境，先补问最近一次具体经历。"
    : (sim ? "验证这项模拟观点时，" : "建议") + lens.test;

  return {
    title: topic,
    headline: sparse ? "先补问具体经历，再判断原因"
      : lens === cues.rework ? "先区分提交时的缺项与事后变更，再决定是否增加检查"
      : lens === cues.ownership ? "先核对谁改变了决定，谁承担了结果"
      : "优先核实" + lens.focus,
    verdict: peer && phrase(peer) === anchor
      ? who + " 与 " + identify(peer.c, sim) + " 都提到" + anchor + "。相同措辞不足以证明理由一致。" + next
      : who + " 提到" + anchor + (peer ? "，" + identify(peer.c, sim) + " 提到" + phrase(peer) + "。" : "。") + next,
    summaryRefs: ids,
    cost: "补访和复盘会推迟调整。优先查能改变决定的一项条件，已有记录能回答时无需重复询问。",
    overturn: lens.challenge,
    branches: [
      { signal: "原有判断可复现", response: "尝试「" + lens.change + "」", refs: [lead.n] },
      { signal: peer && !same ? "同题回答指向不同条件" : "找到结果相反的经历", response: "分开记录适用范围", refs: ids },
      { signal: "缺少关键记录", response: "补问后再决定", refs: [follow?.n ?? lead.n] },
    ],
    auditLead: "共 " + people + " 位" + authors + "、" + sources.length + " 条" + viewpoint + "，其中 " +
      count + " 道共有题可跨人核对。选取 " + selected.size + " 段原文，按关键词提出核对方向。未作答的题目不参与判断。",
    audit: Array.from(selected, ({ c, n, quote, lens: line }) => ({
      n, quote,
      reading: "核实" + line.focus + "。" + line.test,
      limit: c.scope === "personal"
        ? "专属题只向 " + identify(c, sim) + " 提问，不能据此推断其他人的选择。"
        : c.follow?.trim()
          ? "本题另有追问，需连同后续回答核对，避免遗漏补充条件。"
          : sim ? "这是角色推演，需查真实记录。" + line.challenge : line.challenge,
    })),
    tension: contrast + (personal ? "专属题中的信息需要另行验证。" : "") +
      (follow ? "追问沿用原回答的来源，不增加参与人数。" : "") +
      (sim ? "模拟材料不能用来估计用户比例。" : "自述能说明当事人的理解，无法单独确认因果关系。"),
    lens: lens.question,
    logic: "从「" + focusLabel + "」入手，把下列解释当作待检验的可能性。先还原实际经历，再逐项核对。",
    rivals: [
      { cause: lens.focus, why: "需要核实 " + who + " 提及的" + anchor + "在何种条件下成立。",
        check: lens.test, against: lens.challenge, refs: [lead.n] },
      { cause: second.focus, why: alternate ? "另一个需要复核的片段是“" + alternate.quote + "”。"
        : "同一现象可能有其他解释。先核实参与者当时的实际目标和所处条件。",
        check: second.test, against: second.challenge, refs: [alternate?.n ?? lead.n] },
      { cause: "样本选择", why: "如果只保留愿意讲述的经历，可能漏掉未采取行动或中途离开的人。",
        check: "另找一次不符合当前预期的经历，按同样的问题核对。",
        against: "若不同来源的记录仍指向相同条件，再做小范围对照。", refs: ids },
    ],
    blind: "即使" + (peer ? "多人重复同一说法" : "同一人反复提及某个问题") +
      "，也缺少所有相关任务的基数。记录哪些情况没有进入本轮访谈。",
    choiceLead: "围绕「" + excerpt(topic, 28) + "」，先决定缺的是事实核对，还是可以试用的改动。",
    options: [
      { name: "复盘原有做法", win: lens.test, loss: "回忆可能遗漏当时的细节，需要同时查阅获准使用的记录。",
        gate: sim ? "先取得真实经历，再判断模拟建议是否适用。" : "现有自述尚未与当时的过程记录核对。", today: true },
      { name: lens.change, win: lens.benefit, loss: lens.trade, gate: "在可复现的同类任务上试用，并保留回到原做法的入口。", today: false },
      { name: "按情境分别处理", win: "对确有不同约束的人提供不同路径，保留原本有效的做法。",
        loss: "需要额外维护判断规则。分组依据不清时容易增加选择负担。",
        gate: "只有当相同条件下能复现差异，且开始前能辨认条件时，再考虑分组。", today: false },
    ],
    wrong: "如果已有近期记录足以定位问题，继续访谈可能推迟有效修复。应直接用这些案例比较现有做法和「" + lens.change + "」。",
    exampleTitle: "同一目标下，怎样判断「" + lens.change + "」是否值得试用？",
    setup: "假设准备围绕「" + focusLabel + "」比较两种做法。预先写下可接受的结果，推演三种可能。",
    scenes: [
      { label: "结果改善", observation: "采用「" + lens.change + "」后，原先未达标的任务达到约定标准。",
        decision: "换一批同类任务复测。", because: "需要排除首次操作得到额外指导或刻意挑选容易任务的影响。" },
      { label: "过程改变", observation: "操作方式发生变化，但交付结果相同。", decision: "比较耗时、返工和参与者负担。",
        because: "若节省的步骤转移给了其他人，整体成本未必降低。" },
      { label: "出现新损失", observation: "原先顺利完成的任务反而未达标。", decision: "保留旧路径，逐例核对回退原因。",
        because: lens.trade },
    ],
    invariant: "固定任务目标、可用资源和验收条件，一次只调整「" + lens.change + "」这一项。轮换两种做法的试用顺序。",
    protocol: "验证「" + lens.change + "」对任务结果的影响",
    design: "从「" + excerpt(brief || topic, 46) + "」中选择一项可复现的任务。抽取成功和失败两类案例，按难度配对。请独立评审按事先约定的标准判断两种结果。",
    measures: [
      lens.measure,
      { name: "达标率", calc: "达到约定标准的任务数除以全部指派任务数。", trap: "遗漏中断的任务会高估效果。待核对的结果单列。" },
      { name: "净改善", calc: "只在新方案达标的数量减去只在原方案达标的数量，再除以已判定的任务对数。",
        trap: "单独复核每项回退。数量相同的任务可能有完全不同的影响。" },
      { name: "额外负担", calc: "分别记录两种做法的等待时长、操作时长及返工次数，比较配对差值。",
        trap: "记录所有参与角色的成本，避免把转移工作当成节省工作。" },
    ],
    advance: "不同批次均有改善，且未出现无法接受的新损失，再扩大试用范围。",
    stop: "触发事先约定的严重错误，或关键任务出现回退，先恢复原做法。",
    wait: "评审无法达成一致或缺少同类案例时，先补齐材料，再评估差异。",
    interviewLead: sim ? "以下问题供下一轮真人访谈使用。先让当事人独立回忆，再核对专家假设。"
      : "请参与者各自复述经历，先不展示其他人的说法。追问要核对条件和结果。",
    probes: [
      { role: sim ? "实际执行人" : who, ask: lens.ask, seek: "核对「" + focusLabel + "」所涉的具体情境、参与人和结果。",
        counter: "有没有一次情况相似，你却采取了不同做法？" },
      { role: peer && !sim ? identify(peer.c, false) : "其他相关人", ask: "你在什么时候参与了这件事？当时看到了什么？",
        seek: second.test, counter: "有没有一回你预期的结果没有发生？当时有什么不同？" },
      { role: "结果验收人", ask: "最近一次你接受或退回结果的依据是什么？", seek: "取得一份达标样例和一份需要返工的样例。",
        counter: "有没有符合书面要求、实际仍需返工的情况？" },
    ],
    minutes: "把可核实的记录、当事人解释和分析建议分别写下。围绕「" + lens.focus + "」明确还缺什么证据、谁负责核对，以及什么结果会改变本次决定。",
  };
}
