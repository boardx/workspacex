// Project-independent template. Review status and versions come from the project.
export const consultingDeliveryStages = [
  { id: 1, title: { zh: "立项与签约", en: "Initiation and contracting" }, start: "A01", end: "A04", items: [
    { code: "A01-T01", title: { zh: "商机与售前投入判断卡", en: "Opportunity and presales decision" }, format: "card" },
    { code: "A02-T02", title: { zh: "咨询范围与验收提案", en: "Scope and acceptance proposal" }, format: "proposal" },
    { code: "A03-T03", title: { zh: "工作说明书签署核验单", en: "Statement of work verification" }, format: "card" },
    { code: "A04-T04", title: { zh: "项目启动与责任章程", en: "Kickoff and responsibility charter" }, format: "document" },
  ] },
  { id: 2, title: { zh: "现状诊断与价值基线", en: "Discovery and baseline" }, start: "A05", end: "A08", items: [
    { code: "A05-T05", title: { zh: "情境访谈与行为画像记录", en: "Interviews and behavior profiles" }, format: "document" },
    { code: "A06-T06", title: { zh: "业务数据字典与访问约定", en: "Data dictionary and access agreement" }, format: "document" },
    { code: "A07-T07", title: { zh: "现状瓶颈与例外诊断单", en: "Bottlenecks and exceptions" }, format: "card" },
    { code: "A07-S01", title: { zh: "顾客旅程与现状价值流画布", en: "Customer journey and current value stream" }, format: "canvas" },
    { code: "A08-T08", title: { zh: "问题定义与指标基线表", en: "Problem definition and baseline" }, format: "report" },
  ] },
  { id: 3, title: { zh: "方案选择与人机分工", en: "Solution and human–AI responsibilities" }, start: "A09", end: "A11", items: [
    { code: "A09-T09", title: { zh: "方案共创与取舍矩阵", en: "Solution and trade-off matrix" }, format: "canvas" },
    { code: "A09-S02", title: { zh: "目标服务与人机协作蓝图", en: "Target human–AI service blueprint" }, format: "canvas" },
    { code: "A10-T10", title: { zh: "异常情境推演与裁定单", en: "Exception scenarios and decisions" }, format: "card" },
    { code: "A11-T11", title: { zh: "AI 任务与人工接手契约", en: "AI task and human handoff contract" }, format: "document" },
    { code: "A11-D01", title: { zh: "业务契约签认决定单", en: "Business contract decision" }, format: "card" },
  ] },
  { id: 4, title: { zh: "原型验证与试点准入", en: "Prototyping and pilot readiness" }, start: "A12", end: "A16", items: [
    { code: "A12-T12", title: { zh: "一线任务走查与缺陷记录", en: "Task walkthrough and defects" }, format: "report" },
    { code: "A12-P01", title: { zh: "客服复核交互原型", en: "Service review prototype" }, format: "prototype" },
    { code: "A13-T13", title: { zh: "沙箱配置与版本清单", en: "Sandbox configuration and versions" }, format: "document" },
    { code: "A14-T14", title: { zh: "离线评测与失败样本报告", en: "Offline evaluation and failures" }, format: "report" },
    { code: "A15-T15", title: { zh: "影子回放与独立对账报告", en: "Shadow replay and reconciliation" }, format: "report" },
    { code: "A16-T16", title: { zh: "限定范围试点授权书", en: "Limited pilot authorization" }, format: "document" },
  ] },
  { id: 5, title: { zh: "受控试点与生产放行", en: "Controlled pilot and release" }, start: "A17", end: "A19", items: [
    { code: "A17-T17", title: { zh: "试点事件与处置回执", en: "Pilot incidents and receipts" }, format: "document" },
    { code: "A18-T18", title: { zh: "试点成效与去留建议", en: "Pilot outcomes and recommendation" }, format: "report" },
    { code: "A18-D02", title: { zh: "试点去留决定单", en: "Pilot continuation decision" }, format: "card" },
    { code: "A19-T19", title: { zh: "生产发布就绪核对单", en: "Production readiness checklist" }, format: "card" },
    { code: "A19-D02", title: { zh: "生产发布决定单", en: "Production release decision" }, format: "card" },
  ] },
  { id: 6, title: { zh: "上线、接管与验收", en: "Go-live and handover" }, start: "A20", end: "A22", items: [
    { code: "A20-T20", title: { zh: "灰度发布与恢复时间线", en: "Staged release and rollback timeline" }, format: "report" },
    { code: "A21-T21", title: { zh: "客户运营接管与值班手册", en: "Operations and on-call handbook" }, format: "document" },
    { code: "A22-T22", title: { zh: "合同验收与结算登记单", en: "Contract acceptance and settlement" }, format: "card" },
    { code: "A22-D03", title: { zh: "资产移交与运营责任确认单", en: "Asset handover and ownership" }, format: "card" },
  ] },
  { id: 7, title: { zh: "价值复盘与扩围", en: "Value review and expansion" }, start: "A23", end: "A24", items: [
    { code: "A23-T23", title: { zh: "经营价值与采纳复盘", en: "Business value and adoption review" }, format: "report" },
    { code: "A23-S02", title: { zh: "运营学习与服务蓝图修订页", en: "Service blueprint revision" }, format: "canvas" },
    { code: "A24-T24", title: { zh: "续约与扩围方案比较书", en: "Renewal and expansion proposal" }, format: "proposal" },
    { code: "A24-D03", title: { zh: "续约范围与下一步决定单", en: "Renewal scope decision" }, format: "card" },
  ] },
] as const;
