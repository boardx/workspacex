import type { Components } from "react-markdown";

// Require an explicit common unit. Never infer values from prose or strip citations.
export const ResearchComparison: Components["table"] = ({ node, children }) => {
  const cells = node?.children.flatMap(group =>
    group.type === "element" ? group.children.flatMap(row =>
      row.type === "element" && row.tagName === "tr" ? [row.children.flatMap(cell => {
        if (cell.type !== "element") return [];
        const first = cell.children[0];
        return [cell.children.length === 1 && first?.type === "text" ? first.value.trim() : ""];
      })] : []) : []) ?? [];
  const [header, ...rows] = cells;
  const metric = header?.[1] ?? "";
  const values = rows.map(row => Number(row[1]));
  const comparable = header?.length === 2 && /[(（](%|％|人|件|单|家|次|小时|分钟|秒|元|万元|亿元|kg|ms|hours|minutes|USD|CNY)[)）]$/.test(metric)
    && rows.length >= 2 && rows.length <= 12 && new Set(rows.map(row => row[0])).size === rows.length
    && rows.every(([label, amount], i) => rows[i]?.length === 2 && label && amount && /^(0|[1-9]\d{0,11})(\.\d{1,6})?$/.test(amount))
    && values.some(v => v > 0);
  return <div className="my-5 max-w-full overflow-x-auto rounded-lg border border-border">
    {comparable && <figure aria-hidden="true" className="space-y-2 border-b bg-muted/30 p-4 text-sm">
      <figcaption className="font-medium">{metric}</figcaption>
      {rows.map(([label, amount]) => <div key={label} className="grid grid-cols-[30%_1fr_auto] items-center gap-3">
        <span className="break-all">{label}</span>
        <span className="rounded bg-muted"><span className="block h-2 rounded bg-primary" style={{width: Number(amount) / Math.max(...values) * 100 + "%"}} /></span>
        <span className="tabular-nums">{amount}</span>
      </div>)}
    </figure>}
    <table>{children}</table>
  </div>;
};
