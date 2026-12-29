import { getDomain } from "tldts";
import { research as C } from "@repo/contracts";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";
import { researchReferenceUrl, type ReportReference } from "@/lib/research-report-document";
import { extractHostname } from "@/lib/research-source-insights";

type Source = GuidedResearchRuntime["sources"][number];

export function sourceIndex(state: GuidedResearchRuntime, sources: Source[], references?: ReportReference[]) {
  const byUrl = new Map(references?.map(ref => [researchReferenceUrl(ref.url), ref]));
  const questions = new Map(C.guidedResearchReportQuestions((state.outline ?? []).filter(s => s.enabled))
    .map(q => [q.id, q.question]));
  const passages = new Map<string, NonNullable<GuidedResearchRuntime["questionEvidence"]>>();
  for (const item of state.questionEvidence ?? []) {
    const group = passages.get(item.sourceId) ?? [];
    group.push(item);
    passages.set(item.sourceId, group);
  }
  const years = state.brief ? C.researchYearWindow(state.brief) : null;
  const platforms = new Map<string, number>();
  const rows = sources.map((source, index) => {
    const url = researchReferenceUrl(source.url);
    const host = url ? extractHostname(url) : "";
    const platform = getDomain(host, { allowPrivateDomains: true }) || host;
    if (platform) platforms.set(platform, (platforms.get(platform) ?? 0) + 1);
    const ref = url && source.decision === "accepted" ? byUrl.get(url) : undefined;
    const evidence = passages.get(source.id) ?? [];
    const direct = evidence.some(p => p.relevance === "direct");
    const title = source.presentation?.title || source.title;
    const summary = source.document?.summary || source.presentation?.summary || source.content;
    const searchText = [title, source.title, source.url, summary, source.presentation?.summary, source.content,
      source.verifiedExcerpt, ...evidence.flatMap(p => [questions.get(p.questionId), p.quote])]
      .join(" ").normalize("NFKC").toLowerCase();
    return {
      source, index, ref, title, summary, host, platform, url, searchText, evidence, direct,
      checkYear: C.researchYearSignal(source.title, years) === "checkDate",
      indexPage: Boolean(url && C.researchReferenceIsIndex(url)),
    };
  });
  return { rows, platforms, questions };
}
