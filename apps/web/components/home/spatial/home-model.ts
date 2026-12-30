// Deliberately local to the opt-in prototype. No synthetic records enter useHomeWork.
export const rooms = [
  { name: "AIDT 工作坊", title: "设计思维工作坊", href: "/aidt/studio", members: [0, 1], task: "正在对比两种白板方案" },
  {
    name: "AI 转型项目",
    title: "AI 转型咨询工作台",
    href: "/consulting",
    members: [2, 3],
    task: "路线图有两处假设待核对",
  },
  { name: "深度研究", title: "深度研究", href: "/research", members: [4], task: "已整理出 6 条访谈线索" },
] as const;
export const people = [
  ["苏晴", "用户研究", "/avatars/digital-humans/dh-06-customer-success-specialist.webp"],
  ["陈默", "产品设计", "/avatars/digital-humans/dh-12-lean-kaizen-expert.webp"],
  ["周宁", "咨询顾问", "/avatars/digital-humans/dh-46-customer-support-operations-specialist.webp"],
  ["Alex", "教育顾问", "/avatars/digital-humans/dh-05-sales-representative.webp"],
  ["何雨", "策略研究", "/avatars/digital-humans/dh-03-product-manager.webp"],
] as const;
export const records = [
  {
    title: "移动白板体验共创",
    type: "白板",
    time: "刚刚",
    zone: 0,
    who: 0,
    href: "/studio/board",
    note: "上次停在方案对比。教师觉得推板很重，现场记录显示停顿发生在转角。下一步是试推两个不同的转角净宽。",
  },
  {
    title: "企业 AI 转型路线图",
    type: "项目",
    time: "12 分钟前",
    zone: 1,
    who: 2,
    href: "/consulting",
    note: "第一阶段先在客服团队验证。当前拟定范围为售后工单，试点时间两周，目标是降低重复分派率。",
  },
  {
    title: "教师访谈 · Alex",
    type: "访谈",
    time: "32 分钟前",
    zone: 0,
    who: 3,
    href: "/itv",
    note: "02:14　“我一个人推的时候，感觉很重。尤其到教室门口，总要停下来调整一下。”\n03:20　“直走的时候，倒没有停下来。”",
  },
  {
    title: "未来办公空间趋势研究",
    type: "研究",
    time: "昨天",
    zone: 2,
    who: 4,
    href: "/research",
    note: "六段访谈记录中，团队反复提到会后很难接着上次的进度。建议在同一位置保留草稿、最后一次决定与待确认问题。",
  },
] as const;
export const queue = [
  {
    by: "苏晴",
    time: "刚刚",
    title: "两个方案，先试哪一个？",
    source: "移动白板体验共创",
    action: "查看方案",
    zone: 0,
    kind: 0,
  },
  {
    by: "策略 AI",
    time: "12 分钟前",
    title: "请确认路线图的试点范围",
    source: "企业 AI 转型路线图",
    action: "核对依据",
    zone: 1,
    kind: 1,
  },
  {
    by: "研究 AI",
    time: "32 分钟前",
    title: "6 条访谈线索已整理好",
    source: "未来办公空间趋势研究",
    action: "查看摘要",
    zone: 2,
    kind: 3,
  },
] as const;
export const membersFor = (zone: number) => (zone < 0 ? people.map((_, i) => i) : rooms[zone]!.members);
export function matches(query: string, zone: number, favorites: number[]) {
  const word = query.trim().toLowerCase();
  return records
    .flatMap((item, i) => {
      const text = [item.title, item.type, rooms[item.zone].name, people[item.who][0], item.note]
        .join(" ")
        .toLowerCase();
      return (zone < 0 || zone === item.zone) && text.includes(word) ? [i] : [];
    })
    .sort((a, b) => Number(favorites.includes(b)) - Number(favorites.includes(a)));
}
export function draftUrl(prompt: string, zone: number) {
  const prefix = zone < 0 ? "" : "在「" + rooms[zone]!.name + "」中，";
  const text = prompt.trim();
  return text ? "/chat?prefill=" + encodeURIComponent((prefix + text).slice(0, 2000)) : null;
}
export const states = {
  loading: ["正在打开团队空间", "获取最近的工作…"],
  empty: ["欢迎来到 WorkSpaceX", "创建一个工作坊，或者先与 AI 讨论一个问题。"],
  invalid: ["还缺少一个问题", "请写下你想和 AI 一起做的事。"],
  unavailable: ["团队空间暂时无法连接", "可以重试打开，已完成的操作会保留。"],
  forbidden: ["当前账号没有空间权限", "请联系团队管理员，或返回个人首页。"],
  success: ["范围已确认", "客服工单试点已加入本次演示的项目记录。"],
} as const;
