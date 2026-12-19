import { periods } from "./periods";
import type { Graphic } from "./types";
import { coverArt } from "./report-art";
import { hasCitrusCover } from "../live/survey-citrus";

const green = "#156860",
  sea = "#448e84",
  navy = "#20445a",
  rust = "#8d3e53",
  apricot = "#d4773c",
  grey = "#657373",
  ink = "#223638",
  line = "#dce4e0";
const colors = [green, apricot, rust, navy, "#80968b", "#ad9273"];
const esc = (v: string | number) =>
  String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const t = (
  x: number,
  y: number,
  value: string | number,
  size = 19,
  c = ink,
  weight = 450,
  anchor = "start",
) =>
  '<text x="' +
  x +
  '" y="' +
  y +
  '" font-size="' +
  size +
  '" fill="' +
  c +
  '" font-weight="' +
  weight +
  '" text-anchor="' +
  anchor +
  '">' +
  esc(value) +
  "</text>";
const box = (x: number, y: number, w: number, h: number, fill: string, r = 0) =>
  '<rect x="' +
  x +
  '" y="' +
  y +
  '" width="' +
  Math.max(0, w) +
  '" height="' +
  h +
  '" rx="' +
  r +
  '" fill="' +
  fill +
  '"/>';
const rule = (a: number, b: number, c: number, d: number, col = line, sw = 1, ds = "") =>
  '<path d="M' +
  a +
  " " +
  b +
  " L" +
  c +
  " " +
  d +
  '" fill="none" stroke="' +
  col +
  '" stroke-width="' +
  sw +
  '" stroke-dasharray="' +
  ds +
  '"/>';
const dot = (x: number, y: number, r: number, fill: string) =>
  '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + fill + '"/>';
export const chip = (x: number, y: number, label: string, fill: string) =>
  dot(x, y - 6, 6.5, fill) + t(x + 15, y, label, 17, grey);
export const f = (n: number) => n.toLocaleString("en-US");
export const pc = (v: number, n: number) => (n ? ((v * 100) / n).toFixed(1) + "%" : "—");
const frame = (title: string, source: string, height: number, body: string, alt: string): Graphic => ({
  kind: "graphic",
  title,
  source,
  height,
  alt,
  svg:
    '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="' +
    height +
    '" viewBox="0 0 900 ' +
    height +
    '"><rect width="900" height="' +
    height +
    '" fill="#ffffff"/><g font-family="Arial, PingFang SC, Microsoft YaHei, Noto Sans CJK SC, sans-serif">' +
    body +
    "</g></svg>",
});
type Triple = [string, string, string];
export function metrics(data: Triple[], survey: boolean) {
  const c = survey ? rust : green;
  return {
    ...frame(
      "",
      "",
      134,
      box(0, 0, 900, 134, survey ? "#faf4ee" : "#eff6f3", 6) +
        data
          .map(([label, v, n], i) => {
            const x = i * 300;
            return (
              (i ? rule(x, 23, x, 111, "#d6d9d0") : "") +
              t(x + 24, 33, label, 19, ink, 580) +
              t(x + 24, 81, v, 43, c, 680) +
              t(x + 25, 112, n, 17, grey)
            );
          })
          .join(""),
      data.map((r) => r.join("，")).join("。"),
    ),
    values: data,
  };
}
export function sequence(title: string, source: string, steps: Triple[]) {
  const w = 900 / steps.length;
  let s = rule(w / 2, 42, 900 - w / 2, 42, "#c7d9d4", 3);
  steps.forEach(([name, a, b], i) => {
    const x = (i + 0.5) * w;
    s +=
      dot(x, 42, 27, colors[i]!) +
      t(x, 49, "0" + (i + 1), 20, "white", 700, "middle") +
      t(x, 104, name, 23, ink, 660, "middle") +
      t(x, 140, a, 18, grey, 470, "middle") +
      t(x, 168, b, 18, grey, 470, "middle");
  });
  return frame(title, source, 185, s, steps.flat().join("，"));
}
export async function pngForGraphic(g: Graphic) {
  const uri = URL.createObjectURL(new Blob([g.svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const img = new Image();
    img.src = uri;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = 1800;
    c.height = 2 * g.height;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const png = await new Promise<Blob>((resolve, reject) =>
      c.toBlob((b) => (b ? resolve(b) : reject(new Error("无法绘图"))), "image/png"),
    );
    return new Uint8Array(await png.arrayBuffer());
  } finally {
    URL.revokeObjectURL(uri);
  }
}

import type { Count, Day, Measure } from "./analysis";

export function cover(survey: boolean, title: string, english: boolean): Graphic {
  const citrus = hasCitrusCover(title);
  return {
    kind: "graphic",
    height: 235,
    svg: coverArt(survey, citrus),
    title: "",
    source: "",
    alt: english ? "Illustrated landscape" : citrus ? "果园与销售场景插画" : "山野与城市插画",
  };
}

function clipped(label: string, limit = 17) {
  let width = 0,
    text = "";
  for (const c of label) {
    width += c.charCodeAt(0) > 255 ? 2 : 1;
    if (width > limit) return text + "…";
    text += c;
  }
  return text;
}

export function bars(title: string, source: string, rows: Count[], base: number) {
  const s = rows
    .map(({ label, num }, i) => {
      const y = 29 + i * 46;
      return (
        t(6, y + 6, clipped(label, 22), 19) +
        box(253, y - 11, 404, 21, "#f0f0ed", 3) +
        box(253, y - 11, base ? (404 * num) / base : 0, 21, i === 0 ? rust : sea, 3) +
        t(770, y + 7, pc(num, base), 20, ink, 600, "end") +
        t(890, y + 7, f(num), 19, grey, 480, "end")
      );
    })
    .join("");
  return frame(
    title,
    source,
    rows.length * 46 + 12,
    s,
    rows.map((r) => r.label + " " + r.num + " / " + base + " (" + pc(r.num, base) + ")").join(" · "),
  );
}

export function trend(days: Day[], validOnly: boolean, english: boolean, from = "", until = "") {
  const series = periods(days, from, until);
  const grouped = series.some((d) => d.date !== d.end);
  const crossYear = series[0]?.date.slice(0, 4) !== series.at(-1)?.end.slice(0, 4);
  const labels = series.map((d) => d.date + (d.date !== d.end ? " – " + d.end : ""));
  const short = (v: string) => (crossYear ? v : v.slice(5));
  const values = series.map((d) => (validOnly ? d.valid : d.total));
  const high = Math.max(1, Math.ceil(Math.max(...values) / 4)) * 4;
  let s = "";
  for (let i = 0; i <= 4; i++) {
    const y = 269 - i * 55;
    s += rule(80, y, 854, y, line, 1, "6 4") + t(65, y + 5, (i * high) / 4, 17, grey, 440, "end");
  }
  const x = (i: number) => (series.length === 1 ? 460 : 88 + (750 * i) / (series.length - 1));
  const coords = values.map((v, i) => x(i) + "," + (269 - (220 * v) / high)).join(" ");
  if (series.length === 1) {
    const height = (220 * values[0]!) / high;
    s += box(413, 269 - height, 94, height, "#f0dce3", 4);
  }
  if (series.length > 1)
    s +=
      '<polygon fill="#faf0f3" opacity=".72" points="88,269 ' +
      coords +
      ' 838,269"/><polyline points="' +
      coords +
      '" stroke="' +
      rust +
      '" stroke-width="4" fill="none"/>';
  values.forEach((n, i) => {
    const y = 269 - (220 * n) / high;
    s +=
      dot(x(i), y, 7, rust) +
      dot(x(i), y, 3.5, "white") +
      t(x(i), y - 17, n, 19, rust, 600, "middle") +
      t(x(i), 302, short(series[i]!.date), crossYear ? 16 : 18, grey, 450, "middle") +
      (grouped && series[i]!.date !== series[i]!.end
        ? t(x(i), 325, "– " + short(series[i]!.end), crossYear ? 16 : 18, grey, 450, "middle")
        : "");
  });
  return frame(
    english ? "Response trend" : "回收趋势",
    (english ? "Local dates · " : "本地日期 · ") +
      (grouped
        ? english
          ? "Totals per interval, endpoints included"
          : "分段合计，含首尾两日"
        : english
          ? "Daily totals"
          : "按日合计"),
    grouped ? 344 : 315,
    s,
    labels.map((label, i) => label + " · " + values[i]).join(", "),
  );
}

export function matrix(item: Measure, english: boolean) {
  const data = item.matrix!;
  const max = Math.max(1, ...data.flatMap((r, i) => r.map((n, j) => (i === j ? 0 : n))));
  const labels = item.options.slice(0, data.length).map((o) => o.label);
  let s = "";
  const w = 678 / data.length;
  labels.forEach((a, i) => {
    const y = 45 + i * 52;
    s +=
      t(6, y + 30, clipped(a, 20), 18) + t(210 + (i + 0.5) * w, 28, clipped(a, 10), 17, ink, 570, "middle");
    data[i]!.forEach((n, j) => {
      const ratio = n / max;
      s +=
        box(
          210 + j * w,
          y,
          w - 4,
          48,
          i === j ? "#f6e5d7" : "rgba(20,105,95," + (0.06 + 0.94 * ratio) + ")",
          4,
        ) +
        t(
          210 + (j + 0.5) * w,
          y + 31,
          f(n),
          20,
          i === j ? "#8b4729" : ratio > 0.61 ? "white" : ink,
          600,
          "middle",
        );
    });
  });
  return frame(
    item.name,
    english
      ? "Top choices, up to six. Diagonal counts each option. Other cells count joint selections."
      : "按选择人数取前六项。对角线为每项总人数，绿色格为同时选择行、列两项的人数。",
    50 + 52 * data.length,
    s,
    data.map((row, i) => labels[i] + " × " + labels.map((b, j) => b + " " + row[j]).join(", ")).join(" / "),
  );
}

export function curve(cost: number, margin: number, english: boolean) {
  const need = Math.ceil(cost / margin),
    max = Math.ceil((need * 1.6) / 4) * 4;
  const x = (n: number) => 120 + (n / max) * 730;
  const zero = 258 - (cost / (margin * max)) * 198,
    xx = x(cost / margin);
  let s =
    t(8, 25, english ? "Net contribution (CNY)" : "净贡献变化（元）", 18, grey) +
    t(889, 25, english ? "Scenario only" : "情景测算", 18, rust, 600, "end");
  s +=
    '<path d="M120 258V' +
    zero +
    "H" +
    xx +
    'Z" fill="#f8e7de"/><path d="M' +
    xx +
    " " +
    zero +
    'H850V60Z" fill="#d7eee7"/>';
  for (let j = 0; j <= 4; j++) {
    const v = (max * j) / 4;
    s += rule(x(v), 60, x(v), 258, line, 1, "4 4") + t(x(v), 288, f(v), 17, grey, 450, "middle");
  }
  s +=
    rule(120, 60, 120, 258) +
    rule(120, 258, 850, 258) +
    rule(120, zero, 850, zero, grey, 1.7) +
    (258 - zero < 20 ? "" : t(106, 264, "−" + f(cost), 16, grey, 500, "end")) +
    t(106, zero + 6, "0", 16, grey, 500, "end") +
    t(106, 66, "+" + f(max * margin - cost), 16, grey, 500, "end");
  s +=
    rule(120, 258, 850, 60, green, 4) +
    rule(xx, zero, xx, 258, green, 2, "5 4") +
    dot(xx, zero, 8, green) +
    t(
      Math.max(370, xx - 9),
      zero - 22,
      (english ? "Break-even ≥ " : "盈亏平衡 ≥ ") + f(need),
      20,
      green,
      630,
      "end",
    ) +
    t(892, 326, english ? "Additional conversions" : "新增转化数", 17, grey, 480, "end");
  return frame(
    english ? "Break-even sensitivity" : "新增转化与净贡献",
    english
      ? "Fixed unit contribution. No change to existing revenue."
      : "假设单次净贡献不变，存量业务不受影响。",
    340,
    s,
    (english ? "Conversions required " : "至少需要新增转化 ") + need,
  );
}
