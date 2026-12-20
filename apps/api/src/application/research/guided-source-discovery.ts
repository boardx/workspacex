import type { ResearchRuntime } from "./guided-runtime-ports";
import { sourcePolicyDomains } from "./guided-source-policy";

export function researchSite(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "").replace(/\.$/, "");
}

/** Order the provider's candidates, never widen the query or grant relevance.
 * Give different sites a first look before asking the same host for more pages.
 * Within each tier keep provider order, including the user's priority domains. */
export function diversifyResearchHits<T extends { url: string }>(
  hits: readonly T[], covered: Iterable<string>, policy: ResearchRuntime["sourcePolicy"],
): T[] {
  const preferred = policy?.mode === "prioritize" ? sourcePolicyDomains(policy) : [];
  const counts = new Map<string, number>();
  const count = (site: string) => {
    const previous = counts.get(site) ?? 0;
    counts.set(site, previous + 1);
    return previous;
  };
  for (const url of covered) count(researchSite(url));
  return hits.map(hit => {
    const site = researchSite(hit.url);
    return { hit, rank: count(site), preferred: preferred.some(domain => site === domain || site.endsWith(`.${domain}`)) };
  }).sort((a, b) => Number(b.preferred) - Number(a.preferred) || a.rank - b.rank).map(item => item.hit);
}
