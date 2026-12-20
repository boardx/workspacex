export type Item = { id: string; owner: number | null; label: string; text: string; slot?: number };
export type Entry = { a: string; question: string; probe?: string; follow?: string };
export type Snapshot = { ver: number; items: Item[]; members: number[]; answers: Record<string, Entry> };
export const keyOf = (member: number, item: Item) => member + "|" + item.id;
export const owned = (items: Item[], owner: number | null) => items.filter((v) => v.owner === owner);
export const forMember = (items: Item[], e: number) => [...owned(items, null), ...owned(items, e)];
export const readAnswer = (answers: Record<string, Entry>, e: number, item: Item) => {
  const t = answers[keyOf(e, item)];
  return t?.question === item.text ? t : undefined;
};
export const validPlan = (items: Item[], members: number[]) =>
  members.length > 0 &&
  members.every((e) => {
    const qs = forMember(items, e).map((v) => normalized(v.text));
    return qs.length > 0 && qs.every(Boolean) && new Set(qs).size === qs.length;
  });
export const normalized = (s: string) => s.replace(/[\s?？。！!]/g, "").toLowerCase();
