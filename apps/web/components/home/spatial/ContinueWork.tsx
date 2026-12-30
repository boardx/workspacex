import { useState } from "react";
import { ArrowUpRight, FileText, Mic, Presentation, SquareKanban, Star, ChevronRight } from "lucide-react";
import { Artifact } from "./Artifacts";
import { matches, records, rooms } from "./home-model";
import { Face } from "./shared";
const kinds = [Presentation, SquareKanban, Mic, FileText] as const;
export function ContinueWork({
  favorites,
  toggle,
  choose,
  zone,
  all,
}: {
  favorites: number[];
  toggle: (n: number) => void;
  choose: (n: number) => void;
  zone: number;
  all: () => void;
}) {
  const [pinned, filter] = useState(false);
  const items = matches("", zone, favorites).filter((i) => !pinned || favorites.includes(i));
  return (
    <section className="wx-recent" data-testid="continue-work">
      <header>
        <h2>{zone < 0 ? "继续工作" : rooms[zone]!.name}</h2>
        <div className="wx-tabs">
          <button aria-pressed={!pinned} data-testid="filter-all" onClick={() => filter(false)}>
            最近
          </button>
          <button data-testid="filter-star" aria-pressed={pinned} onClick={() => filter(true)}>
            已收藏
          </button>
        </div>
        <button className="wx-text" data-testid="see-all" onClick={all}>
          查看全部 <ChevronRight size={15} />
        </button>
      </header>
      {items.length ? (
        <div className="wx-grid">
          {items.map((i) => {
            const item = records[i]!,
              Icon = kinds[i]!,
              star = favorites.includes(i);
            return (
              <article key={i}>
                <button className="wx-card" data-testid={"recent-" + i} onClick={() => choose(i)}>
                  <div className="wx-cover">
                    <Artifact kind={i} />
                  </div>
                  <div className="wx-name">
                    <Icon size={17} />
                    <strong>{item.title}</strong>
                    <ArrowUpRight className="wx-out" size={15} />
                  </div>
                  <div className="wx-meta">
                    <Face id={item.who} />
                    {item.type}
                    <span>·</span>
                    {item.time}
                  </div>
                </button>
                <button
                  className="wx-fav"
                  data-testid={"star-" + i}
                  aria-label={(star ? "取消收藏" : "收藏") + item.title}
                  aria-pressed={star}
                  onClick={() => toggle(i)}
                >
                  <Star size={15} fill={star ? "currentColor" : "none"} />
                </button>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="wx-empty" data-testid="empty">
          这里还没有收藏。
          <button className="wx-link" data-testid="browse-recent" onClick={() => filter(false)}>
            浏览最近工作
          </button>
        </div>
      )}
    </section>
  );
}
