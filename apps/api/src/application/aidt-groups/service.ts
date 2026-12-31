import type { Principal } from "../../domain/principal";
import { isLocalOrg } from "../../domain/identity/local-org";
import type { IdentityRepository } from "../identity/ports";
import { randomUUID } from "node:crypto";
import {
  AIDT_GROUP_MEMBER_LIMIT, AIDT_STORYBOARD_LIMITS, AidtGroupParams, operations,
  type AidtGroupEdit, type AidtGroupError, type AidtGroupSummary, type AidtGroupWorkshop, type AidtRosterChange,
} from "@repo/contracts/aidt-groups";
import { ModelCallError, type ModelCallPort } from "../agent-run/ports";
import { withCreditSubject } from "../billing/credit-execution-context";
import { CreditConsumptionError } from "../billing/credit-consumption";
import type { OrgAgentModelReader } from "../skill/trial-run-skill";
import { authorize } from "../identity/authorize";
import { discloseDecided, isDisclosed, type Guarded } from "../security/permission-filter";
import type { AidtGroupRepository, GroupActor, GroupTransaction } from "./ports";

export class AidtGroupServiceError extends Error {
  constructor(readonly reasonCode: AidtGroupError) { super(reasonCode); }
}
function fail(code: AidtGroupError): never { throw new AidtGroupServiceError(code); }

type Access = {
  tx: GroupTransaction;
  owner: boolean;
  unwrap<T>(value: Guarded<T>): T;
  summaries(id?: string): Promise<AidtGroupSummary[]>;
  group(id: string): Promise<AidtGroupSummary>;
};

function sameMembers(current: string[], received: string[]) {
  const previous = new Set(received);
  return current.length === received.length && current.every(id => previous.has(id));
}

async function checkMembers(
  tx: GroupTransaction, id: string, members: string[],
  delegation?: { actorId: string; previousIds: string[]; allowSelf: boolean },
) {
  if (members.length > AIDT_GROUP_MEMBER_LIMIT) fail("AIDT_GROUP_MEMBER_CONFLICT");
  const verdict = await tx.validateMembers(id, members);
  if (verdict === "invalid") fail("AIDT_GROUP_INVALID");
  // Joining only adds the caller. Delegation must preserve every protected assignment,
  // including roles promoted since the editor was opened.
  if (delegation) {
    const previous = new Set(delegation.previousIds);
    const next = new Set(members);
    const changed = [...members.filter(userId => !previous.has(userId)), ...[...previous].filter(userId => !next.has(userId))];
    // A group creator manages others. Self-enrollment still goes through join.
    if (!delegation.allowSelf && changed.includes(delegation.actorId)) fail("AIDT_GROUP_FORBIDDEN");
    if (changed.length && !(await tx.canDelegateAssignments(changed, delegation.allowSelf))) fail("AIDT_GROUP_FORBIDDEN");
  }
  if (verdict === "conflict") fail("AIDT_GROUP_MEMBER_CONFLICT");
}

interface ManagedModel {
  port: ModelCallPort;
  provider: string;
  configuredId: string;
  orgModels: OrgAgentModelReader;
  productQuotaEnabled: boolean;
}

type ImageFormat = "cover" | "portrait" | "storyboard";
type WorkshopStep = AidtGroupWorkshop["steps"][number];
export interface AidtImageService {
  identity: Pick<IdentityRepository, "findOrganization" | "findOrgMembership">;
  generate(prompt: string, format: ImageFormat): Promise<string>;
}

// Workshop extensions are not typed by the snapshot schema. Only pass bounded
// text from the selected frame to the provider, never links or inline images.
function storyText(value: unknown, max: number) {
  if (value == null) return "";
  if (typeof value !== "string" || value.length > max ||
      /(?:\/\/|data:image\/|;base64,|blob:)/i.test(value)) fail("AIDT_GROUP_INVALID");
  return value.trim();
}

export class AidtGroupsService {
  constructor(
    private readonly repo: AidtGroupRepository,
    private readonly enabled: () => boolean,
    private readonly managed?: ManagedModel,
    private readonly images?: AidtImageService,
  ) {}

  private async access<T>(actor: GroupActor, write: boolean, fn: (access: Access) => Promise<T>) {
    if (!this.enabled()) fail("AIDT_GROUP_NOT_FOUND");
    if (!AidtGroupParams.shape.projectId.safeParse(actor.projectId).success) fail("AIDT_GROUP_INVALID");
    try {
      return await this.repo.inProject(actor, write, async tx => {
        if (!tx.project) fail("AIDT_GROUP_NOT_FOUND");
        const standing = await tx.identity.findNonWorkshopStanding(actor.userId, actor.projectId, actor.orgId);
        if (!standing?.memberRole) fail("AIDT_GROUP_NOT_FOUND");
        const owner = standing.memberRole === "owner";
        const auth = { repo: tx.identity, ids: { next: () => randomUUID() } };
        const scope = { ...actor, object: { kind: "project" as const, id: actor.projectId } };
        const read = await authorize(auth, { ...scope, action: "read.published" });
        if (!read.allowed) fail("AIDT_GROUP_NOT_FOUND");
        // Match the native AIDT stage editor's general-project write action.
        if (write && (!tx.project.writable || !(await authorize(auth, { ...scope, action: "content.renameFile" })).allowed)) {
          fail("AIDT_GROUP_FORBIDDEN");
        }
        function unwrap<V>(value: Guarded<V>): V {
          const result = discloseDecided(value, read);
          if (!isDisclosed(result)) fail("AIDT_GROUP_NOT_FOUND");
          return result.payload;
        }
        const summaries = async (id?: string) => unwrap(await tx.summaries(id)).map(row => ({
          ...row, canOpen: owner || row.memberIds.includes(actor.userId),
        }));
        const group = async (id: string) => {
          if (!AidtGroupParams.shape.groupId.safeParse(id).success) fail("AIDT_GROUP_INVALID");
          return (await summaries(id))[0] ?? fail("AIDT_GROUP_NOT_FOUND");
        };
        return fn({ tx, owner, unwrap, summaries, group });
      });
    } catch (error) {
      if (error instanceof AidtGroupServiceError) throw error;
      fail("AIDT_GROUP_UNAVAILABLE");
    }
  }

  list(actor: GroupActor) {
    return this.access(actor, false, async ({ summaries }) => ({ groups: await summaries() }));
  }

  async create(actor: GroupActor, raw: unknown) {
    const input = operations.create.in.safeParse(raw);
    if (!input.success) fail("AIDT_GROUP_INVALID");
    return this.access(actor, true, async ({ tx, owner, group }) => {
      const { memberIds, name, ...details } = input.data;
      const canAssign = owner || tx.project?.aidtAdmin;
      if (!canAssign && memberIds?.some(id => id !== actor.userId)) fail("AIDT_GROUP_FORBIDDEN");
      // Creating another group must not move the creator out of an existing workshop.
      const ids = canAssign && memberIds ? memberIds : (await tx.assignment(actor.userId) ? [] : [actor.userId]);
      const id = `ws-${randomUUID()}`;
      await checkMembers(tx, id, ids, owner ? undefined : { actorId: actor.userId, previousIds: [], allowSelf: true });
      await tx.create(id, name, details);
      await tx.setMembers(id, ids, "create");
      return { group: await group(id) };
    });
  }

  read(actor: GroupActor, id: string) {
    return this.access(actor, false, async ({ group, tx, unwrap }) => {
      const found = await group(id);
      if (!found.canOpen) fail("AIDT_GROUP_FORBIDDEN");
      return { group: found, ...unwrap(await tx.detail(id)) };
    });
  }

  async save(actor: GroupActor, id: string, raw: unknown) {
    const input = operations.save.in.safeParse(raw);
    if (!input.success || input.data.workshop.id !== id) fail("AIDT_GROUP_INVALID");
    return this.access(actor, true, async ({ group, tx }) => {
      const current = await group(id);
      if (!current.canOpen) fail("AIDT_GROUP_FORBIDDEN");
      if (!await tx.save(id, input.data.revision, input.data.workshop)) fail("AIDT_GROUP_REVISION_CONFLICT");
      return { group: await group(id) };
    });
  }

  private async image(actor: Principal, prompt: string, format: ImageFormat) {
    if (!this.enabled()) fail("AIDT_GROUP_NOT_FOUND");
    const images = this.images;
    if (!images) fail("AIDT_IMAGE_NOT_CONFIGURED");
    const org = await images.identity.findOrganization(actor.orgId);
    if (!org || isLocalOrg(org.kind) || !await images.identity.findOrgMembership(actor.userId, actor.orgId)) {
      fail("AIDT_GROUP_FORBIDDEN");
    }
    if (this.managed?.productQuotaEnabled) fail("AIDT_IMAGE_QUOTA_UNSUPPORTED");
    try {
      const dataUrl = await withCreditSubject(actor, () => images.generate(prompt, format));
      return operations.cover.out.parse({ dataUrl });
    } catch (error) {
      if (error instanceof CreditConsumptionError) {
        if (error.code === "credit_required") fail("CREDIT_REQUIRED");
        // Only a known pre-dispatch refusal can be described as a missing price.
        if (error.message === "credit_native_tariff_missing") fail("AIDT_IMAGE_TARIFF_MISSING");
        fail("CREDIT_ACCOUNTING_UNAVAILABLE");
      }
      if (error instanceof ModelCallError && error.code === "MODEL_PROVIDER_NOT_CONFIGURED") fail("AIDT_IMAGE_NOT_CONFIGURED");
      fail("AIDT_GROUP_MODEL_UNAVAILABLE");
    }
  }

  async cover(actor: Principal, raw: unknown) {
    const input = operations.cover.in.safeParse(raw);
    if (!input.success) fail("AIDT_GROUP_INVALID");
    return this.image(actor, `Editorial illustration for “${input.data.name}”, vivid colors, landscape composition, subject centered in the middle horizontal band. No text or logos.`, "cover");
  }

  private async workshopImage(
    actor: GroupActor, id: string, revision: number, format: "portrait" | "storyboard",
    prompt: (step: WorkshopStep) => string,
  ) {
    const authorizeImage = async ({ group }: Access) => {
      const current = await group(id);
      if (!current.canOpen) fail("AIDT_GROUP_FORBIDDEN");
      if (current.revision !== revision) fail("AIDT_GROUP_REVISION_CONFLICT");
    };
    const text = await this.access(actor, true, async access => {
      await authorizeImage(access);
      const { tx, unwrap } = access;
      const step = unwrap(await tx.detail(id)).workshop?.steps[format === "portrait" ? 2 : 4];
      if (!step || step.confirmed) fail("AIDT_GROUP_INVALID");
      return prompt(step);
    });
    // Recheck access and revision without loading the entire gallery twice.
    const image = await this.image(actor, text, format);
    await this.access(actor, true, authorizeImage);
    return image;
  }

  async portrait(actor: GroupActor, id: string, raw: unknown) {
    const input = operations.portrait.in.safeParse(raw);
    if (!input.success) fail("AIDT_GROUP_INVALID");
    const { revision, personaId } = input.data;
    return this.workshopImage(actor, id, revision, "portrait", step => {
      const people = step.personaCandidates;
      if (!Array.isArray(people)) fail("AIDT_GROUP_INVALID");
      const index = people.findIndex(p => p?.id === personaId);
      if (index < 0) fail("AIDT_GROUP_INVALID");
      const role = people[index].role;
      // Only the selected role is needed. Do not include names, interviews, notes or other participants.
      const label = typeof role === "string" ? role.trim().slice(0, 120) : "";
      return `Portrait #${index + 1} for a fictional user persona. Role: “${label}”. A natural documentary headshot, soft daylight, centered face, simple background, no text.`;
    });
  }

  async storyboardImage(actor: GroupActor, id: string, raw: unknown) {
    const input = operations.storyboardImage.in.safeParse(raw);
    if (!input.success) fail("AIDT_GROUP_INVALID");
    const { revision, storyboardId, frameIndex, iterationNote } = input.data;
    return this.workshopImage(actor, id, revision, "storyboard", step => {
      const limits = AIDT_STORYBOARD_LIMITS;
      if (step.activeStoryboardId !== storyboardId || !Array.isArray(step.storyboardGallery)) fail("AIDT_GROUP_INVALID");
      const decks = step.storyboardGallery.filter(deck => deck?.id === storyboardId);
      const deck = decks[0];
      if (decks.length !== 1 || !Array.isArray(deck.frames) || deck.frames.length > limits.frames) fail("AIDT_GROUP_INVALID");
      const frame = deck.frames[frameIndex];
      if (!frame || typeof frame !== "object" || (frame.index != null && frame.index !== frameIndex)) {
        fail("AIDT_GROUP_INVALID");
      }
      const title = storyText(frame.title, limits.title);
      const desc = storyText(frame.desc, limits.desc);
      const prompt = storyText(frame.imagePrompt, limits.imagePrompt);
      const style = storyText(step.prototypeStyle || deck.style, limits.prototypeStyle) || "storyboard illustration";
      const note = storyText(iterationNote ?? frame.iterationNote, limits.iterationNote);
      if (!title && !desc && !prompt && !note) fail("AIDT_GROUP_INVALID");
      return [
        "Draw a single 16:9 storyboard panel. Keep key subjects in the middle horizontal band. No grid, captions or logos.",
        `Style: ${style}`, title && `Title: ${title}`, desc && `Scene: ${desc}`,
        prompt && `Visual direction: ${prompt}`, note && `Requested changes: ${note}`,
      ].filter(Boolean).join("\n");
    });
  }

  async generate(actor: GroupActor, id: string, raw: unknown) {
    const input = operations.generate.in.safeParse(raw);
    if (!input.success) fail("AIDT_GROUP_INVALID");
    const { revision, cloud, instruction, prompt } = input.data;
    if (cloud.authorizationBinding.userId !== actor.userId) fail("AIDT_GROUP_FORBIDDEN");
    // Hold no project lock during inference. Check every physical dispatch (including
    // adapter retries) and again before disclosure. Persisting results still requires CAS.
    const checkAccess = () => this.access(actor, true, async ({ group }) => {
      const current = await group(id);
      if (!current.canOpen) fail("AIDT_GROUP_FORBIDDEN");
      if (current.revision !== revision) fail("AIDT_GROUP_REVISION_CONFLICT");
    });
    await checkAccess();
    const managed = this.managed;
    if (!managed?.provider) fail("AIDT_GROUP_MODEL_UNAVAILABLE");
    // This auxiliary call has no agent-run quota owner. Do not dispatch on a
    // deployment requiring product quota attribution until it can be reserved.
    if (managed.productQuotaEnabled || !managed.port.supportsRequestAccounting?.(managed.provider)) {
      fail("CREDIT_ACCOUNTING_UNAVAILABLE");
    }
    try {
      const modelId = managed.configuredId || (await managed.orgModels.findAnyPublished(actor.orgId))?.modelId;
      if (!modelId) fail("AIDT_GROUP_MODEL_UNAVAILABLE");
      const response = await withCreditSubject(actor, () => managed.port.complete({
        orgId: actor.orgId, modelProvider: managed.provider, modelId,
        executionMode: "text-only", thinkingMode: "off", signal: AbortSignal.timeout(60_000),
        outputTokenLimit: 4096, beforeProviderDispatch: checkAccess,
        system: instruction, user: prompt,
      }));
      await checkAccess();
      if (response.truncated || response.cancelled || response.paused || response.interrupted) {
        fail("AIDT_GROUP_MODEL_UNAVAILABLE");
      }
      return operations.generate.out.parse({ text: response.text, model: modelId });
    } catch (err) {
      if (err instanceof AidtGroupServiceError) throw err;
      if (err instanceof CreditConsumptionError) {
        fail(err.code === "credit_required" ? "CREDIT_REQUIRED" : "CREDIT_ACCOUNTING_UNAVAILABLE");
      }
      if (err instanceof ModelCallError && (err.code === "CREDIT_REQUIRED" || err.code === "CREDIT_ACCOUNTING_UNAVAILABLE")) {
        fail(err.code);
      }
      fail("AIDT_GROUP_MODEL_UNAVAILABLE");
    }
  }

  async members(actor: GroupActor, id: string, raw: unknown) {
    const input = operations.members.in.safeParse(raw);
    if (!input.success) fail("AIDT_GROUP_INVALID");
    return this.replaceRoster(actor, id, input.data);
  }

  async edit(actor: GroupActor, id: string, raw: unknown) {
    const input = operations.edit.in.safeParse(raw);
    if (!input.success) fail("AIDT_GROUP_INVALID");
    return this.replaceRoster(actor, id, input.data);
  }

  private replaceRoster(actor: GroupActor, id: string, input: AidtRosterChange | AidtGroupEdit) {
    return this.access(actor, true, async ({ group, tx, owner }) => {
      const current = await group(id);
      const canAssign = owner || tx.project?.aidtAdmin || current.creatorId === actor.userId;
      // Membership permits profile edits only. Check the locked roster, not the submitted one.
      if (!canAssign && (!("name" in input) || !current.memberIds.includes(actor.userId))) fail("AIDT_GROUP_FORBIDDEN");
      // inProject holds the same project write lock for creation, joining and roster
      // edits. Compare after taking that lock, including idempotent replacements.
      // Removing a project or org member cascades the assignment without changing
      // the workshop revision. Also compare the roster the editor actually opened.
      const { memberIds: ids, previousMemberIds, revision, ...profile } = input;
      if (current.revision !== revision || !sameMembers(current.memberIds, previousMemberIds)) {
        fail("AIDT_GROUP_REVISION_CONFLICT");
      }
      if (!canAssign && !sameMembers(current.memberIds, ids)) fail("AIDT_GROUP_FORBIDDEN");
      await checkMembers(tx, id, ids, owner ? undefined : { actorId: actor.userId, previousIds: current.memberIds, allowSelf: false });
      if ("name" in profile) {
        const { name, assignCreatorId, ...details } = profile;
        if (assignCreatorId) {
          if (!owner || current.creatorId !== null) fail("AIDT_GROUP_FORBIDDEN");
          if (!current.memberIds.includes(assignCreatorId) || !ids.includes(assignCreatorId)) fail("AIDT_GROUP_INVALID");
          await tx.setCreator(id, assignCreatorId);
        }
        await tx.setMembers(id, ids, { name, details });
      } else if (sameMembers(current.memberIds, ids)) {
        return { group: current };
      } else {
        await tx.setMembers(id, ids, "members");
      }
      return { group: await group(id) };
    });
  }

  async join(actor: GroupActor, id: string, raw: unknown) {
    if (!operations.join.in.safeParse(raw === undefined ? {} : raw).success) fail("AIDT_GROUP_INVALID");
    return this.access(actor, true, async ({ group, tx }) => {
      const current = await group(id);
      if (current.memberIds.includes(actor.userId)) return { group: current };
      const ids = [...current.memberIds, actor.userId];
      await checkMembers(tx, id, ids);
      await tx.setMembers(id, ids, "members");
      return { group: await group(id) };
    });
  }
}

export const AIDT_GROUPS_SERVICE = Symbol("AidtGroupsService");
