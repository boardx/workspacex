import { useState } from "react";
import { Calculator } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const capacity = [
  ["班次工单量", "50"],["每单复核分钟", "1"],["需加审件数","10"],
  ["每件额外分钟","4"],["可用复核分钟","60"],
] as const;
const pilot = [
  ["全部样本数","20"],["确认草稿数","16"],["转人工已结清","4"],["人工中位分钟","12"],
  ["辅助中位分钟","8"],["未授权写回次数","0"],["未授权外发次数","0"],
] as const;
const domains = [
  ["战略","客户结果有负责人、基线和可对照的替代方案","请发起人确认目标并补测基线。"],
  ["结构","关键决策有唯一裁决人和可用的替补","召集业务与 IT 填写决策权表，安排替补。"],
  ["流程","已在一线回放正常、例外及恢复流程","从上周真实例外中选一件，进行跨岗推演。"],
  ["激励","正确转人工和报告缺陷不会受到速度考核惩罚","对照现有奖金规则，和主管试行一次质量复核。"],
  ["人员","新手能在无提示下发现错误并接管","安排资深员工带教，换一组样本盲测。"],
] as const;
export function analyze(kind: "capacity" | "pilot", values: string[]): string {
  if (kind === "pilot" && values.slice(5,7).some(v => Number(v) > 0)) {
    return "停止试验并转人工。独立核对未授权动作，复查影响范围。";
  }
  if (values.length !== (kind === "capacity" ? 5 : 7) || values.some(v => !v.trim())) return "证据不完整，请补充空项。未知不能按零处理。";
  const numbers = values.map(Number);
  if (numbers.some(n => !Number.isFinite(n) || n < 0 || n > 1000000)) return "请核对非负数值与单位。";
  const [total=0,b=0,c=0,d=0,e=0,w=0,out=0] = numbers;
  if (!Number.isInteger(total) || !Number.isInteger(c) || !total || c > total) return "请核对总量与子项件数。";
  if (kind === "capacity") {
    if (!b) return "逐单复核时间必须大于零。";
    const need = total*b + c*d;
    const diff = Math.round((need-e)*100)/100;
    return "需要 " + Number(need.toFixed(2)) + " 分钟，" + (diff > 0 ? "缺 " + diff + " 分钟。先增派复核人或减少首批量。" :
      "剩余 " + (-diff) + " 分钟。仍需预留异常高峰与带教时间。");
  }
  if (![b,w,out].every(Number.isInteger) || b+c>total || !d || !e) return "请核对件数、处置分类和计时口径。";
  if (b+c < total) return "还有 " + (total-b-c) + " 件未结清，补齐处置回执。";
  const change = (d-e)/d;
  const rate = b/total;
  const gaps = [total<20 && "样本不足",change<0.25 && "耗时改善不足",rate<0.8 && "确认率不足"].filter(Boolean);
  return "中位耗时变化 " + (-100*change).toFixed(1) + "%，确认率 " + (100*rate).toFixed(1) + "%。" +
    (gaps.length ? gaps.join("、") + "，调整后重测。" : "满足演练阈值，可提交限定评审。仍须独立核对质量、授权和原始记录。");
}

export function FieldTool({ number }: { number: number }) {
  const org = number === 2;
  const kind = org ? "capacity" : "pilot";
  const schema = org ? capacity : pilot;
  const [values,setValues] = useState<string[]>(schema.map(x => x[1]));
  const [observed,setObserved] = useState<number[]>([]);
  const [show,setShow] = useState(false);
  if (!org && number !== 6) return null;
  return <div className="space-y-3 rounded-card border border-border bg-panel p-4" data-testid="field-tool">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 font-semibold"><Calculator className="size-4" />{org ? "组织诊断与班次容量" : "试点证据检查"}</h3>
      <Button data-testid="toggle-tool" variant="outline" aria-expanded={show} onClick={() => setShow(!show)}>{show ? "收起" : "打开试算"}</Button>
    </div>
    {show && <>
      {org && <div className="space-y-2">
        <p className="text-13">只勾选已有证据的事项。未证实项分别转为行动。</p>
        {domains.map(([label,rule],i) => <Button key={label} data-testid={"observed-" + i} aria-pressed={observed.includes(i)}
          variant={observed.includes(i) ? "primary" : "outline"} className="h-auto w-full justify-start whitespace-normal py-2 text-left"
          onClick={() => setObserved(observed.includes(i) ? observed.filter(n => n!==i) : [...observed,i])}>
          {observed.includes(i) ? "已核实" : "待核实"} · {label}　{rule}</Button>)}
        <ul className="list-disc space-y-1 pl-5 text-13 leading-6 text-muted-foreground">
          {domains.map(([label,,next],i) => !observed.includes(i) && <li key={label}>{next}</li>)}
        </ul>
        {observed.length === domains.length && <p>五项已有证据，请客户交叉复核并登记出处。</p>}
      </div>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {schema.map(([label],i) => <label key={label} className="space-y-1 text-12">{label}
          <Input type="number" step="any" min={0} data-testid={"calc-" + i} value={values[i]} onChange={e =>
            setValues(values.map((v,n) => n===i ? e.target.value : v))} /></label>)}
      </div>
      <p aria-live="polite" data-testid="tool-result" className="rounded-control bg-card p-3 text-13 font-medium">{analyze(kind,values)}</p>
      <p className="text-12 text-muted-foreground">{org ? "每班需求 = 全量逐件复核 + 例外额外加审。" : "使用示例门槛，确认与人工结清互斥。"}仅供现场试算，切换活动即重置，不修改正式决定。</p>
    </>}
  </div>;
}
