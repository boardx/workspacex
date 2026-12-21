import {
  AudioLines,
  Bot,
  FileChartColumn,
  FileCheck2,
  Grid2x2Check,
  ListChecks,
  MessagesSquare,
  Sparkles,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import type { StudioData } from "./studio-types";

export type JourneyStep = readonly [id: string, label: string, icon: LucideIcon];
export const journeySteps = {
  sim: [
    ["sim-people", "选择数字专家", Bot],
    ["sim-guide", "生成访谈提纲", ListChecks],
    ["sim-run", "生成模拟回答", Sparkles],
    ["sim-review", "追问与核对", MessagesSquare],
    ["sim-report", "模拟访谈报告", FileChartColumn],
  ],
  real: [
    ["real-people", "添加受访者", UsersRound],
    ["real-guide", "生成访谈提纲", ListChecks],
    ["real-run", "逐人录音", AudioLines],
    ["real-review", "逐人校对", FileCheck2],
    ["real-report", "项目综合报告", FileChartColumn],
  ],
} as const satisfies Record<StudioData["mode"], readonly JourneyStep[]>;
export const matrixStep = ["real-matrix", "项目证据矩阵", Grid2x2Check] as const;

export function canVisit(id: string, { mode, payload, summary }: StudioData) {
  if (id === mode + "-people") return true;
  if (id === mode + "-guide")
    return mode === "sim"
      ? payload.planned === true
      : Array.isArray(payload.members) && payload.members.length > 0;
  if (!payload.locked) return false;
  if (id === matrixStep[0]) return mode === "real";
  if (id === "sim-review" && !summary.done) return false;
  return journeySteps[mode].some(([step]) => step === id);
}
