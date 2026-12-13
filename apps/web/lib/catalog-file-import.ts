import { AgentWrite, SkillWrite } from "@repo/contracts/ai-catalog-admin";
import { parse } from "yaml";
import type { AiCatalogKind, AiCatalogWrite } from "./ai-catalog-admin";

export function parseCatalogFile(kind: AiCatalogKind, text: string): AiCatalogWrite {
  const source = text.replace(/^\uFEFF/, "");
  if (kind === "agent") {
    const json = JSON.parse(source);
    const input = json.kind === "agent" ? json.input : json;
    return { kind, input: AgentWrite.parse({ description: "", modelId: null, ...input }) };
  }
  const match = /^---[^\S\r\n]*\r?\n([\s\S]*?)\r?\n---[^\S\r\n]*\r?\n([\s\S]+)$/.exec(source);
  if (!match?.[1] || !match[2]?.trim()) throw new Error("Missing Skill definition");
  const metadata = parse(match[1]);
  return { kind, input: SkillWrite.parse({
    name: metadata.name, stableName: metadata.name,
    description: metadata.description, content: match[2],
  }) };
}
