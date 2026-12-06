import { readAidtBrainstorms } from "@repo/contracts/aidt-brainstorm";
import { readAidtDefinition } from "./aidt-definition";
import { readAidtIdeaDirectory } from "./aidt-idea-handoff";
import { isAidtInterviewArchived, readAidtInterviews } from "./aidt-interviews";
import { readAidtPrototypeEntityDraft } from "./aidt-prototype-handoff";
import { readAidtTestGroups } from "./aidt-test-groups";
import type { AidtUiStageDraft } from "./aidt-ui-drafts";

export function stageEntryIds(stage: number, draft?: AidtUiStageDraft): string[] {
  if (stage === 7) return ["group-report"];
  if (!draft) return [];
  const { fields } = draft;
  switch (stage) {
    case 2: return readAidtInterviews(fields).filter(item => !isAidtInterviewArchived(fields, item.id)).map(item => item.id);
    case 3: {
      const { surprises, personas, hmws } = readAidtDefinition(fields);
      return [...surprises, ...personas, ...hmws].filter(item => !item.archived).map(item => item.id);
    }
    case 4: return [...readAidtBrainstorms(fields), ...readAidtIdeaDirectory(draft)].filter(item => !item.archived).map(item => item.id);
    case 5: return Object.keys(fields).filter(key => key.startsWith("prototypeEntity:")).map(key => key.slice("prototypeEntity:".length)).filter(id => {
      const item = readAidtPrototypeEntityDraft(draft, id);
      return item && item.fields.prototypeArchived !== "true";
    });
    case 6: return readAidtTestGroups(fields).filter(item => !item.archived).map(item => item.id);
    default: return [];
  }
}
