export function scopedWorkflowHref(path: string, projectId?: string | null, outputId?: string): string {
  const query = new URLSearchParams();
  if (outputId) query.set("output", outputId);
  if (projectId) query.set("projectId", projectId);
  return query.size ? `${path}?${query}` : path;
}
