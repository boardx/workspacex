// CH-001 synthetic UAT walkthrough. Roles describe the case responsibilities,
// while the native delivery review remains the source for recorded decisions.
export const CHENGHAI_CONSULTING_PROJECT = "prj-5d1193ef-0cca-46ca-90da-de640aa768bc";
export const CHENGHAI_MAAU_BOARD = "e81b0198-f3d1-4685-90a2-689737756426";

export const chenghaiStageBoards = [
  "7dd95d27-7a0b-4f85-9645-5767a9d6621f",
  "254dd11d-5d69-4875-aec0-5850854a6ab9",
  "06f7aee4-a159-415b-8fe8-ec2958dcf0a5",
  "2184173d-e6bf-4f03-bee1-4a3f3e7baa64",
  "4ba100e2-e796-49c9-a769-65d378f0625a",
  "ec261b90-351e-4a94-b9f2-4fdd53964446",
  "3e97ed78-6908-4bb7-89dc-8f9d73da58e3",
] as const;

const activities = [
  ["商机判断", "商务", "核定 CS-LOW 诊断投入，由销售主管确认预算和售前人日。"],
  ["售前与提案", "商务", "与实施工程师明确范围、排除项和验收条件。"],
  ["签约", "商务", "核验正式 SOW、双方签署和生效日期。"],
  ["项目启动", "项目负责人", "确认实名分工、客户接手人和启动议程。"],
  ["访谈取证", "顾问", "补访一线客服，记录查找政策、复核与升级的具体情境。"],
  ["数据与本体映射", "数据负责人", "与客户 IT 核验字段映射、脱敏和访问权限。"],
  ["现状价值流", "顾问", "在白板对齐服务触点，采集各处理环节的耗时与例外。"],
  ["基线与增长假设", "数据负责人", "复算首响中位数和草稿可用率，确认指标口径及基线。"],
  ["未来方案与增长飞轮", "顾问", "共创候选服务蓝图，和客户比较价值、成本和风险。"],
  ["异常情境推演", "推演主持人", "复演缺政策、高风险退款和人工升级分支。"],
  ["MAAU 契约", "业务负责人", "在 A1 画布检查人机分工、影子权限与人工接手边界，再取得业务签认。"],
  ["原型走查", "实施工程师（FDE）", "演练常规确认与两类异常转人工，保留状态和日志。"],
  ["沙箱实现", "实施工程师（FDE）", "冻结沙箱配置与候选版本，请客户 IT 核对权限。"],
  ["离线评测", "质检负责人", "按固定口径重放样本，复核阈值和关键失败。"],
  ["影子回放", "实施工程师（FDE）", "取得独立对账，核实影子环境只读及动作边界。"],
  ["试点授权", "业务负责人", "核验范围、时限、停止条件和客户试点签认。"],
  ["受控试点", "运营负责人", "补齐隔离接收端的试点运行与异常处置回执。"],
  ["试点评估", "客户发起人", "复评试点样本，登记客户的继续、调整或停止决定。"],
  ["生产放行", "客户 IT", "核验固定版和联合审批，补齐生产放行凭证。"],
  ["灰度与回退", "客户 IT", "核对灰度批次和恢复时间线，补齐放行及回退回执。"],
  ["客户接管", "客户运营", "用客户账号独立完成演练，记录接管回执。"],
  ["验收与结算", "项目负责人", "逐项核账与验收，补齐客户签认和资产接收凭证。"],
  ["运营与增长复盘", "客户运营", "核对经营数据，验证效率改善是否影响解决率和复购。"],
  ["续约与扩围", "商务", "比较续约与扩围成本，核验客户选择与新增范围授权。"],
] as const;

export const chenghaiActivities = activities.map(([title, owner, next], index) => ({
  code: `A${String(index + 1).padStart(2, "0")}`, title, owner, next,
}));

// Evidence missing in the delivered case packet. The linked fixed-version review
// and Workflow ledger show any subsequently recorded approval or receipt.
const pendingDeliveries = new Set([
  "A03-T03", "A06-T06", "A09-S02", "A11-T11", "A11-D01", "A12-T12", "A15-T15",
  "A16-T16", "A17-T17", "A18-T18", "A18-D02", "A19-T19", "A19-D02",
  "A20-T20", "A21-T21", "A22-T22", "A22-D03", "A23-S02", "A24-D03",
]);

export function chenghaiCaseEvidencePending(code: string) {
  return pendingDeliveries.has(code);
}

export function isChenghaiConsultingStep(sub: string | null) {
  return chenghaiActivities.some(({ code }) => sub === `consulting-${code}`);
}
