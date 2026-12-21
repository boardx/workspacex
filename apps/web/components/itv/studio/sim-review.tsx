import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  MessageSquareText,
  UserRound,
  UsersRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Portrait } from "./catalog";
import { pretty, qid } from "./material";
import { keyOf, type Item } from "./questions";
import { roleText, type answered, type SimState } from "./sim-state";
import "./sim-review.css";

type Row = ReturnType<typeof answered>[number];

export function SimReview({
  state,
  rows,
  active,
  busy,
  pick,
  back,
  heading,
  editor,
}: {
  state: SimState;
  rows: Row[];
  active: Item;
  busy: boolean;
  pick: (expert: number, position: number) => void;
  back: () => void;
  heading: ReactNode;
  editor: ReactNode;
}) {
  const [editing, setEditing] = useState("");
  const input = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (editing) input.current?.querySelector("textarea")?.focus();
  }, [editing]);

  // Question indexes are relative to each expert's outline. Only the question ID
  // can align shared answers without conflating different experts' personal prompts.
  const byQuestion = new Map<string, Row[]>();
  for (const row of rows) {
    const list = byQuestion.get(row.q.id);
    if (list) list.push(row);
    else byQuestion.set(row.q.id, [row]);
  }
  const questions = state.items.filter((q) => byQuestion.has(q.id));
  const current = byQuestion.has(active.id) ? active : questions[0]!;
  const index = questions.indexOf(current);
  const responses = byQuestion.get(current.id)!;
  const shared = current.owner === null;
  const followUps = rows.filter((row) => row.t.follow);
  const name = (e: number) => state.profiles[e]!.name;
  const focus = (row: Row) => {
    setEditing("");
    pick(row.e, row.i);
  };
  const move = (id: string) => {
    const group = byQuestion.get(id)!;
    focus(group.find((row) => row.e === state.expert) ?? group[0]!);
  };
  const [fromLog, focusLog] = useState<Row>();
  const target = useRef<HTMLElement>(null);
  useEffect(() => {
    if (fromLog) target.current?.focus();
  }, [fromLog]);

  return (
    <>
      <main className="sim-review" data-testid="sim-review-panel">
        {heading}
        <fieldset disabled={busy}>
          <div className="row wrap review-pager">
            <select
              className="v8select"
              aria-label="切换已回答的问题"
              data-testid="review-question"
              value={current.id}
              onChange={(e) => move(e.target.value)}
            >
              {questions.map((q) => {
                const first = byQuestion.get(q.id)![0]!;
                return (
                  <option key={q.id} value={q.id}>
                    {q.owner === null ? "共有题" : name(q.owner) + "专属"} · {qid(first.i)}　
                    {pretty(q.text, 36)}
                  </option>
                );
              })}
            </select>
            <div className="row">
              <Button
                variant="ghost"
                className="btn thin icon"
                aria-label="上一道已答题"
                disabled={index === 0}
                onClick={() => move(questions[index - 1]!.id)}
              >
                <ChevronLeft />
              </Button>
              <small>
                {index + 1} / {questions.length}
              </small>
              <Button
                variant="ghost"
                className="btn thin icon"
                aria-label="下一道已答题"
                disabled={index === questions.length - 1}
                onClick={() => move(questions[index + 1]!.id)}
              >
                <ChevronRight />
              </Button>
            </div>
          </div>
          <div className="row wrap qbar">
            <span className="badge violet">
              {shared ? <UsersRound /> : <UserRound />}
              {shared ? "共有问题" : "专属问题"}
            </span>
            <span className="muted">
              {shared
                ? responses.length + " / " + state.selected.length + " 位专家已回答"
                : "仅向" + name(current.owner!) + "提问"}
            </span>
          </div>
          <h2 className="questiontitle" data-testid="current-question">
            {current.text}
          </h2>
          {responses.map((row) => {
            const { e, i, t, q } = row;
            const key = keyOf(e, q);
            const open = editing === key && state.expert === e && active.id === q.id;
            const profile = state.profiles[e]!;
            return (
              <article
                key={key}
                ref={state.expert === e ? target : undefined}
                tabIndex={-1}
                className="review-response"
                data-testid={"review-answer-" + e}
                aria-label={profile.name + "的模拟回答"}
              >
                <div className="between wrap">
                  <div className="row">
                    <Portrait e={profile} />
                    <div>
                      <strong>{profile.name}</strong>
                      <small>{roleText(profile)}</small>
                    </div>
                  </div>
                  <Button
                    className="btn plain"
                    variant="ghost"
                    data-testid={"review-origin-" + e}
                    onClick={() => {
                      focus(row);
                      back();
                    }}
                  >
                    查看原题 <ArrowRight />
                  </Button>
                </div>
                <p>{t.a}</p>
                {t.follow && (
                  <div className="follow">
                    <strong>追问　{t.probe}</strong>
                    <p data-testid={state.expert === e ? "probe-answer" : "review-follow-" + e}>{t.follow}</p>
                  </div>
                )}
                <Button
                  data-testid={"review-probe-" + e}
                  aria-expanded={open}
                  className="btn text"
                  variant="ghost"
                  onClick={() => {
                    if (!open) pick(e, i);
                    setEditing(open ? "" : key);
                  }}
                >
                  <MessageSquareText />
                  {open
                    ? "收起追问"
                    : state.drafts[key + "|" + q.text]?.trim()
                      ? "继续编辑追问"
                      : "向" + profile.name + "追问"}
                </Button>
                {open && (
                  <div ref={input} className="review-editor">
                    {editor}
                  </div>
                )}
              </article>
            );
          })}
          <Button variant="ghost" data-testid="review-back" className="btn thin" onClick={back}>
            <ArrowLeft /> 返回生成模拟回答
          </Button>
        </fieldset>
      </main>
      <aside className="sim-review-log" data-testid="context">
        <div className="between">
          <h2>追问记录</h2>
          <span className="badge violet">{followUps.length} 条</span>
        </div>
        {followUps.length === 0 && <p>选择一条模拟回答，追问判断依据或可能的反例。</p>}
        {followUps.map((row) => (
          <Button
            key={keyOf(row.e, row.q)}
            variant="ghost"
            className="btn opinion"
            disabled={busy}
            data-testid={"review-log-" + row.e + "-" + row.i}
            onClick={() => {
              focus(row);
              focusLog(row);
            }}
          >
            <span>
              <strong>
                {name(row.e)} · {qid(row.i)}
              </strong>
              <span>{pretty(row.t.probe ?? "", 52)}</span>
            </span>
            <ChevronRight />
          </Button>
        ))}
        <div className="info violet">
          每条回答显示最近一次追问。历史追问可在提纲的历史版本中回看。模拟观点不计入真人样本。
        </div>
      </aside>
    </>
  );
}
