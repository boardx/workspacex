import { useEffect, useState } from "react";
import {
  applyLayout,
  defaults,
  emptyMission,
  initialBudget,
  prepareReview,
  recordContribution,
  handOver,
  type Mode,
  type Tool,
  type Layout,
  type Mission,
} from "./mission";
import { rooms } from "./home-model";
export function useCollaboration(
  zone: number,
  scope: number,
  select: (index: number) => void,
  onReady: (i: number, message: string | null) => void,
) {
  const [mode, switchMode] = useState<Mode>("team"),
    [layouts, configure] = useState(defaults);
  const [missions, update] = useState(() => rooms.map(() => emptyMission()));
  const [read, mark] = useState<number[]>([]);
  const [panel, open] = useState<Tool | null>(null);
  const [budget, spend] = useState(initialBudget);
  const [bell, add] = useState<string[]>([]);
  const [latest, setLatest] = useState(0);
  const index = zone < 0 ? latest : zone;
  const mission = missions[index]!;
  const config = layouts[mode];
  function visit(next: Tool | null, i?: number) {
    if (i !== undefined) {
      select(i);
      setLatest(i);
    }
    if (next && ["chat", "meet", "ai", "quest", "assign", "complete"].includes(next)) {
      mark((old) => Array.from(new Set([...old, i ?? index])));
    }
    open(next);
  }
  function amend(fn: (m: Mission) => Mission) {
    update((old) => old.map((entry, i) => (i === index ? fn(entry) : entry)));
    setLatest(index);
  }
  function contribute(field: "evidence" | "decision", value: string) {
    const next = recordContribution(mission, field, value);
    if (mission.assignee && !next.assignee) {
      onReady(index, null);
      add((old) => [rooms[index]!.name + " · 材料变更，请重新核对并交接", ...old].slice(0, 6));
    }
    amend(() => next);
    open("quest");
  }
  function review(kind: "single" | "pair" | "human") {
    const result = prepareReview(mission, kind, budget);
    if (!result) return;
    spend(result.left);
    amend(() => result.mission);
  }
  function assign(name: string) {
    const done = handOver(mission, name);
    if (!done.assignee) return;
    amend(() => done);
    const message = "已交给" + name + " · " + done.decision;
    onReady(index, message);
    add((old) => [rooms[index]!.name + " · " + message, ...old].slice(0, 6));
    open("complete");
  }
  function apply(to: Mode, settings: Layout) {
    configure((prev) => applyLayout(prev, to, settings));
    switchMode(to);
    open(null);
  }
  const [drafts, save] = useState<Record<string, string>>({});
  const draftKey = mode + "/" + scope;
  useEffect(() => {
    if (!panel) return;
    const handle = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") open(null);
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [panel]);
  return {
    mode,
    layouts,
    config,
    missions,
    mission,
    index,
    panel,
    visit,
    read,
    remaining: rooms.length - read.length,
    mark,
    budget,
    bell,
    apply,
    switchMode,
    review,
    contribute,
    assign,
    write: (text: string) => amend((m) => ({ ...m, messages: [...m.messages, text] })),
    note: drafts[draftKey] ?? "",
    remember: (text: string, i = scope) => save((old) => ({ ...old, [mode + "/" + i]: text })),
  };
}
export type TeamSession = ReturnType<typeof useCollaboration>;
