import { project } from "@repo/contracts";
import type { AidtCourseGroup } from "./aidt-course-context";

export function matchesAidtGroup({ project: item, members }: AidtCourseGroup, query: string) {
  const text = query.trim().toLocaleLowerCase();
  return !text || [item.name, ...project.readAidtCourseTags(item.tags), ...members.map(member => member.displayName)]
    .some(value => value?.toLocaleLowerCase().includes(text));
}
