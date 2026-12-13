/**
 * Structured diff between two versions of an industry graph -- pure function entry point
 * for the `domain` layer.
 *
 * ⚠ Re-exported from `@repo/fabric-markdown/mermaid-graph-diff` rather than duplicated here
 *   (AGENTS.md single-source rule): both frontend (version history diff table) and backend
 *   (`landAsArtifact` server-side diff) share one implementation, while keeping this domain
 *   facade so application code stays decoupled from package placement.
 *
 * That module imports neither Fabric nor DOM, so importing it in the API pulls in no browser deps.
 */
export {
  diffMermaidGraphs,
  parseMermaidGraph,
} from "@repo/fabric-markdown/mermaid-graph-diff";
export type {
  MermaidGraph,
  MermaidGraphDiffEntry,
  MermaidGraphEdge,
  MermaidGraphNode,
} from "@repo/fabric-markdown/mermaid-graph-diff";
