import type { GuidedResearchRuntime } from "./guided-research-api";

export function reviewTasks({ tasks, sources }: Pick<GuidedResearchRuntime, "tasks" | "sources">) {
  const index = new Map<string, typeof sources>();
  for (const source of sources) {
    if (source.decision !== "accepted" || !source.verifiedExcerpt?.trim()) continue;
    for (const id of new Set([source.taskId, ...(source.taskIds ?? [])])) {
      const list = index.get(id) ?? [];
      list.push(source);
      index.set(id, list);
    }
  }
  return tasks.map(task => ({ task, records: index.get(task.id) ?? [] }));
}
