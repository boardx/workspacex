import type { Driver } from "./s193-types";

type Theme = { id: string; title: readonly [string, string]; driver: Driver; match: RegExp; counter?: RegExp };
export const themeCodes: Theme[] = [
  { id: "export-speed", title: ["导出慢", "Slow exports"], driver: "product-quality",
    match: /(?:导出.{0,20}(?:慢|等待|等很久|等半天|超时)|(?:慢|超时).{0,10}导出)|\b(?:slow exports?|exports?.{0,28}(?:slow|timed? out))\b/iu,
    counter: /导出.{0,12}(?:很快|提速|速度正常)|\bexports?.{0,18}(?:fast|quicker)\b/iu },
  { id: "report-speed", title: ["报表加载慢", "Slow report loading"], driver: "product-quality",
    match: /报表.{0,14}慢|\breports?.{0,18}(?:load slowly|slow|timeout)\b/iu,
    counter: /报表.{0,14}(?:加载快|速度正常)|\breports?.{0,16}load quickly\b/iu },
  { id: "export-usability", title: ["导出不好用", "Export usability"], driver: "product-gap",
    match: /导出.{0,25}(?:别扭|难用|不好用|不太好用)|\bexports?.{0,18}(?:awkward|hard to use)\b/iu },
  { id: "report-redesign", title: ["新报表好用", "Improved reports"], driver: "product-quality",
    match: /新报表.{0,22}(?:好用|满意|清晰|提高.{0,4}效率)|\bnew reports?.{0,22}(?:clearer|happy|easy to use|more efficient)\b/iu,
    counter: /新报表.{0,22}(?:更难|不好用|不满意|不清晰)|\bnew reports?.{0,25}(?:harder|less clear|not happy|not easy)\b/iu },
  { id: "pricing", title: ["价格", "Pricing"], driver: "price",
    match: /价格|预算|太贵|\b(?:price|pricing|budget|expensive)\b/iu,
    counter: /价格合理|预算足够|\b(?:fair pricing|within budget|reasonably priced)\b/iu },
  { id: "reliability", title: ["稳定性", "Reliability"], driver: "product-quality",
    match: /稳定性|不够稳定|掉线|故障|崩溃|\b(?:reliability|unstable|disconnects?|crashes?)\b/iu,
    counter: /非常稳定|没有掉线|\b(?:very stable|no disconnects?)\b/iu },
  { id: "documentation", title: ["文档不够清楚", "Documentation gaps"], driver: "service-support",
    match: /文档.{0,16}(?:不够|太少|找不到|不清楚)|\b(?:docs|documentation).{0,23}(?:unclear|missing|hard to find)\b/iu,
    counter: /文档很清楚|\b(?:docs|documentation).{0,12}very clear\b/iu },
  { id: "api", title: ["API 需求", "API requests"], driver: "product-gap",
    match: /(?:要|需要|希望|想).{0,10}API|\b(?:need|request|want|missing).{0,12}API\b/iu },
  { id: "competitor", title: ["转向其他供应商", "Switching providers"], driver: "competitor",
    match: /选了另一家|更换供应商|选择竞品|\b(?:chose another|switched to a competitor|switch providers)\b/iu },
  { id: "training", title: ["上手培训", "Onboarding support"], driver: "onboarding",
    match: /培训|上手|入门|\b(?:onboarding|training)\b/iu },
  { id: "org-change", title: ["组织变化", "Organizational change"], driver: "business-change",
    match: /组织重组|组织调整|业务合并|\b(?:reorgani[sz]ation|merger|restructuring)\b/iu },
  { id: "accessibility", title: ["无障碍使用", "Accessibility"], driver: "other",
    match: /无障碍|屏幕阅读器|\b(?:accessibility|screen reader)\b/iu },
];

export const pii = /[^\s@]+@[^\s@]+\.[a-z]+|\b(?:INC|INT|TKT)-\d+\b|\b(?:1[3-9]\d{9}|\d{3}-\d{2}-\d{4})\b/iu;
