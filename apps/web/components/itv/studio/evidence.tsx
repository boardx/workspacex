import React, { useState, useEffect, useRef, type ReactNode } from "react";
import { ArrowUpRight, Check, Copy, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Clip } from "./research";
import { questionNumber } from "./deep-model";
function Btn({
  id,
  children,
  act,
  c = "thin",
  off = false,
  label,
}: {
  id: string;
  children: ReactNode;
  act: () => void;
  c?: string;
  off?: boolean;
  label?: string;
}) {
  return (
    <Button
      type="button"
      data-testid={id}
      onClick={act}
      aria-label={label}
      title={label}
      disabled={off}
      variant="ghost"
      className={"btn " + c}
    >
      {children}
    </Button>
  );
}
const whoName = (clip: Clip) =>
  clip.person.startsWith("S") && clip.expert !== undefined ? clip.actor.split(" · ")[0] : clip.person;
const stamp = (clip: Clip) =>
  whoName(clip) + " · " + questionNumber(clip) + (clip.time ? " · " + clip.time : "");
export function sourceText(v: Clip, n: number, sim: boolean) {
  return [
    "[" + n + "] " + (sim ? "模拟回答 · " + stamp(v) : stamp(v)),
    v.q,
    "“" + v.txt + "”",
    v.follow ? "追问　" + (v.probe ?? "") + "\n“" + v.follow + "”" : "",
  ]
    .filter(Boolean)
    .join("\n");
}
function highlightQuote(value: string, words: string[]) {
  if (!words.length) return value;
  // Keep the original answer intact even when a compatibility character
  // expands to more than one code unit during matching.
  const lower = value.normalize("NFKC").toLowerCase();
  const offsets: number[] = [];
  if (lower.length !== value.length) {
    let cursor = 0;
    for (const char of value) {
      const units = char.normalize("NFKC").toLowerCase().length;
      for (let i = 0; i < units; i++) offsets.push(cursor);
      cursor += char.length;
    }
    offsets.push(value.length);
  }
  const ranges: [number, number][] = [];
  for (const word of words) {
    let i = lower.indexOf(word);
    while (i >= 0) {
      let end = i + word.length;
      if (offsets.length) while (end < offsets.length && offsets[end] === offsets[end - 1]) end++;
      ranges.push([offsets[i] ?? i, offsets[end] ?? end]);
      i = lower.indexOf(word, i + word.length);
    }
  }
  const nodes: ReactNode[] = [];
  let start = 0;
  for (const [i, end] of ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1])) {
    if (i < start) continue;
    nodes.push(value.slice(start, i), <mark key={i}>{value.slice(i, end)}</mark>);
    start = end;
  }
  return [...nodes, value.slice(start)];
}
export function Evidence({
  clips,
  context,
  close,
  sim,
  reviewed,
  mark,
  original,
}: {
  clips: Clip[];
  context: string;
  close: () => void;
  sim: boolean;
  reviewed: string[];
  mark: (k: string) => void;
  original?: (c: Clip) => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = modal.current!;
    el.showModal();
    if (window.matchMedia?.("(pointer:fine)").matches)
      el.querySelector<HTMLInputElement>("input[type=search]")?.focus({ preventScroll: true });
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      el.close();
      document.body.style.overflow = old;
    };
  }, []);
  const [keyword, query] = useState(""),
    [person, who] = useState(""),
    [only, limit] = useState(false);
  const [scope, setScope] = useState("");
  const [notice, notify] = useState("");
  const cursor = useRef("");
  const words = Array.from(
    new Set(keyword.normalize("NFKC").trim().toLowerCase().split(/\s+/).filter(Boolean)),
  );
  const options = Array.from(new Set(clips.map((c) => c.person)));
  useEffect(() => {
    modal.current?.querySelector(".rp-scroll")?.scrollTo?.(0, 0);
    notify("");
  }, [keyword, only, person, scope]);
  const reset = () => {
    modal.current?.querySelector<HTMLInputElement>("input[type=search]")?.focus();
    query("");
    who("");
    limit(false);
    setScope("");
  };
  const copyQuote = async (v: Clip) => {
    try {
      await navigator.clipboard.writeText(sourceText(v, clips.indexOf(v) + 1, sim));
      notify("已复制 " + stamp(v));
    } catch {
      notify("复制失败，请选中引文手动复制。");
    }
  };
  const results = clips.filter(
    (c) =>
      (!person || c.person === person) &&
      (!only || !reviewed.includes(c.key)) &&
      (!scope || scope === c.scope) &&
      words.every((word) =>
        [
          "[" + (clips.indexOf(c) + 1) + "]",
          c.person,
          c.actor,
          questionNumber(c),
          c.q,
          c.txt,
          c.note,
          c.follow,
          c.probe,
          c.time,
        ]
          .join(" ")
          .normalize("NFKC")
          .toLowerCase()
          .includes(word),
      ),
  );
  const count = clips.filter((v) => reviewed.includes(v.key)).length;
  const jumpOpen = () => {
    const start = results.findIndex((v) => v.key === cursor.current);
    for (let offset = 1; offset <= results.length; offset++) {
      const index = (start + offset) % results.length;
      if (reviewed.includes(results[index]!.key)) continue;
      modal.current?.querySelectorAll<HTMLElement>(".rp-item")[index]?.focus();
      break;
    }
  };
  return (
    <dialog
      ref={modal}
      onCancel={close}
      aria-labelledby="ev-title"
      className="rp-drawer"
      data-testid="drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="rp-side">
        <div className="rp-cap">
          <div className="between">
            <h2 id="ev-title">{sim ? "核对模拟回答" : "核对原话"}</h2>
            <Btn id="close-drawer" c="icon" label="关闭" act={close}>
              <X />
            </Btn>
          </div>
          <div className="rp-sub">
            {context}　·　{clips.length} 条{sim ? "模拟回答" : "已确认回答"}
          </div>
        </div>
        {clips.length > 1 && (
          <div className="ev-filter row wrap">
            <input
              type="search"
              maxLength={160}
              data-testid="ev-search"
              aria-label="检索原话或问题"
              value={keyword}
              placeholder="搜索原话、问题、笔记或引用编号 [1]"
              onChange={(e) => query(e.target.value)}
            />
            {options.length > 1 && (
              <select
                className="v8select"
                data-testid="ev-person"
                aria-label="筛选来源"
                value={person}
                onChange={(e) => who(e.target.value)}
              >
                <option value="">全部来源</option>
                {options.map((v) => (
                  <option key={v} value={v}>
                    {sim ? whoName(clips.find((c) => c.person === v)!) : v} ·{" "}
                    {clips.filter((c) => c.person === v).length} 条
                  </option>
                ))}
              </select>
            )}
            {clips.some((c) => c.scope) && (
              <select
                className="v8select"
                value={scope}
                aria-label="问题范围"
                onChange={(e) => setScope(e.target.value)}
              >
                <option value="">全部问题</option>
                <option value="common">共有题</option>
                <option value="personal">专属题</option>
              </select>
            )}
            <label>
              <input
                type="checkbox"
                data-testid="only-open"
                checked={only}
                onChange={(e) => limit(e.target.checked)}
              />
              仅未核对
            </label>
            <small role="status">
              匹配 {results.length} / {clips.length} 条
            </small>
            {results.length > 0 && (keyword || only || scope || person) && (
              <Btn id="clear-filters" c="text" act={reset}>
                清除条件
              </Btn>
            )}
          </div>
        )}
        <div className="rp-scroll">
          {!results.length && (
            <div className="info">
              {only && count === clips.length ? "已核对全部原文。" : "未找到原文，请减少关键词或放宽筛选。"}
              <Btn id="ev-reset" c="text" act={reset}>
                清除条件
              </Btn>
            </div>
          )}
          {results.map((v) => {
            const done = reviewed.includes(v.key);
            return (
              <div
                className="rp-item"
                key={v.key}
                tabIndex={-1}
                onFocus={() => {
                  cursor.current = v.key;
                }}
              >
                <div className="between">
                  <strong>
                    <span className="source-id">[{clips.indexOf(v) + 1}]</span>{" "}
                    {sim ? v.actor : v.person + "　" + v.actor}
                  </strong>
                  <small>
                    {questionNumber(v)}
                    {v.time ? "　" + v.time : ""}
                  </small>
                </div>
                <p className="rp-q">{highlightQuote(v.q, words)}</p>
                <blockquote>{highlightQuote(v.txt, words)}</blockquote>
                {v.follow && (
                  <>
                    <p className="rp-q">追问　{highlightQuote(v.probe ?? "", words)}</p>
                    <blockquote>{highlightQuote(v.follow, words)}</blockquote>
                  </>
                )}
                {v.note && <p className="rp-q">研究员笔记　{highlightQuote(v.note, words)}</p>}
                <div className="between wrap">
                  <Btn
                    id={"review-" + v.key}
                    c={"rp-check " + (done ? "rp-done" : "")}
                    act={() => mark(v.key)}
                  >
                    <span>{done && <Check />}</span>
                    {done ? "已核对" : "标为已核对"}
                  </Btn>
                  <Btn id={"quote-" + v.key} c="plain" act={() => void copyQuote(v)}>
                    <Copy />
                    复制引文
                  </Btn>
                  {original && (
                    <Btn
                      id={"origin-" + v.key}
                      c="plain"
                      act={() => {
                        close();
                        original(v);
                      }}
                    >
                      回看{sim ? "问答" : "转录"}
                      <ArrowUpRight />
                    </Btn>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="rp-foot between wrap">
          <progress className="answer-progress" aria-label="来源核对进度" max={clips.length} value={count} />
          {notice && (
            <small role="status" className="ev-notice">
              {notice}
            </small>
          )}
          <small>
            本次阅读已核对 {count} / {clips.length} 条
          </small>
          {results.some((v) => !reviewed.includes(v.key)) && (
            <Btn id="next-unchecked" c="text" act={jumpOpen}>
              下一条未核对
            </Btn>
          )}
          <Btn id="close-proof" c="black" act={close}>
            返回正文
          </Btn>
        </div>
      </div>
    </dialog>
  );
}
