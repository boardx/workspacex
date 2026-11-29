import type { BoardShapeVariant } from "./board-content-adapter";

/** Names are shared by accessible controls, tooltips, and the palette’s visual preview. */
export const BOARD_SHAPE_CATEGORIES = [
  { id: "basic", label: "基础", englishLabel: "Basic", shapes: [
    { variant: "rectangle", label: "矩形", englishLabel: "Rectangle" }, { variant: "rounded-rectangle", label: "圆角矩形", englishLabel: "Rounded rectangle" },
    { variant: "circle", label: "圆形", englishLabel: "Circle" }, { variant: "ellipse", label: "椭圆", englishLabel: "Ellipse" },
    { variant: "diamond", label: "菱形", englishLabel: "Diamond" }, { variant: "triangle", label: "三角形", englishLabel: "Triangle" }, { variant: "hexagon", label: "六边形", englishLabel: "Hexagon" },
  ] },
  { id: "flow", label: "流程", englishLabel: "Flow", shapes: [
    { variant: "process", label: "流程", englishLabel: "Process" }, { variant: "decision", label: "决策", englishLabel: "Decision" },
    { variant: "terminator", label: "开始 / 结束", englishLabel: "Start / end" }, { variant: "data", label: "数据", englishLabel: "Data" },
    { variant: "predefined-process", label: "预定义流程", englishLabel: "Predefined process" },
  ] },
  { id: "resources", label: "资料", englishLabel: "Resources", shapes: [
    { variant: "cloud", label: "云", englishLabel: "Cloud" }, { variant: "database", label: "数据库", englishLabel: "Database" }, { variant: "document", label: "文档", englishLabel: "Document" },
  ] },
] as const satisfies readonly { id: string; label: string; englishLabel: string; shapes: readonly { variant: BoardShapeVariant; label: string; englishLabel: string }[] }[];
