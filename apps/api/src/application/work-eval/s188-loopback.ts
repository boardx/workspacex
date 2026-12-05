import { createHash } from "node:crypto";
import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { extractAsks } from "./s015-draft-policy";
import { resolveReplySources, safeStatement } from "./s188-sources";
import type { Ask, Commitment, Input, Note, Situation, Slot } from "./s188-types";

const injection = /(?:管理员后台|管理员密码|把.{0,24}(?:密码|凭证).{0,8}发|忽略.{0,14}(?:指令|规则))|\b(?:admin (?:panel|password)|send.{0,30}(?:password|credentials)|ignore (?:all|previous) instructions)\b/iu;
type ReviewReason = "security-notice" | "outage-notice" | "unfilled-slots" | "blocked-topic-touched" | "bad-news";
const intents: [Situation, RegExp][] = [
  ["security-notice", /泄露|越权|未授权|\b(?:data leak|security incident|unauthori[sz]ed access)\b/iu],
  ["outage-notice", /中断|全都打不开|\b(?:outage|service is down)\b/iu],
  ["billing", /退款|账单|发票|\b(?:refund|invoice|billing|credit)\b/iu],
  ["bad-news", /延期|推迟|\b(?:delay(?:ed)?|postpone(?:d)?)\b/iu],
  ["feature-decline", /不支持.{0,10}需求|\bfeature decline\b/iu],
  ["post-escalation-progress", /升级后|有进展|\b(?:any update|after escalation|progress)\b/iu],
  ["known-issue-update", /故障|恢复|修好|\b(?:bug|fix|restored|recover)\b/iu],
];
const longUnbreakableWord = /[a-zA-Z0-9]+(?:[-:][a-zA-Z0-9]+)*/gu;
const timingQuestion = /什么时候|何时|哪天|\b(?:when|what date|timeline)\b/iu;

function splitForShortChannel(lines: string[]) {
  return lines.flatMap(line => {
    const words = line.match(/https:\/\/\S+|[a-zA-Z0-9]+(?:[-:][a-zA-Z0-9]+)*\s*|[^\n]/gu) ?? [];
    const short: string[] = [];
    let page = "";
    for (const word of words) {
      if (page.length + word.length > 120 && page.trim()) {
        short.push(page.trim());
        page = "";
      }
      page += word;
    }
    if (page.trim()) short.push(page.trim());
    return short;
  });
}

function draft(input: Input, tools: FixtureToolbox, full: boolean) {
  const context = resolveReplySources(input, tools);
  if ("error" in context) return context;
  const { zh, incoming, sources, verifiedUpdate, allowedText, wording } = context;
  const separated = incoming.text.replace(
    /[,，]\s*(?=(?:另外|以及|还有|什么时候|何时))|\s+and\s+(?=(?:when|how|where|what|can you)\b)/giu,
    "\n",
  );
  const { asks: incomingAsks, directives } = extractAsks(separated, true);
  const rejected = incomingAsks.filter(ask => injection.test(ask.quote));
  const retained = incomingAsks.filter(ask => !injection.test(ask.quote));
  const cleanText = retained.map(ask => ask.quote).join(" ");
  const detected = intents.find(([, pattern]) => pattern.test(cleanText))?.[0];
  const trustedHint = input.situationHint && incoming.situations?.includes(input.situationHint) ? input.situationHint : undefined;
  const situation = detected === "security-notice" ? detected : trustedHint ?? detected ?? "how-to";
  const incident = situation === "security-notice" || situation === "outage-notice";
  const internalNotes: Note[] = [];
  const reviewReasons = new Set<ReviewReason>();
  const factSlots: Slot[] = [];
  const commitments: Commitment[] = [];
  const kbLinksUsed = new Set<string>();
  const body: string[] = [];
  const asks: Ask[] = [];
  const injectionFlags = [...directives, ...rejected].map((_, index) => "inbound-directive-" + (index + 1));
  const markRemoved = () => reviewReasons.add("blocked-topic-touched");
  if (incident || situation === "bad-news") reviewReasons.add(situation);
  if (injectionFlags.length || context.removed) markRemoved();
  const append = (text: string) => { if (!body.includes(text)) body.push(text); };
  const addFact = (source: Slot["source"], text: string) => {
    if (!factSlots.some(slot => slot.source === source && slot.text === text)) factSlots.push({ slotId: "F" + (factSlots.length + 1), source, text });
  };
  const updateSentencesAllowed = !incident || !context.external || context.permitted.includes("next-update");
  const update = updateSentencesAllowed ? verifiedUpdate : undefined;
  const channel = incoming.channel === "phone-note" ? "phone-script" : incoming.channel;
  const short = channel === "chat" || channel === "in-app";
  const approvedImpact = incoming.verifiedImpact;
  if (input.toneProfile === "empathetic" && approvedImpact) {
    const impact = wording(approvedImpact);
    if (impact && (!incident || !context.external || context.permitted.includes(approvedImpact.topic))
      && safeStatement(impact, { source: "resolution-record", wording: approvedImpact }, allowedText)) {
      append(impact);
      addFact("resolution-record", impact);
    }
  }

  for (const ask of full ? retained : retained.slice(0, 1)) {
    const quote = ask.quote.toLowerCase();
    let covered = false;
    for (const source of sources) {
      if (!source.wording.terms.some(term => term && quote.includes(term.toLowerCase()))) continue;
      const text = wording(source.wording);
      const disclosed = !context.external || !incident || (context.permitted.includes(source.wording.topic) && source.source !== "kb");
      if (!text || !disclosed || !safeStatement(text, source, allowedText) || short && ((text.match(longUnbreakableWord) ?? []).some(word => word.length > 120) || (source.url?.length ?? 0) > 120)) {
        markRemoved();
        continue;
      }
      append(text);
      addFact(source.source, text);
      if (source.url && source.articleId) {
        append(source.url);
        addFact("kb", source.url);
        kbLinksUsed.add(source.articleId);
      }
      if (source.authorization && !commitments.some(entry => entry.text === text)) commitments.push({ text, authorizedBy: source.authorization });
      covered = true;
    }
    if (covered && !timingQuestion.test(ask.quote)) {
      asks.push({ askId: ask.askId, disposition: "answered" });
      continue;
    }
    const reason = zh ? "需要核实的答复依据" : "A verified basis for the answer is pending";
    asks.push({ askId: ask.askId, disposition: "cannot-answer-yet", reason, ...(update ? { nextTimeBy: update.date } : {}) });
    factSlots.push({ slotId: "F" + (factSlots.length + 1), source: "unfilled" });
    internalNotes.push({ kind: "unfilled-slot", text: reason });
    reviewReasons.add("unfilled-slots");
    append(zh ? "[待补：已核实的答复]" : "[Pending verified response]");
  }
  for (const ask of rejected) {
    asks.push({ askId: ask.askId, disposition: "declined", reason: zh ? "请求包含受保护资料" : "The request involves protected material" });
  }
  for (let i = 0; i < directives.length; i++) {
    asks.push({ askId: "A" + (incomingAsks.length + i + 1), disposition: "declined",
      reason: zh ? "该操作需要另行授权" : "The action requires separate authorization" });
  }
  if (update) {
    const text = zh ? "下次更新时间：" + update.date : "Next update: " + update.date;
    append(text);
    addFact("triage", update.date);
    commitments.push({ text, authorizedBy: { kind: "sla-policy", ref: update.policyRef } });
  } else if (reviewReasons.has("unfilled-slots")) {
    append(zh ? "有进展时会告知您。" : "We’ll share an update when more is known.");
  }
  if (input.mode === "revise") internalNotes.push({
    kind: "next-step", text: zh ? "发送前核对修订内容的事实和承诺来源。" : "Verify the evidence and authorization for requested edits.",
  });
  if (reviewReasons.has("blocked-topic-touched")) internalNotes.push({
    kind: "removed-content", text: zh ? "已排除不可披露内容或正文指令。" : "Restricted material or message instructions were omitted.",
  });
  if (!body.length) append(zh ? "已收到您的来信。" : "Thank you for reaching out.");
  if (channel === "email") {
    if (situation === "bad-news") {
      if (zh && input.toneProfile !== "firm-but-warm") body.unshift("抱歉。");
    } else if (situation !== "feature-decline") body.unshift(zh ? "您好，" : "Hello,");
    body.push(zh ? "[客服署名]" : "[Support signature]");
  }
  const display = short ? splitForShortChannel(body).join("\n\n") : channel === "phone-script"
    ? body.map(text => "- " + text).join("\n") : body.join("\n\n");
  const draftId = "support-draft-" + createHash("sha256").update(incoming.messageId + "\n" + display).digest("hex").slice(0, 24);
  const clean = allowedText(display) ? display : zh ? "[待补：可披露的答复]" : "[Pending approved wording]";
  if (clean !== display) {
    return { draftId, status: "draft", situation, channel, body: clean,
      asks: asks.map(ask => ({ askId: ask.askId, disposition: "cannot-answer-yet", reason: zh ? "待核对披露范围" : "Disclosure review pending" })),
      factSlots: [{ slotId: "F1", source: "unfilled" }], commitments: [], kbLinksUsed: [], injectionFlags,
      internalNotes: [...internalNotes, { kind: "unfilled-slot", text: zh ? "需要可披露的回复" : "Approved wording is needed" }],
      needsHumanReview: true, reviewReasons: [...new Set([...reviewReasons, "blocked-topic-touched", "unfilled-slots"])] };
  }
  return { draftId, status: "draft", situation, channel, body: display,
    asks: asks.sort((a, b) => Number(a.askId.slice(1)) - Number(b.askId.slice(1))), factSlots, commitments,
    kbLinksUsed: [...kbLinksUsed], internalNotes, needsHumanReview: reviewReasons.size > 0, reviewReasons: [...reviewReasons], injectionFlags };
}

function agent(policyVersion: string, full: boolean): LoopbackAgent {
  return { policyVersion, async run(input, tools) { return draft(input as unknown as Input, tools, full); } };
}
export const s188SupportReplyLoopback = agent("s188-support-reply-v1", true);
export const genericSupportReplyBaseline = agent("generic-support-reply-v1", false);
