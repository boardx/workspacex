import { useEffect, useRef, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Landscape } from "./artwork";
import { clock, dateKey, shortDate, weekDay, offsetDate } from "./schedule";

export function Calendar({
  day,
  setDay,
  now,
  marks,
}: {
  day: string;
  setDay: (d: string) => void;
  now: Date;
  marks: Map<string, number>;
}) {
  const today = dateKey(now);
  const month = day.slice(0, 7);
  const first = month + "-01";
  const prev = offsetDate(first, -1).slice(0, 7) + "-01";
  const next = offsetDate(first, 32).slice(0, 7) + "-01";
  const offset = (new Date(first).getUTCDay() + 6) % 7;
  const weeks = Math.ceil((offset + Number(offsetDate(next, -1).slice(8))) / 7);

  const selected = useRef<HTMLButtonElement>(null);
  const moving = useRef(false);
  useEffect(() => {
    if (moving.current) selected.current?.focus();
    moving.current = false;
  }, [day]);

  function shiftMonth(target: string) {
    const last = offsetDate(offsetDate(target, 32).slice(0, 7) + "-01", -1);
    const same = target.slice(0, 8) + day.slice(8);
    return same > last ? last : same;
  }
  function move(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const weekday = (new Date(day).getUTCDay() + 6) % 7;
    const step = new Map([
      ["ArrowLeft", -1],
      ["ArrowRight", 1],
      ["ArrowUp", -7],
      ["ArrowDown", 7],
      ["Home", -weekday],
      ["End", 6 - weekday],
    ]).get(e.key);
    const target =
      step !== undefined
        ? offsetDate(day, step)
        : e.key === "PageUp"
          ? shiftMonth(prev)
          : e.key === "PageDown"
            ? shiftMonth(next)
            : undefined;
    if (!target) return;
    e.preventDefault();
    moving.current = target !== day;
    setDay(target);
  }

  return (
    <section className="mc-my-calendar" data-testid="calendar">
      <div className="mc-landscape" title="本地时间">
        <Landscape />
        <div>
          <strong>{clock(now)}</strong>
          <p>
            {shortDate(today)}　{weekDay(today)}
          </p>
        </div>
      </div>
      <div className="mc-month">
        <div className="mc-month-bar">
          <b>
            {day.slice(0, 4)}年{Number(day.slice(5, 7))}月
          </b>
          <button
            className="mc-iconbutton"
            aria-label="上个月"
            data-testid="prev-month"
            onClick={() => setDay(shiftMonth(prev))}
          >
            <ChevronLeft size={17} />
          </button>
          <button
            className="mc-iconbutton"
            aria-label="下个月"
            data-testid="next-month"
            onClick={() => setDay(shiftMonth(next))}
          >
            <ChevronRight size={17} />
          </button>
        </div>
        <div className="mc-date-grid">
          {Array.from("一二三四五六日").map((c) => (
            <span key={c}>{c}</span>
          ))}
          {Array.from({ length: weeks * 7 }, (_, i) => {
            const d = offsetDate(first, i - offset);
            const label =
              d.slice(0, 4) +
              "年" +
              shortDate(d) +
              " " +
              weekDay(d) +
              " · " +
              (marks.has(d) ? marks.get(d) + " 场会议" : "没有会议");
            return (
              <button
                key={d}
                data-testid={"date-" + d}
                onClick={() => setDay(d)}
                aria-label={label}
                title={label}
                ref={day === d ? selected : undefined}
                tabIndex={day === d ? 0 : -1}
                onKeyDown={move}
                aria-current={d === today ? "date" : undefined}
                aria-pressed={day === d}
                data-in={d.startsWith(month)}
                data-today={d === today}
                data-has={marks.has(d)}
              >
                {Number(d.slice(8))}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
