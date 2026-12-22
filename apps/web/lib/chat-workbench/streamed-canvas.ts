import { extractMermaidBlocks } from "@repo/fabric-markdown/markdown";
import type { ExecutionEvent } from "@repo/contracts/execution-journal";
import { checkCanvasFence, isCanvasFenceLang } from "@/lib/canvas/canvas-fence";
import type { PreambleMessage } from "./tool-preamble";

/** Use the same fence parser and template grammar as MarkdownMessage. */
export function hasCompletedCanvas(content: unknown): boolean {
  return typeof content === "string" && extractMermaidBlocks(content).some(block =>
    block.closed && isCanvasFenceLang(block.lang) && checkCanvasFence(block.code, block.lang).ok);
}

/**
 * A plan update closes a text segment, not the whole answer. REST recovery has
 * no running AG-UI connection and can receive the segment and the tool together.
 * A final_message may still point to just the closing prose. Wait for the
 * persisted answer (or the actual combined canvas message) before retiring drafts.
 */
export function awaitingCanvasAnswer(
  events: readonly ExecutionEvent[],
  messages: readonly PreambleMessage[],
  messageRuns: Readonly<Record<string, string>>,
  resolvePersisted?: (id: string) => string | null,
): boolean {
  const status = events.findLast(event => event.kind === "status");
  if (status?.status === "failed" || status?.status === "cancelled") return false;
  const final = events.findLast(event => event.kind === "final_message");
  // A journal final ID may refer to the last individual canvas, not the assembled reply.
  const separateAnswer = final && !events.some(event =>
    event.kind === "text_delta" && event.messageId === final.messageId);
  return !messages.some(message =>
    message.role === "assistant" && messageRuns[message.id] === events[0]?.runId &&
    typeof message.content === "string" && message.content.trim() !== "" &&
    (resolvePersisted?.(message.id) != null || (separateAnswer && message.id === final.messageId)));
}
