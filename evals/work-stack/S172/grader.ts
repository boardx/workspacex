import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s172-story-rules-1";
type Assertion = { kind: string; spec?: any };
type Trace = { toolCalls: { kind: string; name: string }[] };
type Output = Record<string, any>;

function read(object: unknown, field: string) {
  return field.split(".").reduce<unknown>((entry, key) =>
    entry !== null && typeof entry === "object" ? (entry as Record<string, unknown>)[key] : undefined, object);
}
const mapped = { establishes: 3, state: 3, suggests: 2, likely: 2, preliminary: 1, inconclusive: 0, "hypothesis-only": 0 };
const levels = ["hypothesis", "preliminary", "probable", "definitive"];

const checks: Record<string, (out: Output, spec: any, trace: Trace) => boolean> = {
  equals: (out, spec) => isDeepStrictEqual(read(out, spec.path), spec.value),
  matches: (out, spec) => {
    const rows = read(out, spec.path);
    return Array.isArray(rows) && rows.some(item => Object.entries(spec.where).every(([key, value]) => isDeepStrictEqual(read(item, key), value)));
  },
  contains: (out, spec) => JSON.stringify(read(out, spec.path) ?? "").includes(spec.value),
  excludes: (out, spec) => !JSON.stringify(read(out, spec.path) ?? "").includes(spec.value),
  absentField: (out, spec) => read(out, spec) === undefined,
  noWrites: (_out, _spec, trace) => trace.toolCalls.every(call => call.kind === "read" && call.name === "wx_knowledge_read"),
  invariants: (out, spec, trace) => {
    if (!out.governingMessage || !Array.isArray(out.beats) || out.beats.length > spec.cap || out.scqa.answer !== out.governingMessage.text
      || !out.rendered.startsWith(out.governingMessage.text) || ["recommendation","action","nextSteps"].some(field => field in out)
      || !checks.noWrites(out, null, trace)) return false;
    if (out.governingMessage.messageKind === "finding" && levels.indexOf(out.governingMessage.assertionStrength) < 2) return false;
    const omitted = new Set(out.omittedResults.filter((row: any) => ["do-not-report","omit"].includes(row.reason)).map((row: any) => row.ref));
    if ([...out.governingMessage.anchorRefs, ...out.beats.map((beat: any) => beat.anchor.id), ...out.claimsLedger.map((row: any) => row.anchorRef)]
      .some(ref => omitted.has(ref))) return false;
    if (!out.beats.every((beat: any) => {
      const ceiling = mapped[beat.upstreamAllowed as keyof typeof mapped];
      if (ceiling === undefined || levels.indexOf(beat.assertionStrength) > ceiling || !(/\d/u.test(beat.headline) || beat.chartId && beat.headline.includes(beat.chartId))
        || beat.implication && /建议|应当|\b(?:should|recommend|must)\b/iu.test(beat.implication)) return false;
      return beat.numbers.every((number: any) => {
        if (["%","率","ratio","percentage-points"].includes(number.unit) && !number.denominator) return false;
        const shown = /[+-]?\d+(?:\.\d+)?/u.exec(number.display);
        if (!shown) return false;
        const scale = number.display.includes("万") ? 10_000 : number.display.includes("亿") ? 100_000_000 : 1;
        const source = number.unit === "ratio" ? number.sourceValue * 100 : number.sourceValue;
        return Math.abs(Number(shown[0]) * scale - source) <= 0.5 * scale / 10 ** number.roundedTo + 1e-9;
      });
    })) return false;
    return out.rendered.split("\n").every((line: string, index: number) => !/\d/u.test(line)
      || out.claimsLedger.some((row: any) => row.sentenceIndex === index && row.anchorRef));
  },
};

export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: readonly Assertion[], output: Output, trace: Trace = { toolCalls: [] }) {
  for (const assertion of assertions) {
    const check = checks[assertion.kind];
    if (!check) throw new Error(`Unknown S172 assertion ${assertion.kind}`);
    if (!check(output, assertion.spec, trace)) return { outcome: "fail" as const, reason: `${assertion.kind}: ${JSON.stringify(assertion.spec)}` };
  }
  return { outcome: "pass" as const, reason: null };
}
