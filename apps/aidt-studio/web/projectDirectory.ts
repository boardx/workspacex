// Shared by the hosted React directory and the standalone Studio renderer.
const updated = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

// Storage order differs across local files and the hosted project API.
export function displayCourses(courses: readonly string[], en: boolean) {
  return [...courses].sort((a, b) => a.localeCompare(b, en ? 'en' : 'zh'));
}

export function groupUpdatedTime(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? updated.format(date) : '';
}

interface SearchableGroup {
  name: string;
  tags?: readonly string[];
  description?: string;
  task?: string;
  scenario?: string;
}

export function matchesGroupDetails(query: string, group: SearchableGroup, members: readonly string[]) {
  const term = query.trim().toLocaleLowerCase();
  return !term || [group.name, ...group.tags ?? [], ...members, group.description, group.task, group.scenario]
    .some(value => value?.toLocaleLowerCase().includes(term));
}

export function groupStepsHint(en: boolean) {
  return en ? 'Each group completes six design steps and confirms its report in step seven. Materials and progress are saved separately.'
    : '各组独立完成六个设计步骤，在第七步确认报告。资料和进度按组保存。';
}

export function groupSearchLabel(en: boolean) {
  return en ? 'Search groups, members, tags or descriptions' : '搜索小组、成员、标签或描述';
}

export function groupResultLabel(en: boolean, count: number, filtered: boolean) {
  if (!count) return en ? 'No matching results' : '没有符合条件的结果';
  if (en) return count + (count === 1 ? ' group' : ' groups');
  return (filtered ? '找到 ' : '共 ') + count + ' 个小组';
}
