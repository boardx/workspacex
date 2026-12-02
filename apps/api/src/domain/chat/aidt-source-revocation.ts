import { readAidtInterviews, isAidtInterviewArchived } from "@repo/contracts/aidt-workshop/aidt-interviews";

/** A source removal also withdraws copies already discussed in that source's dedicated thread. */
export function revokedAidtInterviewIds(previous: Readonly<Record<string,string>>, current: Readonly<Record<string,string>>) {
  const next = readAidtInterviews(current);
  return readAidtInterviews(previous).filter(old => {
    const active = next.find(row => row.id === old.id);
    const previouslyAllowed = Object.entries(old.consent ?? {}).filter(([,value]) => value === true);
    if (previouslyAllowed.length && (isAidtInterviewArchived(current,old.id)
      || previouslyAllowed.some(([scope]) => !Object.entries(active?.consent ?? {})
        .some(([currentScope,value]) => currentScope === scope && value === true)))) return true;
    return Object.entries(previous).some(([key,value]) =>
      (key.startsWith(`interviewMaterial:${old.id}:`) || key === `discoveryFile:${old.id}`)
      && !!value && value !== current[key]);
  }).map(row => row.id);
}
