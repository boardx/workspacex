/** The API counts the six design activities and the report independently. */
export const designSteps = 6;
export const workshopSteps = designSteps + 1;
export function completedWorkshopSteps(design: number, confirmedReport: boolean) {
  return Math.min(designSteps, Math.max(0, design)) + (confirmedReport ? 1 : 0);
}
