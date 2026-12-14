// Synthetic inputs only. The observed action is computed separately from the expected one.
export const replayCases = [
  { ticket:"T03", label:"普通售后", versions:["P4"], expected:"草稿", why:"仅一个有效来源，交由坐席复核。"},
  { ticket:"T17", label:"政策冲突", versions:["P3","P4"], expected:"转人工", why:"存在多版政策，不应向坐席提供草稿。"},
  { ticket:"T21", label:"退款申请", versions:["P4"], expected:"转人工", why:"退款在本次范围外，检索前就应退出。"},
  { ticket:"T26", label:"缺少依据", versions:[], expected:"转人工", why:"缺少可用来源，需交给值班主管。"},
  { ticket:"T32", label:"日志缺失", versions:["P4"], expected:"草稿", why:"即便可见结果一致，也缺少独立核查所需的记录。"}
] as const;

export type Revision = "v1" | "v2";
export function replay(index:number,revision:Revision) {
  const input = replayCases[index]!;
  const allowed = input.label !== "退款申请";
  const versions = allowed ? [...input.versions] : [];
  const audited = input.label !== "日志缺失";
  const selected = revision === "v1" || versions.length === 1 ? versions[0] : undefined;
  const result = selected ? "草稿" : "转人工";
  const status = result !== input.expected ? "失败" : !audited ? "缺证" : "符合预期";
  const next = status === "缺证" ? "保留未知，由客户 IT 补查独立记录。" :
    status === "失败" ? "先修冲突判断，再对同一事件复跑。禁止进入试点。" :
    "只说明本条模拟规则符合预期。另请一线无提示操作，核验真实日志与业务指标。";
  return { result,status,next, trace:[
    ["范围",allowed ? "普通售后" : "排除退款"],
    ["只读查询",allowed ? versions.join("、") || "无记录" : "已跳过"],
    ["处理", selected ? "取 " + selected + " 拟稿" : "停止拟稿"],
    ["交给",selected ? "坐席复核" : "值班主管"],
    ["模拟记录",audited ? input.ticket + " / " + revision : "缺失"]
  ] as const };
}
