"use client";
import { AidtDesktopProjects } from "../components/aidt-desktop-projects";
import { AidtStudioFrame } from "../components/aidt-studio-frame";
export { AidtHome } from "../components/aidt-home";

// Academy and model links also expose a Workshop tab. Keep that tab in
// the same directory as /aidt, except for an explicit personal deep link.
export function AidtStudioLaunch({ view, personal }: { view?: string; personal: boolean }) {
  const studio = <AidtStudioFrame initialView={view} />;
  return personal ? studio : <AidtDesktopProjects>{studio}</AidtDesktopProjects>;
}
