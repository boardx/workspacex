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
  marks: Set<string>;
}) {
  const today = dateKey(now);
  const month = day.slice(0, 7);
  const first = month + "-01";
  const prev = offsetDate(first, -1).slice(0, 7) + "-01";
  const next = offsetDate(first, 32).slice(0, 7) + "-01";
  const offset = (new Date(first).getUTCDay() + 6) % 7;
  const weeks = Math.ceil((offset + Number(offsetDate(next, -1).slice(8))) / 7);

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
            onClick={() => setDay(prev)}
          >
            <ChevronLeft size={17} />
          </button>
          <button
            className="mc-iconbutton"
            aria-label="下个月"
            data-testid="next-month"
            onClick={() => setDay(next)}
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
            return (
              <button
                key={d}
                data-testid={"date-" + d}
                onClick={() => setDay(d)}
                aria-label={shortDate(d) + (marks.has(d) ? " 有会议" : "")}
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
