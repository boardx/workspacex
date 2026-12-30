import { ArrowRight, Check, MoveHorizontal, ScanSearch, Sparkles, StickyNote, UsersRound } from "lucide-react";
import { ideas, observation, sourceIds, testResult, inputs, type Session } from "./workshop-model";

export function Surface({
  s,
  ai,
  select,
  testing,
}: {
  s: Session;
  ai: boolean;
  select: (n: number) => void;
  testing: boolean;
}) {
  const param = inputs[s.idea]!;
  if (s.step === 0)
    return (
      <div className="spatial-label">
        <UsersRound size={15} />
        Alex　·　苏晴
      </div>
    );
  if (s.step === 1)
    return (
      <div className="spatial-label">
        <StickyNote size={15} />
        <span>{observation(s)}</span>
      </div>
    );
  if (s.step === 2 || (s.step < 5 && !ai))
    return (
      <div className="spatial-label">
        <StickyNote size={15} />
        {sourceIds(s)}　·　原始记录
      </div>
    );
  if (s.step === 3 || s.step === 4)
    return (
      <div className="spatial-label agents" key={s.step}>
        <Sparkles size={16} />
        整理 AI <span className="parcel">{sourceIds(s)}</span>
        <ArrowRight size={16} />
        <ScanSearch size={17} />
        {s.step === 4 ? "复核完成" : "等待复核"}
      </div>
    );
  if (s.step === 5)
    return (
      <div className="idea-tags">
        {ideas.map((idea, n) => (
          <button key={n} data-testid={"table-idea-" + n} onClick={() => select(n)} aria-pressed={s.idea === n}>
            {s.idea === n && <Check size={13} />}
            {idea}
          </button>
        ))}
      </div>
    );
  return (
    <div className="spatial-label">
      <MoveHorizontal size={16} />
      {s.step > 7 && !testing ? testResult(s.spec) : param.name + " " + s.spec[param.key] + " " + param.unit}
    </div>
  );
}
