export type ReportKind = "survey" | "consulting";
export type Graphic = {
  kind: "graphic";
  svg: string;
  height: number;
  values?: [string, string, string][];
  title: string;
  source: string;
  alt: string;
};
export type Block =
  | Graphic
  | { kind: "p" | "h" | "note" | "callout"; text: string; purpose?: "objective" }
  | { kind: "table"; title: string; headers: string[]; rows: string[][]; widths: number[]; source: string };
export type Chapter = { title: string; label: string; blocks: Block[] };
export type Paper = {
  english: boolean;
  cover: Graphic;
  kind: ReportKind;
  title: string;
  subtitle: string;
  scope: string;
  date: string;
  audience: string;
  summary: string;
  chapters: Chapter[];
};
