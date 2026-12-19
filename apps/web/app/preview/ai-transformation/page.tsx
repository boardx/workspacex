import type { Metadata } from "next";
import { TransformationPreview } from "@/components/preview/ai-transformation/workspace";
import { previewState, roleFor } from "@/components/preview/ai-transformation/model";

import { DeliveryRoom } from "@/components/preview/ai-transformation/delivery-room";

export const metadata: Metadata = { title: "客户 AI 转型项目 · WorkspaceX" };

export default function Page({ searchParams }: {
  searchParams: { state?: string; role?: string; view?: string; sector?: string };
}) {
  if(searchParams.view==="cases")return <DeliveryRoom state={searchParams.state} sector={searchParams.sector??"education"}/>;
  if(searchParams.view==="delivery"||searchParams.view==="compose")return <DeliveryRoom state={searchParams.state} begin={searchParams.view==="compose"}/>;
  return <TransformationPreview initialRole={roleFor(searchParams.role)} initialState={previewState(searchParams.state)}
    startInIndustry={searchParams.view === "industries"} startInSop={searchParams.view === "sop"} startInField={searchParams.view === "field"} startInStudio={searchParams.view === "studio"} startInPortfolio={searchParams.view === "portfolio"} />;
}
