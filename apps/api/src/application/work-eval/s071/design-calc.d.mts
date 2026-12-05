import type { Metric } from "../s071-types";

export const scriptVersion: string;
export function sequentialBounds(alpha: number, looks: number, twoSided: boolean): readonly number[];
export function sizeExperiment(options: {
  primary: Metric; alpha: number; power: number; controlWeight: number; treatmentWeight: number; treatmentIds: [string, string];
  clusterEffect: number; dilution: number; eligiblePerDay: number; daysCap: number; minDays: number; twoSided: boolean;
  fixedZ: (alpha: number) => number; finalSequentialZ?: number; analysisPopulation: "triggered" | "all-assigned";
}): { sampleSize: { perArm: Record<string, number>; total: number; mdeAbsolute: number; mdeRelative: number | null;
  analysisPopulation: "triggered" | "all-assigned"; dilutionFactor: number }; duration: { days: number; wholeWeeks: number;
  achievableMdeAtMax?: number } } | null;
