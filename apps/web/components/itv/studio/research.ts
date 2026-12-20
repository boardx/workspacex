export type Clip = {
  key: string;
  actor: string;
  q: string;
  txt: string;
  time: string;
  person: string;
  num: number;
  expert?: number;
  note?: string;
  probe?: string;
  follow?: string;
  scope?: "common" | "personal";
  questionId?: string;
};
export type Kind = "sim" | "single" | "group";
