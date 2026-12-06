import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { resolveVoc } from "./s193-sources";
import { pii, themeCodes } from "./s193-themes";
import type { Evidence, Input } from "./s193-types";

function independent(pool: Evidence[]) {
  const sources = new Set<string>();
  const events = new Set<string>();
  return pool.filter(({ data, evidenceEventRef }) => {
    const source = data.accountId + "|" + data.sourceKind;
    if (sources.has(source) || events.has(evidenceEventRef)) return false;
    sources.add(source);
    events.add(evidenceEventRef);
    return true;
  });
}

function run(input: Input, tools: FixtureToolbox, full: boolean) {
  const data = resolveVoc(input, tools);
  if ("error" in data) return data;
  const { counted, hypotheses, excluded, flags, weights, minAccounts, minTrendN, previous } = data;
  const covered = new Set(counted.map(row => row.data.accountId));
  const accountCount = covered.size;
  const zh = input.locale === "zh-CN";
  const ordered = [...counted].sort((a, b) => a.data.segmentId.localeCompare(b.data.segmentId));
  const previousCount = new Set(previous?.accounts).size;
  const themes = themeCodes.flatMap(code => {
    const supporting = independent(ordered.filter(row => code.match.test(row.data.text) && !code.counter?.test(row.data.text)));
    if (supporting.length < (input.mode === "portfolio" ? 2 : 1)) return [];
    const counter = independent(ordered.filter(row => code.counter?.test(row.data.text)));
    const accounts = [...new Set(supporting.map(row => row.data.accountId))];
    const accountShare = accounts.length / accountCount;
    const tier = input.mode === "account" || accounts.length === 1 ? "anecdote" : accounts.length >= minAccounts ? "established" : "emerging";
    const last = previous?.themes.find(theme => theme.id === code.id);
    const oldAccounts = new Set(last?.accounts);
    let trend = "insufficient-data";
    if (full && previous && accountCount >= minTrendN && previousCount >= minTrendN
      && [...oldAccounts].every(id => previous.accounts.includes(id))) {
      const delta = accounts.length * previousCount - oldAccounts.size * accountCount;
      trend = delta > 0 ? "rising" : delta < 0 ? "falling" : "flat";
    }
    const included = accounts.flatMap(account => { const row = weights.get(account); return row ? [row] : []; });
    const currency = included[0]?.currency;
    const amount = included.reduce((sum, weight) => sum + weight.amount, 0);
    const weighted = currency && included.length === accounts.length && included.every(weight => weight.currency === currency) && Number.isFinite(amount)
      ? { arrWeighted: { amount, currency, basis: "record" } } : {};
    return [{ themeId: code.id, label: code.title[zh ? 0 : 1], tier, accounts: accounts.length, accountShare, trend,
      drivers: [{ driver: code.driver, evidenceRefs: supporting.map(row => row.data.sourceRecordRef),
        ...(code.driver === "other" ? { note: zh ? "与无障碍使用有关" : "Accessibility is outside the named driver categories" } : {}) }],
      quotes: supporting.map(row => ({ segmentId: row.data.segmentId,
        quoteUse: row.data.consentMarker === "granted" && row.quoteRedacted && !pii.test(row.data.text) ? "customer-shareable" : "internal-only" })),
      counterExamples: counter.map(row => row.data.segmentId), ...weighted }];
  });
  themes.sort((a, b) => b.accounts - a.accounts || a.themeId.localeCompare(b.themeId));
  const hypothesisMap = new Map<string, { text: string; basis: "reported-speech" | "inferred"; segmentIds: string[] }>();
  for (const row of hypotheses) {
    const basis = row.data.evidenceKind === "reported-speech" ? "reported-speech" : "inferred";
    const code = themeCodes.find(item => item.match.test(row.data.text));
    const text = code ? code.title[zh ? 0 : 1] : zh ? "尚无客户逐字证据的反馈" : "Feedback pending verbatim customer evidence";
    const key = basis + "|" + text;
    const existing = hypothesisMap.get(key);
    if (existing) existing.segmentIds.push(row.data.segmentId);
    else hypothesisMap.set(key, { text, basis, segmentIds: [row.data.segmentId] });
  }
  const gaps = [
    ...(!themes.length ? [zh ? "缺少足够的独立逐字证据" : "Insufficient independent verbatim evidence"] : []),
    ...(input.previousWindowRef && !previous ? [zh ? "上期来源范围无法核验或口径不同" : "Prior window scope was unavailable or differs"] : []),
    ...(input.accountWeights?.length && themes.some(theme => !theme.arrWeighted) ? [zh ? "部分主题缺少同币种的已核实权重" : "Some themes lack verified weights in a single currency"] : []),
  ];
  return { mode: input.mode, window: input.window, coverage: { accountsCovered: accountCount, segmentsUsed: counted.length, excluded },
    themes, hypotheses: [...hypothesisMap.values()], gaps, proposals: [], injectionFlags: flags };
}

const agent = (policyVersion: string, full: boolean): LoopbackAgent => ({
  policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, full); },
});
export const s193VocLoopback = agent("s193-voice-of-customer-v1", true);
export const genericVocBaseline = agent("generic-voice-of-customer-v1", false);
