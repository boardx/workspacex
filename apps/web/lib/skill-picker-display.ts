import type { Locale } from "./i18n/locale";
import { workSkillDisplayName } from "./work-skill-display-copy";
import { localizedText } from "./entity-localization";
import type { SkillListItem } from "./live-skill";

/** Display-only projection. Stable identity and published version remain untouched. */
export function skillPickerDisplay<
  T extends Pick<SkillListItem, "name" | "duty"> &
    Partial<Pick<SkillListItem, "display" | "taskDescription">>,
>(row: T, locale: Locale = "zh-CN"): T {
  const matchingDisplay =
    row.display === undefined || row.display.requestedLocale === locale ? row.display : undefined;
  return {
    ...row,
    name: localizedText(matchingDisplay, "name", workSkillDisplayName(row.name, locale) ?? row.name),
    duty: localizedText(matchingDisplay, "duty", row.taskDescription?.trim() || row.duty),
  };
}
