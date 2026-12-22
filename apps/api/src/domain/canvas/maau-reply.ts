import { extractMermaidBlocks, wrapAsMermaidBlock } from "@repo/fabric-markdown/markdown";
import { lookupSectionItems, parseTemplateText } from "@repo/fabric-markdown/templates";
import { asksToProduce, matchCanvasTemplatesInText, type CanvasTemplateRef } from "./normalize-fence-template-key";

/** Only a direct request for the published template gets the paired output contract. */
export function requestsMaauCanvas(input: string, published: readonly CanvasTemplateRef[]): boolean {
  const request = input.replace(/(?:不要|不用|无需|不需要)(?:纯文字|纯文本|文字列表|表格)/g, "");
  if (!/\bmaau(?:canvas)?\b/i.test(request) || !asksToProduce(request.replace(/画布/g, ""))) return false;
  if (/不要|不需要|不用|无需|别画|别生成|取消|[只仅](?:要|需|用|做|画|输出|生成|保留|给|主画布)/.test(request)) return false;
  if (/纯文|纯表|表格|列表|估值|报告|文档|提示词|大纲|问卷|常见问题|文案|宣传语|如何|怎么|能否/.test(request)) return false;
  if (/\b(?:only|without|no|not|never|don['’]t|instead|text|prose|tables?|lists?|report|json|pptx?|pdf|docx?|xlsx?|csv)\b/i.test(request)) return false;
  const named = matchCanvasTemplatesInText(input, published);
  return named.length === 1 && named[0] === "maau";
}

// Generated aliases and one line per entry. Sticky text must never become Mermaid
// directives, additional statements, HTML or another markdown fence.
function label(text: string): string {
  return text.replace(/\s+#(?:pink|blue|yellow|green|orange|purple|red|gray)$/i, "")
    .replace(/\*\*/g, "").replace(/[\r\n\u2028\u2029]/g, " ")
    .replace(/--?>>?/g, "→").replace(/;/g, "；").replace(/</g, "＜").replace(/>/g, "＞")
    .replace(/%/g, "％").replace(/#/g, "＃").replace(/&/g, "＆")
    .replace(/[\x60~]/g, "").trim();
}

function workflowActors(items: string[]) {
  const roles = new Map<string, boolean>();
  for (const item of items) {
    const line = label(item);
    const name = line.split(/[:：]/.test(line) ? /[:：]/ : /负责(?!人)|承担|(?<=Agent)自动/i, 1)[0]!.trim();
    if (!name || name.length > 40) continue;
    roles.set(name, roles.get(name) || /[（(]人[）)]/.test(name) || /\s#pink\s*$/i.test(item));
  }
  return Array.from(roles, ([name, human], index) => ({
    name, human, id: "P" + (index + 1), subject: name.replace(/[（(]人[）)]$/, "").trim(),
  }));
}

function workflowDiagram(roles: string[], steps: string[]): string {
  const actors = workflowActors(roles);
  const lines = ["sequenceDiagram", "  autonumber"];
  for (const actor of actors) lines.push("  participant " + actor.id + " as " + actor.name);
  if (!actors.length) lines.push("  participant P1 as 工作流");
  // For a step with no explicit owner, span the participants rather than
  // inventing an assignment or a hand-off to the next person in the list.
  const span = actors.length > 1 ? "P1,P" + actors.length : "P1";
  const bySpecificity = [...actors].sort((a, b) => b.subject.length - a.subject.length);
  const owner = (text: string) => bySpecificity.find(a => a.subject && text.startsWith(a.subject));
  for (const step of steps) {
    const action = step.replace(/^(?:自动|人工确认|人工)\s*[:：]\s*/, "");
    const from = owner(action);
    const handoff = action.split(/(?:→|交给|发送给)\s*/, 2)[1];
    const to = handoff === undefined ? undefined : owner(handoff);
    if (!from || (handoff !== undefined && !to) || /^人工(?:确认)?\s*[:：]/.test(step)) {
      lines.push("  Note over " + (handoff === undefined && from ? from.id : span) + ": " + step);
    } else {
      const arrow = to?.human ? "-->>" : "->>";
      lines.push("  " + from.id + arrow + (to ? to.id : from.id) + ": " + step);
    }
  }
  return wrapAsMermaidBlock(lines.join("\n"));
}

/** Recover only a missing companion from this reply's own closed MAAU canvas. */
export function completeMaauWorkflow(text: string): string {
  const blocks = extractMermaidBlocks(text);
  if (blocks.some(b => !b.closed || (b.lang === "mermaid" && /^[ \t]*sequenceDiagram\b/im.test(b.code)))) return text;
  const canvases = blocks.filter(b => b.lang === "canvas");
  const canvas = canvases[0];
  if (!canvas || canvases.length !== 1) return text;
  const { templateKey, sections } = parseTemplateText(canvas.code);
  if (templateKey?.toLowerCase() !== "maau") return text;
  const steps = lookupSectionItems(sections, "工作流 Workflow").map(label).filter(Boolean);
  if (!steps.length) return text;
  const roles = lookupSectionItems(sections, "人与 Agent 分工");
  // Bound role matching and avoid expanding implausibly large model output.
  if (roles.length > 32 || steps.length > 64) return text;
  return text.slice(0, canvas.end) + "\n\n" + workflowDiagram(roles, steps) + text.slice(canvas.end);
}
