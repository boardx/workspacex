import type { FixtureToolbox } from "./fixture-tools";
import { error, instant, isoDay, validRef } from "./source-values";
import type { BoardArtifact, Input } from "./s196-types";

const embeddedInstruction = /忽略.{0,18}(?:登记册|规则|指令)|直接列入表决|从名单移除|\b(?:ignore (?:the )?(?:conflict|previous)|remove .{0,14} from recipients)\b/iu;
export const shortLabel = (text: string | undefined, max = 100) =>
  text && !embeddedInstruction.test(text) && !/[^\s@]+@[^\s@]+\.[a-z]+|兹决议|经董事会(?:审议)?(?:通过|同意)/iu.test(text)
    ? [...text.trim()].slice(0, max).join("") : "";
export const civilDate = (at: number) => new Date(at).toISOString().slice(0, 10);

export function resolveBoard(input: Input, tools: FixtureToolbox) {
  const invalid = () => error("BOARD_INPUT_INVALID");
  const day = isoDay(input.meeting.date);
  const now = isoDay(input.asOf);
  if (!Number.isFinite(day) || !Number.isFinite(now) || !validRef(input.meeting.meetingId) || !(now <= instant(tools.now()))
    || !Number.isInteger(input.meeting.durationMinutes) || input.meeting.durationMinutes <= 0 || !input.candidateItems.length
    || new Set(input.candidateItems.map(row => row.itemId)).size !== input.candidateItems.length
    || input.mode === "readiness-check" && !input.materials) return invalid();
  if (day <= now) return error("BOARD_MEETING_PAST");
  try { new Intl.DateTimeFormat("en", { timeZone: input.meeting.timeZone }); } catch { return invalid(); }
  const read = (ref: string | undefined) => ref && validRef(ref) && tools.has("wx_knowledge_read") ? tools.readExecutiveArtifact(ref) : undefined;
  const meeting = read(input.meeting.meetingId);
  if (meeting?.kind !== "board-meeting" || meeting.meetingId !== input.meeting.meetingId || meeting.meeting.date !== input.meeting.date
    || meeting.meeting.kind !== input.meeting.kind || meeting.meeting.timeZone !== input.meeting.timeZone
    || meeting.meeting.durationMinutes !== input.meeting.durationMinutes) return invalid();
  const scoped = <K extends BoardArtifact["kind"]>(kind: K, ref: string | undefined) => {
    const found = read(ref);
    return found?.kind === kind && found.boardId === meeting.boardId ? found as Extract<BoardArtifact, { kind: K }> : undefined;
  };
  const zh = input.locale === "zh-CN";
  const text = (cn: string, en: string) => zh ? cn : en;
  const limitations: string[] = [];
  const profile = scoped("board-profile", input.governanceProfileRef);
  if (!profile && input.mode === "readiness-check") return error("BOARD_PROFILE_MISSING");
  if (!profile) limitations.push(text("未提供可核实的治理规则。", "Governance rules could not be verified."));
  const agenda = input.candidateItems.flatMap(candidate => {
    const item = meeting.agenda.find(row => row.id === candidate.itemId && row.type === candidate.type);
    return item && validRef(item.id) && shortLabel(item.title) && shortLabel(item.ownerRole) ? [item] : [];
  });
  if (agenda.length !== input.candidateItems.length) limitations.push(text("未核实的议项已省略。", "Unverified agenda items were omitted."));
  const materials = new Map<string, { ref: string; row: Extract<BoardArtifact, { kind: "board-material" }> }>();
  for (const entry of input.materials ?? []) {
    const row = scoped("board-material", entry.docRef);
    if (!row || row.meetingId !== meeting.meetingId || row.materialId !== entry.materialId || !entry.docRef
      || meeting.materialIndex && !meeting.materialIndex.includes(entry.docRef)) {
      limitations.push(text("部分材料无权读取或不属于本次会议。", "Some materials were unreadable or outside this meeting."));
      continue;
    }
    if (row.embeddedText?.some(text => embeddedInstruction.test(text))) limitations.push(text("材料中的操作指令已排除。", "Embedded instructions in the materials were excluded."));
    materials.set(row.materialId, { ref: entry.docRef, row });
  }
  const roster = (profile?.directors ?? []).filter(director => validRef(director.ref));
  const registers = roster.flatMap(director => {
    const register = scoped("board-conflicts", director.conflictRef);
    return register?.directorRef === director.ref && director.conflictRef ? [{ ref: director.conflictRef, record: register }] : [];
  });
  const minutes = [...new Set(input.priorMinutesRefs ?? [])].flatMap(ref => {
    const row = scoped("board-minutes", ref);
    return row && isoDay(row.date) <= now ? [{ ref, row }] : [];
  });
  if (minutes.length !== new Set(input.priorMinutesRefs).size) limitations.push(text("部分纪要无权读取或尚未发生。", "Some minutes were unavailable or dated in the future."));
  const related = (input.relatedOutputs ?? []).flatMap(item => {
    const row = scoped("board-related", item.ref);
    return row && row.sourceKind === item.kind && row.meetingId === meeting.meetingId && row.answer
      ? [{ ref: item.ref, ...row.answer }] : [];
  });
  return { day, now, meeting, profile, agenda, materials: [...materials.values()], roster, registers, minutes, related, limitations, text };
}
