import { type ReactNode } from "react";
import {
  ArrowDown,
  Bot,
  Check,
  CircleDashed,
  ClipboardCheck,
  CornerDownRight,
  Eye,
  EyeOff,
  FileText,
  Gauge,
  LockKeyhole,
  PencilLine,
  RotateCcw,
  ScanSearch,
  Sparkles,
  UsersRound,
} from "lucide-react";
import {
  agentSummary,
  base,
  describe,
  handoff,
  ideas,
  inputs,
  observation,
  questions,
  review,
  selectIdea,
  signals,
  sourceIds,
  team,
  testResult,
  testTurn,
  type Session,
} from "./workshop-model";

export function Face({ id }: { id: number }) {
  const who = team[id]!;
  // eslint-disable-next-line @next/next/no-img-element -- bundled with the offline prototype
  return <img src={who.image} alt={who.name} className="face" width={32} height={32} />;
}
function Quote({ id, children, description }: { id: number; children: ReactNode; description?: string }) {
  const who = team[id]!;
  return (
    <div className="quote" data-testid={"speech-" + id}>
      <div className="person">
        <Face id={id} />
        <b>{who.name}</b>
        <small>{description ?? who.job}</small>
      </div>
      <p>{children}</p>
    </div>
  );
}
function Choice({
  name,
  choices,
  value,
  onChange,
  sub,
}: {
  name: string;
  choices: readonly string[];
  value: number;
  onChange: (i: number) => void;
  sub?: string[];
}) {
  return (
    <div className="choices" data-testid={"choices-" + name}>
      {choices.map((c, i) => (
        <button
          key={c}
          data-testid={name + "-" + i}
          className={"option" + (value === i ? " selected" : "")}
          aria-pressed={value === i}
          onClick={() => onChange(i)}
        >
          <span className="radio">{value === i && <Check size={13} strokeWidth={3} />}</span>
          <span>
            {c}
            {sub?.[i] && <small>{sub[i]}</small>}
          </span>
        </button>
      ))}
    </div>
  );
}
const evidence = [
  ["E02", "现场观察", "同一块白板在教室门口的直角转弯处停了一次，轮组方向没有记录。"],
  ["E04", "直行对照", "同一人推同一块板，在直线通道没有停顿。使用者依然觉得费力。"],
] as const;
function Agent({ second, children }: { second?: boolean; children: ReactNode }) {
  const Icon = second ? ScanSearch : Sparkles;
  return (
    <div
      data-testid={second ? "agent-review" : "agent-evidence"}
      className={"machine" + (second ? " second" : "")}
    >
      <div className="person">
        <Icon size={17} />
        <b>{second ? "复核 AI" : "整理 AI"}</b>
        <small>{second ? "检查反例" : "整理来源"}</small>
      </div>
      <p>{children}</p>
    </div>
  );
}
type Props = {
  s: Session;
  change: (patch: Partial<Session>) => void;
  navigate: (s: Session) => void;
  testing: boolean;
  hide: boolean;
  setHide: (flag: boolean) => void;
  replay: () => void;
};
export function Steps({ s, change, navigate, testing, replay, hide, setHide }: Props) {
  const input = inputs[s.idea]!,
    t = testTurn(s.spec);
  switch (s.step) {
    case 0:
      return (
        <>
          <Quote id={3} description="教师 · 访谈 E03">
            “我一个人推的时候，感觉很重。尤其到教室门口，总要停下来调整一下。”
          </Quote>
          <div className="prompt">你想先跟进哪条线索？</div>
          <Choice
            name="signal"
            choices={signals}
            value={s.note.trim() ? -1 : s.signal}
            onChange={(signal) => change({ signal, note: "" })}
          />
          <label className="freeform">
            <PencilLine size={16} />
            <input
              aria-label="我的观察"
              data-testid="your-note"
              value={s.note}
              maxLength={70}
              onChange={(e) => change({ note: e.target.value })}
              placeholder="或写下你的观察…"
            />
          </label>
          <small className="hint">
            <LockKeyhole size={13} />
            仅向两位队友分享你选中的线索
          </small>
        </>
      );
    case 1:
      return (
        <>
          <p className="own">
            <b>你的线索</b>
            {observation(s)}
          </p>
          <Quote id={2}>“我回看了现场记录。白板只在转角停过一次，当时并没有测推力。”</Quote>
          <Quote id={1}>
            {s.note.trim()
              ? "“先保留你的观察，试着找一条能推翻它的证据。”"
              : s.signal === 2
                ? "“先试试单人能否转过去，再判断是否真的需要两个人。”"
                : s.signal === 0
                  ? "“感觉重和板体太重是两回事，我们还缺一条直行对照。”"
                  : "“如果是转角的问题，同一块板直行时也会停下来吗？”"}
          </Quote>
          <button
            className={"option check-row" + (s.shareExtra ? " selected" : "")}
            data-testid="source-extra"
            aria-pressed={s.shareExtra}
            onClick={() => change({ shareExtra: !s.shareExtra })}
          >
            <span className="radio">{s.shareExtra && <Check size={13} />}</span>附上苏晴的直行对照 E04
          </button>
          {s.shareExtra && <p className="compact">{evidence[1][2]}</p>}
        </>
      );
    case 2:
      return (
        <>
          <p className="copy">把观察变成可测试的问题，保留有分歧的解释。</p>
          <Choice
            name="question"
            choices={questions}
            value={s.question}
            onChange={(question) => change({ question })}
          />
          <div className="prompt">允许两个 AI 读取的材料</div>
          {evidence.slice(0, s.shareExtra ? 2 : 1).map(([k, title, body]) => (
            <p className="evidence" data-testid={"record-" + k} key={k}>
              <b>
                {k}　{title}
              </b>
              {body}
            </p>
          ))}
          <small className="hint">
            <LockKeyhole size={14} />
            访谈原话 E03 与个人笔记不交给 AI
          </small>
        </>
      );
    case 3:
    case 4:
      return (
        <>
          <p className="own">
            <b>{sourceIds(s)}</b>
            {questions[s.question]}
          </p>
          <div className="flex-row tiny">
            <b>可移除的建议层</b>
            <button className="text-btn" data-testid="hide-suggestion" onClick={() => setHide(!hide)}>
              {hide ? <Eye size={14} /> : <EyeOff size={14} />}
              {hide ? "显示" : "隐藏"}
            </button>
          </div>
          {!hide ? (
            <>
              <Agent>{agentSummary(s)}</Agent>
              <div className="transfer">
                <ArrowDown size={16} />
                {s.step === 3 ? "只交接问题、来源编号与使用范围" : "复核 AI 重新读取获准的原始记录"}
              </div>
              {s.step === 4 ? (
                <Agent second>{review(s)}</Agent>
              ) : (
                <p className="hint">
                  <Bot size={17} />
                  复核 AI 等待接手，不读取第一份结论
                </p>
              )}
            </>
          ) : (
            <>
              {evidence.slice(0, s.shareExtra ? 2 : 1).map(([k, title, body]) => (
                <p className="evidence" key={k}>
                  <b>
                    {k}　{title}
                  </b>
                  {body}
                </p>
              ))}
            </>
          )}
          {s.step === 4 && (
            <>
              <div className="prompt">由你确定后续方向</div>
              <button
                className="text-btn"
                data-testid="revise-question"
                onClick={() => navigate({ ...s, step: 2, question: s.question ? 0 : 1 })}
              >
                <RotateCcw size={14} />
                换个问题重新复核
              </button>
              {!s.shareExtra && (
                <button
                  className="text-btn"
                  data-testid="recover-evidence"
                  onClick={() => navigate({ ...s, step: 1, shareExtra: true })}
                >
                  回到访谈，补充 E04
                </button>
              )}
            </>
          )}
        </>
      );
    case 5:
      return (
        <>
          <p className="copy">{questions[s.question]} 两位同伴已独立提案，你来决定先试哪个。</p>
          <Choice
            name="idea"
            choices={ideas}
            value={s.idea}
            onChange={(i) => change(selectIdea(s, i))}
            sub={["苏晴 · 给转弯留出更多空间", "陈默 · 缩小转动时的占地", "林夏 · 保持外形尺寸不变"]}
          />
          <Quote id={s.idea === 0 ? 2 : 1}>
            {
              [
                "“只改转角的净宽，就能比较同一块板的差别。”",
                "“缩短轮架也许能转过去，但还要单独测稳定性。”",
                "“重量可能影响推力。这轮几何试验只能检查转向空间。”",
              ][s.idea]
            }
          </Quote>
        </>
      );
    case 6:
      return (
        <>
          <p className="own">
            <b>模型 07</b>
            {ideas[s.idea]}
          </p>
          <div className="geometry" data-testid="geometry">
            <div className="flex-row">
              <b>{input.name}</b>
              <strong>
                {s.spec[input.key]} <small>{input.unit}</small>
              </strong>
            </div>
            <input
              type="range"
              data-testid="model-size"
              aria-label={input.name}
              min={input.min}
              max={input.max}
              step={input.step}
              value={s.spec[input.key]}
              onChange={(e) => change({ spec: { ...s.spec, [input.key]: Number(e.target.value) } })}
            />
            <div className="flex-row">
              <small>
                {input.min} {input.unit}
              </small>
              <small>
                原值 {base[input.key]} {input.unit}
              </small>
              <small>
                {input.max} {input.unit}
              </small>
            </div>
          </div>
          <p className="compact">
            板宽固定为 130 cm。
            {inputs
              .filter((_, i) => i !== s.idea)
              .map((q) => q.name + " " + s.spec[q.key] + " " + q.unit)
              .join("，")}
            。
          </p>
          <Agent>
            先把白板看成矩形。在方形转角原地旋转时，按对角线再加两侧各 5 cm 余量估算。重量不改变几何尺寸。
          </Agent>
          {s.spec[input.key] === base[input.key] && <p className="warn">请改变一个数值再试推。</p>}
        </>
      );
    case 7:
      return (
        <>
          <p className="copy">把原方案和新方案放到同一个转角比较，查看有没有足够的原地转动空间。</p>
          <p className="evidence">
            <b>原方案 · 净宽 145 cm</b>白板宽 130 cm，轮架深 55 cm，重 22 kg。
          </p>
          <p className="own">
            <b>待测</b>
            {describe(s)}
          </p>
          <p className="hint">
            <Gauge size={16} />
            模拟几何试验，无法测量实际推力
          </p>
        </>
      );
    case 8:
      return testing ? (
        <div className="running" data-testid="testing">
          <CircleDashed size={32} />
          正在转动白板…
        </div>
      ) : (
        <>
          <div className={"result" + (!t.ok ? " fail" : "")} data-testid="test-result">
            <b>{t.ok ? "模型通过" : "转向空间不足"}</b>
            <strong>{testResult(s.spec)}</strong>
            <p>
              原方案还差 {Math.abs(testTurn(base).gap).toFixed(1)} cm。新模型需要 {t.need.toFixed(1)}{" "}
              cm，当前净宽 {s.spec.width} cm。
              {!t.ok && "在 " + ((t.stop * 180) / Math.PI).toFixed(1) + "° 处停止。"}
            </p>
          </div>
          <Quote id={1}>
            {t.ok
              ? "“这个模型能转过去，下一步用实物核对推力和安全性。”"
              : "“当前条件没有解决转向问题。我们可以换一个假设再试一次。”"}
          </Quote>
          <button data-testid="iterate" className="text-btn" onClick={() => navigate({ ...s, step: 5 })}>
            <RotateCcw size={15} />
            换个方案再试
          </button>
          <button data-testid="replay-turn" className="text-btn" onClick={replay}>
            <CornerDownRight size={15} />
            回放试推
          </button>
          {s.attempts.length > 1 && <div className="prompt">已记录 {s.attempts.length} 次试推</div>}
        </>
      );
    case 9:
      return (
        <>
          <p className="copy">将结果和未决问题交给下一位同事。接手者只看脱敏记录、试推结果和复核要求。</p>
          <Choice
            name="owner"
            choices={["陈默 · 产品工程师", "苏晴 · 用户研究员"]}
            value={s.owner - 1}
            onChange={(i) => change({ owner: i + 1 })}
          />
          <div className="paper">
            {handoff(s)
              .slice(3, 8)
              .map((d) => (
                <p key={d}>{d}</p>
              ))}
          </div>
          <small className="hint">
            <UsersRound size={16} />
            只模拟团队内交接，不会发送真实消息
          </small>
        </>
      );
    default:
      return (
        <>
          <Quote id={s.owner}>
            “已收到。{t.ok ? "我会在下次工作坊前安排实物复核。" : "我会把模型退回修改，保留这次没通过的原因。"}”
          </Quote>
          <div className="prompt">
            <ClipboardCheck size={18} />
            本轮工作记录
          </div>
          <div className="paper">
            {handoff(s)
              .slice(1, 8)
              .map((d) => (
                <p key={d}>{d}</p>
              ))}
          </div>
          <small className="hint">
            <FileText size={14} />
            导出包含 {s.attempts.length} 次试推，已排除私人笔记
          </small>
        </>
      );
  }
}
