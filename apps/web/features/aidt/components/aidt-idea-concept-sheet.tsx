import type { ReactNode } from "react";
import { AidtSheetFields, AidtWorkshopSheet } from "./aidt-workshop-sheet";

export function AidtIdeaConceptSheet({ idea, hmw, materials, image, revision }: {
  idea: { title: string; description: string }; hmw?: string;
  materials: Readonly<Record<string, string>>; image: ReactNode; revision?: number;
}) {
  return <AidtWorkshopSheet code="4-1" note={revision ? `已确认 · V${revision}` : "已确认"}>
    {image}
    {hmw && <p className="text-13 text-muted-foreground">本轮 HMW · {hmw}</p>}
    <AidtSheetFields rows={[
      ["一句话点子", idea.title], ["用户会怎样使用", materials.usage],
      ["如何回应本轮 HMW", idea.description], ["最想验证什么", materials.verificationGoal],
    ]} />
  </AidtWorkshopSheet>;
}
