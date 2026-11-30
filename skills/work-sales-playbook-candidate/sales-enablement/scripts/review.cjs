"use strict";

function review(input) {
  if (new Set(input.objections.map(item => item.id)).size !== input.objections.length ||
      new Set(input.plays.map(item => item.id)).size !== input.plays.length) throw Error("Duplicate playbook identifier");
  const findings = input.objections.map(item => {
    const matched = input.plays.filter(play => play.segment === item.segment && play.topics.includes(item.topic));
    const readyPlayIds = matched.filter(play => play.materialRef !== null).map(play => play.id);
    const missingMaterialPlayIds = matched.filter(play => play.materialRef === null).map(play => play.id);
    let status = "needs-play";
    if (missingMaterialPlayIds.length) status = "needs-material";
    if (readyPlayIds.length) status = "ready-for-review";
    if (item.rationaleRef === null) status = "missing-objection-context";
    return { ...item, readyPlayIds, missingMaterialPlayIds, status };
  });
  return { findings, humanReviewRequired: true };
}

module.exports = { review };
