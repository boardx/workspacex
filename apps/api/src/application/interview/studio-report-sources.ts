import { interview } from "@repo/contracts";
import { z } from "zod";
import { DigitalInterviewWorkflowError } from "./workflow/digital-interview-runtime.port";

// Never serialize a studio document for the provider. Only the person's role,
// applicable question, and accepted answer can cross the source boundary.
const id = z.number().int().min(0).max(8191);
const role = z.string().trim().min(1).max(4000);
const question = z.object({ id: z.string().min(1).max(512), owner: id.nullable(), text: z.string() });
const outline = z.object({ locked: z.literal(true), items: z.array(question).min(1) });
const simulation = outline.extend({
  selected: z.array(id).min(1),
  profiles: z.array(z.unknown()),
  entries: z.record(z.unknown()),
});
const expert = z.object({ role });
const answer = z.object({
  question: z.string(),
  a: z.string(),
  probe: z.string().optional(),
  follow: z.string().optional(),
});
const study = outline.extend({
  members: z.array(z.object({
    id, role: role.max(24), code: z.string().trim().min(1).max(12), consent: z.boolean(),
    rows: z.record(z.object({ text: z.string(), confirmed: z.boolean() })),
  })).min(1),
});
type Question = z.infer<typeof question>;
type Source = {
  n: number;
  person: number;
  role: string;
  scope: "common" | "personal";
  q: string;
  txt: string;
  probe?: string;
  follow?: string;
};

const invalid = (): never => {
  throw new DigitalInterviewWorkflowError("DIGITAL_INTERVIEW_INPUT_INVALID");
};

// Ordinals must match the evidence drawer: roster order, then common before
// personal questions. Gaps and stale answers never occupy an ordinal.
function project(
  ids: number[],
  items: Question[],
  read: (id: number, question: Question) => Pick<Source, "role" | "txt" | "probe" | "follow"> | undefined,
) {
  const members = new Set(ids);
  if (members.size !== ids.length || new Set(items.map(q => q.id)).size !== items.length ||
      items.some(q => q.owner !== null && !members.has(q.owner))) return invalid();
  const clips: Source[] = [];
  const common = items.filter(q => q.owner === null);
  const personal = new Map<number, Question[]>();
  const normalized = new Map<string, string>();
  for (const q of items) {
    normalized.set(q.id, q.text.replace(/[\s?？。！!]/g, "").toLowerCase());
    if (q.owner === null) continue;
    if (!personal.has(q.owner)) personal.set(q.owner, []);
    personal.get(q.owner)!.push(q);
  }
  // Bound expansion of a common question repeated for every person, even in a sparse study.
  if (common.length * ids.length + items.length - common.length > 20_000) return invalid();
  let questionChars = 0;
  ids.forEach((member, index) => {
    const questions = [...common, ...(personal.get(member) ?? [])];
    const texts = questions.map(q => normalized.get(q.id));
    if (!texts.length || !texts.every(Boolean) || new Set(texts).size !== texts.length) return invalid();
    for (const q of questions) {
      const content = read(member, q);
      if (!content) continue;
      questionChars += q.text.length;
      if (!content.txt.trim()) return invalid();
      if (clips.length >= interview.STUDIO_REPORT_MAX_CLIPS || questionChars > interview.STUDIO_REPORT_MAX_INPUT_CHARS)
        throw new DigitalInterviewWorkflowError("DIGITAL_INTERVIEW_REPORT_TOO_LARGE");
      clips.push({
        n: clips.length + 1, person: index + 1, scope: q.owner === null ? "common" : "personal",
        q: q.text, ...content,
      });
    }
  });
  if (!clips.length) return invalid();
  return clips;
}

export function studioReportSources(data: interview.DigitalInterviewStudioData): Source[] {
  if (data.mode === "sim") {
    const parsed = simulation.safeParse(data.payload);
    if (!parsed.success) return invalid();
    const { selected, profiles, items, entries } = parsed.data;
    const roles = new Map<number, string>();
    for (const member of selected) {
      const profile = expert.safeParse(profiles[member]);
      if (!profile.success) return invalid();
      roles.set(member, profile.data.role);
    }
    return project(selected, items, (member, q) => {
      const entry = entries[member + "|" + q.id];
      if (entry === undefined) return;
      const result = answer.safeParse(entry);
      if (!result.success) return invalid();
      if (result.data.question !== q.text) return;
      const { a, probe, follow } = result.data;
      return { role: roles.get(member)!, txt: a, ...(probe && follow ? { probe, follow } : {}) };
    });
  }

  const parsed = study.safeParse(data.payload);
  if (!parsed.success) return invalid();
  const { members, items } = parsed.data;
  if (new Set(members.map(m => m.code.toLowerCase())).size !== members.length) return invalid();
  const people = new Map(members.map(m => [m.id, m]));
  const clips = project(members.map(m => m.id), items, (member, q) => {
    const person = people.get(member)!;
    const row = person.rows[q.id];
    if (person.consent && row?.confirmed && row.text.trim()) return { role: person.role, txt: row.text };
    return;
  });
  if (members.length > 1 && new Set(clips.map(c => c.person)).size < 2) return invalid();
  return clips;
}
