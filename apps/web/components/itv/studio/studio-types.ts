import type { interview } from "@repo/contracts";
export type StudioData = interview.DigitalInterviewStudioData;
export type Summary = StudioData["summary"];
export type StudioProps = {
  flush: () => Promise<number>;
  interviewId: string;
  scopeKey: string;
  data: StudioData;
  view: string;
  next: (step: string) => void;
  pop: (message: string) => void;
  busy: boolean;
  setBusy: (v: boolean) => void;
  save: (payload: Record<string, unknown>, summary: Summary) => void;
};
