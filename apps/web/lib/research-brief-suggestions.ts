import { research as C } from "@repo/contracts";

export const researchNameLimit = C.GuidedResearchMetadata.shape.title.maxLength!;

/** Only offer short verbatim fragments. Never send inferred fields without a click. */
export function researchBriefSuggestions(goal: string) {
  // A pasted document may have a long body, dates in references and footers.
  const text = goal.trim().slice(0, 600);
  const headline = text.split(/[。！？!?\n]/, 1)[0]?.trim() ?? "";
  const title = headline.length <= researchNameLimit && (headline.length < text.length || /^【.+】/.test(headline)) ? headline : "";
  const topic = title.replace(/^【[^】]+】\s*/, "");
  const timeRange = text.match(/(?:19|20)\d{2}年?\s*(?:至|到|[-~—–～]|to)\s*(?:19|20)\d{2}\s*年?|近[一二三四五六七八九十\d]+[年月]/i)?.[0] ?? "";
  const region = text.match(/(?:地区|地域|范围|区域|地点)\s*[:：]\s*([^,，;；。\n]{1,32})/)?.[1]
    ?? text.match(/(?:^|[。？！\s，])(?:调查|比较|研究|分析|考察|聚焦|在)?([\p{Script=Han}]{2,6}(?:周边|地区|市区|城区|全市))/u)?.[1] ?? "";
  const focus = text.match(/(?:关注|侧重|重点|对|比较)\s*[:：]?\s*([^，,。！？;；\n]{1,40}?(?:、|和|与)[^，,。！？;；\n]{1,30}?)(?:的需求|的偏好|的差异|等方面|[。！？；，\n]|$)/)?.[1] ?? "";
  return { title, topic, timeRange: timeRange.trim(), region, focus: focus.split("对").at(-1)?.trim() ?? "" };
}
