import type { Candidate, Retention, Scored, Subject, Test } from "../s074-types";
export const scriptVersion: string;
export function isMature(subject: Subject, cutoff: string, days: number): boolean;
export function observedMinutes(subject: Subject, cutoff: string): number;
export function reaches(subject: Subject, candidate: Candidate, cutoff: string, after?: number): boolean;
export function scoreCandidate(subjects: Subject[], candidate: Candidate, retention: Retention, cutoff: string, k: number): Scored;
export function median(values: number[]): number | null;
export function experimentDirection(test: Test | null): -1 | 0 | 1;
