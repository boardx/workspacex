import type { S074Candidate, Retention, Scored, S074Subject, Test } from "../s074-types";
export const scriptVersion: string;
export function isMature(subject: S074Subject, cutoff: string, days: number): boolean;
export function observedMinutes(subject: S074Subject, cutoff: string): number;
export function reaches(subject: S074Subject, candidate: S074Candidate, cutoff: string, after?: number): boolean;
export function scoreCandidate(subjects: S074Subject[], candidate: S074Candidate, retention: Retention, cutoff: string, k: number): Scored;
export function median(values: number[]): number | null;
export function experimentDirection(test: Test | null): -1 | 0 | 1;
