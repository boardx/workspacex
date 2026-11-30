"use strict";

const directions = {
  "less-rework": ["Less rework", "返工减少"],
  "fewer-status-requests": ["Fewer requests for status", "状态追问减少"],
  "fewer-missed-handoffs": ["Fewer missed handoffs", "漏交接减少"],
  "shorter-wait": ["Shorter waits", "等待缩短"],
};

const normalize = value => value.trim().normalize("NFKC").toLowerCase();

function frame(input) {
  if (input.syntheticOnly !== true) throw new Error("S064_SYNTHETIC_INPUT_REQUIRED");
  const zh = input.locale === "zh-CN";
  const problemCount = new Set(input.impliedProblems.map(normalize)).size;
  const exclusions = new Set(input.outOfScope.map(({ text }) => normalize(text)));
  const actorIsBroad = /^(?:all(?:\s+(?:users|people))?|everyone|users?|people|所有用户|全体用户|用户|大家)$/u.test(normalize(input.actor.role));
  const statement = zh
    ? `假设：${input.impliedProblems[0]}。这可能影响${input.actor.situation}中的${input.actor.role}。`
    : `Hypothesis: ${input.impliedProblems[0]}. This may affect ${input.actor.role} in ${input.actor.situation}.`;
  const hasFeature = [...input.featureTerms, input.rawFeatureRequest].some(term => normalize(statement).includes(normalize(term)));
  let status;
  if (problemCount > 1) {
    status = "needs-choice";
  } else if (hasFeature) {
    status = "solution-in-disguise";
  } else if (actorIsBroad || !input.falsifiers.length || exclusions.size < 2 || !input.alternativeFrames.length) {
    status = "too-broad";
  } else {
    status = "draft";
  }

  const costQuestions = zh
    ? ["用户代价是什么？", "业务代价是什么？", "合规或信任代价是什么？"]
    : ["What is the user impact?", "What is the business impact?", "What is the compliance or trust impact?"];
  return {
    frameId: input.frameId,
    version: 1,
    status,
    locale: input.locale,
    intake: { kind: "feature-request" },
    strippedSolution: { original: input.rawFeatureRequest, impliedProblems: input.impliedProblems },
    actor: input.actor,
    struggle: input.observedStruggles.map(text => ({ text, grounding: { kind: "assumption" } })),
    costOfInaction: { user: "unknown", business: "unknown", trust: "unknown" },
    inScope: input.inScope,
    outOfScope: input.outOfScope,
    outcomeSignals: input.outcomeSignals.map(signal => directions[signal][zh ? 1 : 0]),
    falsifiers: input.falsifiers,
    alternativeFrames: input.alternativeFrames,
    statement: status === "draft" || status === "too-broad" ? statement : "",
    openQuestions: [
      ...input.observedStruggles.map(text => ({
        text: zh ? `能否观察到：${text.slice(0, 380)}？` : `Can we observe: ${text.slice(0, 380)}?`,
        suggestTo: "S062",
      })),
      ...costQuestions.map(text => ({ text, suggestTo: "S062" })),
      ...input.alternativeFrames.map(({ discriminatingQuestion: text }) => ({ text, suggestTo: "S009" })),
    ],
    handoff: {},
  };
}

module.exports = { frame };
