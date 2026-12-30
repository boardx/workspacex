import { describe, expect, it } from "vitest";
import {
  agentSummary,
  base,
  flow,
  handoff,
  initialSession,
  next,
  observation,
  review,
  selectIdea,
  signals,
  sourceIds,
  stages,
  stagesForStep,
  startOf,
  testResult,
  testTurn,
} from "../components/workshop-studio/workshop-model";

describe("移动白板设计思维工作坊", () => {
  it("依次走完五阶段，只在试推时记一次模型快照，交接后不再前进", () => {
    let session = initialSession();
    const visited: string[] = [];
    const starts: number[] = [];
    for (let step = 0; step <= 10; step++) {
      expect(session.step).toBe(step);
      const stage = stages[stagesForStep[step]!];
      if (visited.at(-1) !== stage) {
        visited.push(stage);
        starts.push(step);
      }
      expect(session.attempts).toHaveLength(step < 8 ? 0 : 1);
      if (step < 10) session = next(session);
    }
    expect(visited).toEqual(["共情", "定义", "构思", "原型", "测试"]);
    expect(starts).toEqual(startOf);
    expect(session.attempts).toEqual([session.spec]);
    expect(session.attempts[0]).not.toBe(session.spec);
    expect(next(session)).toEqual(session);
    expect(initialSession().attempts).toEqual([]);
  });

  it.each([false, true])("两次 AI 传递与交接沿用授权范围，分享直行对照为 %s", (shareExtra) => {
    const session = { ...initialSession(), shareExtra, note: "  仅给队友看的现场补记  " };
    expect(flow(session, 0)[2]).toContain("E03");
    expect(observation(session)).toBe("仅给队友看的现场补记");
    expect(flow(session, 1)[2]).toContain("仅给队友看的现场补记");
    const summary = flow(session, 3);
    const secondOpinion = flow(session, 4);
    expect(summary[0]).toBe("你 → 整理 AI");
    expect(secondOpinion[0]).toBe("整理 AI → 复核 AI");
    const authorized = shareExtra ? "E02 · E04" : "E02";
    expect(sourceIds(session)).toBe(authorized);
    expect(summary[2]).toBe(authorized + " · 脱敏记录");
    expect(secondOpinion[2]).toBe(authorized + " · 独立复核");

    const sheet = handoff(session);
    expect(sheet).toContain("证据　" + authorized + " · " + review(session));
    const shared = [...summary, ...secondOpinion, agentSummary(session), review(session), ...sheet].join("\n");
    expect(shared).not.toMatch(/E03|个人访谈|仅给队友看的现场补记/);
    if (shareExtra) {
      expect(review(session)).toMatch(/E04.*直行.*没有停顿/);
    } else {
      // A missing source may be requested by ID, but cannot be cited as an observation.
      expect(review(session)).toMatch(/没有直行对照.*补充.*E04/);
      expect(shared).not.toMatch(/E04.*直行.*没有停顿/);
    }
  });

  it("空白补记回退到所选观察，个人原话不进入摘要或交接", () => {
    for (const [signal, text] of signals.entries()) {
      const session = { ...initialSession(), signal, note: "  \n " };
      expect(observation(session)).toBe(text);
      expect([agentSummary(session), review(session), ...handoff(session)].join("\n")).not.toContain(text);
    }
  });

  it.each([
    { idea: 0, spec: { width: 165, depth: 55, mass: 22 }, ok: true, result: "余量 13.8 cm" },
    { idea: 1, spec: { width: 145, depth: 35, mass: 22 }, ok: true, result: "余量 0.4 cm" },
    { idea: 2, spec: { width: 145, depth: 55, mass: 16 }, ok: false, result: "还差 6.2 cm" },
  ])("切换设计 $idea 时仅改变对应参数，并如实交接试推结果", ({ idea, spec, ok, result }) => {
    const previous = { ...initialSession(), spec: { width: 185, depth: 30, mass: 12 } };
    const chosen = selectIdea(previous, idea);
    expect(chosen.spec).toEqual(spec);
    expect(testTurn(chosen.spec).ok).toBe(ok);
    expect(testResult(chosen.spec)).toBe(result);
    const sheet = handoff(chosen).join("\n");
    expect(sheet).toContain("原方案还差 6.2 cm，当前方案" + result);
    expect(sheet).toContain(ok ? "等待实物复核" : "退回修改并复测");
    expect(sheet).toContain("不能用于现场放行");
    if (idea === 1) expect(sheet).toContain("检查轮架稳定性");
  });

  it("在两侧各留 5 cm 的临界净宽可转动，低于临界值则不通过", () => {
    const { need } = testTurn(base);
    expect(need).toBeCloseTo(Math.sqrt(130 ** 2 + 55 ** 2) + 10, 9);
    expect(testTurn({ ...base, width: need })).toMatchObject({ gap: 0, ok: true });
    expect(testTurn({ ...base, width: need - 0.01 }).ok).toBe(false);
    expect(testTurn({ ...base, mass: 12 })).toEqual(testTurn(base));
  });

  it("转向通过也不能据此认定推力减小，仍由选中的队友复核", () => {
    const session = { ...initialSession(), question: 1, owner: 2 };
    expect(agentSummary(session)).toContain("没有测量推力");
    expect(review(session)).toContain("几何试推无法验证人的用力感");
    const sheet = handoff(session).join("\n");
    expect(sheet).toContain("复核人　苏晴");
    expect(sheet).toContain("先测起推力和持续推力");
    expect(flow(session, 9)[0]).toBe("你 → 苏晴");
    expect(flow(session, 10)[0]).toBe("苏晴 → 你");
  });
});

describe("转向极限与动画共用同一几何模型", () => {
  it("不够宽时在第一次接触边界处停止", () => {
    const { stop } = testTurn(base);
    expect(stop).toBeGreaterThan(0);
    expect(stop).toBeLessThan(Math.PI / 2);
    expect(130 * Math.cos(stop) + base.depth * Math.sin(stop) + 10).toBeCloseTo(base.width);
    expect(testTurn({ ...base, width: 135 }).stop).toBe(0);
    expect(testTurn({ ...base, width: 165 }).stop).toBeCloseTo(Math.PI / 2);
  });
});
