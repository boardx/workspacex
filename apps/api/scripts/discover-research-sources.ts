/** Candidate-only export. Each line is an unverified URL, never a citation. */
import { research as C } from "@repo/contracts";
import { localDiscoveryQueries } from "../src/application/research/guided-supplement-task-scope";
import { tasksFromConfirmedQuestions } from "../src/application/research/guided-task-pipeline";
import { createGuidedResearchSearch } from "../src/infrastructure/research/firecrawl-local-reader";

async function discover() {
  const [topic, ...sections] = process.argv.slice(2);
  if (!topic?.trim() || !sections.length || sections.length > 30) {
    throw new Error('Expected a topic and 1–30 section titles.');
  }
  const plan = {
    brief: C.GuidedResearchBrief.parse({ topic, goal: topic, focus: "", region: "", timeRange: "" }),
    outline: sections.map((title, order) => C.GuidedResearchOutlineSection.parse({
      id: String(order), order, title, questions: [title], enabled: true,
    })),
  };
  const provider = createGuidedResearchSearch("");
  if (!provider.localDiscovery) throw new Error("Select builtin or a local search proxy explicitly.");
  const tasks = tasksFromConfirmedQuestions(plan);
  const queries = new Set(tasks.flatMap(task => localDiscoveryQueries(plan, task, tasks)));
  const seen = new Set<string>();
  let failures = 0;
  for (const query of queries) {
    try {
      const results = await provider.search(query);
      for (const { title, url } of results) {
        if (seen.has(url)) continue;
        seen.add(url);
        console.log(JSON.stringify({ title, url, query }));
      }
    } catch { failures++; }
  }
  console.error(`${seen.size} unique candidates, ${failures} of ${queries.size} queries failed.`);
  if (!seen.size || failures) process.exitCode = 1;
}

discover().catch(() => {
  console.error('Usage: KERNEL_GUIDED_LOCAL_DISCOVERY=builtin node --import tsx apps/api/scripts/discover-research-sources.ts "topic" "section" ["section" ...]');
  process.exitCode = 2;
});
