import * as designPrototype from "@repo/contracts/design-prototype";
import * as designWorkbench from "@repo/contracts/design-workbench";
import * as project from "@repo/contracts/project";
import { apiRequest } from "@/lib/api-client";
import type { DesignProject, PrototypeVersionSummary } from "@/lib/live-design-workbench";
import { isAidtModuleEnabled } from "./aidt-module-config";

export type AidtPrototypeReadContext = {
  projectId: string;
  userId: string;
  sessionToken: string;
  signal?: AbortSignal;
};
export type AidtPrototypeDesign = Pick<DesignProject, "id" | "name" | "ownerId">;
/** A student-selected reference, not a test result, authorization grant or quality verdict. */
import type { AidtPrototypeVersionReference } from "@repo/contracts/aidt-workshop/types";
export type { AidtPrototypeVersionReference } from "@repo/contracts/aidt-workshop/types";
export type AidtPrototypeDesignList = { items: readonly AidtPrototypeDesign[]; unavailableCount: number };
const validId = (id: string) => !!id.trim() && id !== "." && id !== ".." && !/[\u0000-\u001f\u007f]/.test(id);
// Existing native service emits links (prototype-versions.ts summaryView); validate that
// known field using its existing canonical node schema and reject every other extra field.
const nativeLinks = designPrototype.PrototypeLink.array().array().optional();
const nativeSummary = designWorkbench.PrototypeVersionSummary.extend({ links: nativeLinks }).strict();
const nativeVersion = designWorkbench.PrototypeVersion.extend({ links: nativeLinks }).strict();
const imageVersionPrefix = "AIDT 图片原型 · ";
async function imageVersionHash(value: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))),
    byte => byte.toString(16).padStart(2, "0")).join("");
}
function current(context: AidtPrototypeReadContext) {
  if (!isAidtModuleEnabled() || context.signal?.aborted) throw new Error("AIDT_CONTEXT_CHANGED");
  if (![context.projectId, context.userId].every(validId) || !context.sessionToken) throw new Error("AIDT_PROTOTYPE_UNAVAILABLE");
}
function read(context: AidtPrototypeReadContext, template: string, designId?: string, versionId?: string) {
  current(context);
  const path = template.replace(":projectId", encodeURIComponent(designId ?? context.projectId))
    .replace(":versionId", encodeURIComponent(versionId ?? ""));
  return apiRequest<unknown>(path, { method: "GET", sessionToken: context.sessionToken, signal: context.signal });
}

/** Reuses existing contracts/routes, with an explicit bearer and cancellation per teaching actor. */
export async function loadAidtPrototypeDesigns(context: AidtPrototypeReadContext): Promise<AidtPrototypeDesignList> {
  current(context);
  const resources = project.operations.listProjectResources.out.parse(await read(context, project.operations.listProjectResources.path));
  current(context);
  const linked = resources.items.filter((item) => item.kind === "design" && validId(item.id));
  if (!linked.length) return { items: [], unavailableCount: 0 };
  const owned = designWorkbench.operations.listMyProjects.out.parse(await read(context, designWorkbench.operations.listMyProjects.path));
  current(context);
  const byId = new Map(owned.items.filter((item) => item.ownerId === context.userId && validId(item.id)).map((item) => [item.id, item]));
  const seen = new Set<string>();
  const items = linked.flatMap((resource) => {
    const design = byId.get(resource.id);
    if (!design || resource.ownerUserId !== context.userId || seen.has(design.id)) return [];
    seen.add(design.id);
    return [{ id: design.id, name: design.name, ownerId: design.ownerId }];
  });
  return { items, unavailableCount: new Set(linked.map((item) => item.id)).size - items.length };
}

async function requireLinkedOwnedDesign(context: AidtPrototypeReadContext, designId: string) {
  if (!validId(designId)) throw new Error("AIDT_PROTOTYPE_UNAVAILABLE");
  const listed = await loadAidtPrototypeDesigns(context);
  const design = listed.items.find((item) => item.id === designId);
  if (!design) throw new Error("AIDT_PROTOTYPE_UNAVAILABLE");
  return design;
}

/** No guessed current-version ID: only persisted version rows from the native version endpoint. */
export async function loadAidtPrototypeVersions(context: AidtPrototypeReadContext, designId: string): Promise<readonly PrototypeVersionSummary[]> {
  await requireLinkedOwnedDesign(context, designId);
  const raw = await read(context, designWorkbench.operations.listPrototypeVersions.path, designId);
  current(context);
  // The native service additionally projects `links`; consume only canonical summary fields.
  const result = designWorkbench.operations.listPrototypeVersions.out.extend({ items: nativeSummary.array() }).parse(raw);
  const ids = new Set<string>();
  const seqs = new Set<number>();
  for (const version of result.items) {
    if (!validId(version.id) || ids.has(version.id) || seqs.has(version.seq)) throw new Error("AIDT_PROTOTYPE_INVALID_VERSION");
    ids.add(version.id); seqs.add(version.seq);
  }
  return result.items;
}

async function authorizedPrototypeSnapshot(context: AidtPrototypeReadContext, designId: string, versionId: string, access: "owner" | "linked-reader") {
  if (!validId(designId) || !validId(versionId)) throw new Error("AIDT_PROTOTYPE_UNAVAILABLE");
  const designName = access === "owner"
    ? (await requireLinkedOwnedDesign(context, designId)).name
    : project.operations.listProjectResources.out.parse(await read(context, project.operations.listProjectResources.path))
      .items.find(item => item.kind === "design" && item.id === designId)?.title;
  if (designName === undefined) throw new Error("AIDT_PROTOTYPE_UNAVAILABLE");
  const raw = await read(context, designWorkbench.operations.getPrototypeVersion.path, designId, versionId);
  current(context);
  const { version } = designWorkbench.operations.getPrototypeVersion.out.extend({ version: nativeVersion }).parse(raw);
  if (version.id !== versionId || !version.frames.length || version.prototype.length !== version.frames.length || !version.prototype.some(Boolean)) throw new Error("AIDT_PROTOTYPE_INVALID_VERSION");
  return { version, designName };
}

/** Same-project linked read plus the native exact-version parser. No restore,
 * model call, permission grant or guessed current version. */
export async function loadAidtPrototypeSnapshot(context: AidtPrototypeReadContext, designId: string, versionId: string, access: "owner" | "linked-reader" = "linked-reader") {
  return (await authorizedPrototypeSnapshot(context, designId, versionId, access)).version;
}

/** Revalidate association, ownership and actual immutable snapshot at the explicit selection. */
export async function resolveAidtPrototypeVersion(context: AidtPrototypeReadContext, designId: string, versionId: string, access: "owner" | "linked-reader" = "owner"): Promise<AidtPrototypeVersionReference> {
  const { version, designName } = await authorizedPrototypeSnapshot(context, designId, versionId, access);
  return { designId, versionId: version.id, designName, seq: version.seq, summary: version.summary, createdAt: version.createdAt, frameCount: version.frames.length, generatedFrameCount: version.prototype.filter(Boolean).length, source: version.source };
}

/** Create an ordinary Design snapshot containing a student-selected raster image. */
export async function saveAidtPrototypeImage(
  context: AidtPrototypeReadContext,
  designId: string,
  source: string,
  name: string,
  textBasis?: { stageRevision: number; textVersion: string },
): Promise<AidtPrototypeVersionReference> {
  await requireLinkedOwnedDesign(context, designId);
  const image = designPrototype.PrototypeNode.parse({
    type: "image", props: { alt: name.trim().slice(0, 120) || "图片原型", src: source },
  });
  const imageHash = await imageVersionHash(source);
  const summary = imageVersionPrefix + (textBasis
    ? await imageVersionHash(JSON.stringify([imageHash, textBasis.stageRevision, textBasis.textVersion]))
    : imageHash);
  // Design stored up to 120 characters of the previous summary. A retry can
  // recover that image using the exact confirmed revision and image contents.
  const legacySummary = textBasis
    ? `${imageVersionPrefix}${imageHash} · 文字设计 S5 V${textBasis.stageRevision} / ${textBasis.textVersion}`.slice(0, 120)
    : undefined;

  async function findVersion() {
    const versions = await loadAidtPrototypeVersions(context, designId);
    const candidate = versions.find(version => version.source === "user" && version.summary === summary)
      ?? versions.find(version => version.source === "user" && version.summary === legacySummary);
    if (!candidate) return null;
    const raw = await read(context, designWorkbench.operations.getPrototypeVersion.path, designId, candidate.id);
    const { version } = designWorkbench.operations.getPrototypeVersion.out.extend({ version: nativeVersion }).parse(raw);
    if (!version.prototype.some(node => node?.type === "image" && node.props.src === source)) return null;
    return resolveAidtPrototypeVersion(context, designId, candidate.id);
  }

  const saved = await findVersion();
  if (saved) return saved;
  const operation = designWorkbench.operations.patchPrototype;
  const path = operation.path.replace(":projectId", encodeURIComponent(designId));
  const body = operation.in.omit({ projectId: true }).parse({
    summary,
    ops: [{ op: "addScreen", at: 0, frame: "图片原型", root: image }],
  });
  current(context);
  await apiRequest<unknown>(path, { method: "POST", body, sessionToken: context.sessionToken, signal: context.signal });
  current(context);
  const confirmed = await findVersion();
  if (!confirmed) throw new Error("AIDT_PROTOTYPE_IMAGE_VERSION_UNAVAILABLE");
  return confirmed;
}

export function isAidtImagePrototypeVersion(reference: AidtPrototypeVersionReference) {
  return reference.source === "user" && reference.summary.startsWith(imageVersionPrefix);
}

export async function loadAidtPrototypeImagePreview(context: AidtPrototypeReadContext, reference: AidtPrototypeVersionReference) {
  if (!isAidtImagePrototypeVersion(reference)) return null;
  await requireLinkedOwnedDesign(context, reference.designId);
  const raw = await read(context, designWorkbench.operations.getPrototypeVersion.path, reference.designId, reference.versionId);
  current(context);
  const { version } = designWorkbench.operations.getPrototypeVersion.out.extend({ version: nativeVersion }).parse(raw);
  if (version.id !== reference.versionId || version.summary !== reference.summary || version.source !== "user") return null;
  const image = version.prototype[0];
  return image?.type === "image" && image.props.src ? { src: image.props.src, alt: image.props.alt } : null;
}

/** Compatibility export; keep the sole implementation on the pure formatting path. */
export { aidtPrototypeVersionLabel } from "./aidt-prototype-label";

export async function loadAidtPrototypeDirectory(context: AidtPrototypeReadContext) {
  const { items } = await loadAidtPrototypeDesigns(context);
  return items.map(item => ({ id: item.id, title: item.name, archived: false }));
}
