import type { Principal } from "../../domain/principal";
import { isLocalOrg } from "../../domain/identity/local-org";
import type { IdentityRepository } from "../identity/ports";
import { randomUUID } from "node:crypto";
import {
  AIDT_GROUP_MEMBER_LIMIT, AidtGroupParams, operations,
  type AidtGroupEdit, type AidtGroupError, type AidtGroupSummary, type AidtRosterChange,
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
  change: "create" | "join" | { previousIds: string[] } = "create",
) {
  if (members.length > AIDT_GROUP_MEMBER_LIMIT) fail("AIDT_GROUP_MEMBER_CONFLICT");
  const verdict = await tx.validateMembers(id, members);
  if (verdict === "invalid") fail("AIDT_GROUP_INVALID");
  // Joining only adds the caller. Delegation must preserve every protected assignment,
  // including roles promoted since the editor was opened.
  if (tx.project?.aidtAdmin && change !== "join") {
    const previous = new Set(change === "create" ? [] : change.previousIds);
    const next = new Set(members);
    const changed = [...members.filter(userId => !previous.has(userId)), ...[...previous].filter(userId => !next.has(userId))];
    if (changed.length && !(await tx.canDelegateAssignments(changed, change === "create"))) fail("AIDT_GROUP_FORBIDDEN");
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

export interface AidtImageService {
  identity: Pick<IdentityRepository, "findOrganization" | "findOrgMembership">;
  generate(prompt: string, format: "cover" | "portrait"): Promise<string>;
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
      const canAssign = owner || (tx.project && "aidtAdmin" in tx.project && tx.project.aidtAdmin === true);
      if (!canAssign && memberIds?.some(id => id !== actor.userId)) fail("AIDT_GROUP_FORBIDDEN");
      const ids = canAssign ? memberIds ?? (await tx.assignment(actor.userId) ? [] : [actor.userId]) : [actor.userId];
      const id = `ws-${randomUUID()}`;
      await checkMembers(tx, id, ids);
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

  private async image(actor: Principal, prompt: string, format: "cover" | "portrait") {
    if (!this.enabled()) fail("AIDT_GROUP_NOT_FOUND");
    const images = this.images;
    if (!images) fail("AIDT_GROUP_MODEL_UNAVAILABLE");
    if (this.managed?.productQuotaEnabled) fail("CREDIT_ACCOUNTING_UNAVAILABLE");
    const org = await images.identity.findOrganization(actor.orgId);
    if (!org || isLocalOrg(org.kind) || !await images.identity.findOrgMembership(actor.userId, actor.orgId)) {
      fail("AIDT_GROUP_FORBIDDEN");
    }
    try {
      const dataUrl = await withCreditSubject(actor, () => images.generate(prompt, format));
      return operations.cover.out.parse({ dataUrl });
    } catch (error) {
      if (error instanceof CreditConsumptionError) {
        fail(error.code === "credit_required" ? "CREDIT_REQUIRED" : "CREDIT_ACCOUNTING_UNAVAILABLE");
      }
      fail("AIDT_GROUP_MODEL_UNAVAILABLE");
    }
  }

  async cover(actor: Principal, raw: unknown) {
    const input = operations.cover.in.safeParse(raw);
    if (!input.success) fail("AIDT_GROUP_INVALID");
    return this.image(actor, `Editorial illustration for “${input.data.name}”, vivid colors, landscape composition, subject centered in the middle horizontal band. No text or logos.`, "cover");
  }

  async portrait(actor: GroupActor, id: string, raw: unknown) {
    const input = operations.portrait.in.safeParse(raw);
    if (!input.success) fail("AIDT_GROUP_INVALID");
    const { revision, personaId } = input.data;
    const authorizePortrait = () => this.access(actor, true, async ({ group, tx, unwrap }) => {
      const current = await group(id);
      if (!current.canOpen) fail("AIDT_GROUP_FORBIDDEN");
      if (current.revision !== revision) fail("AIDT_GROUP_REVISION_CONFLICT");
      const step = unwrap(await tx.detail(id)).workshop?.steps[2];
      const people = step?.personaCandidates;
      if (!step || step.confirmed || !Array.isArray(people)) fail("AIDT_GROUP_INVALID");
      const index = people.findIndex(p => p?.id === personaId);
      if (index < 0) fail("AIDT_GROUP_INVALID");
      const role = people[index].role;
      return { role: typeof role === "string" ? role.trim().slice(0, 120) : "", number: index + 1 };
    });
    // Only the selected role is needed. Do not include names, interviews, notes or other participants.
    const { role, number } = await authorizePortrait();
    const image = await this.image(actor, `Portrait #${number} for a fictional user persona. Role: “${role}”. A natural documentary headshot, soft daylight, centered face, simple background, no text.`, "portrait");
    await authorizePortrait();
    return image;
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
      if (!owner && !tx.project?.aidtAdmin) fail("AIDT_GROUP_FORBIDDEN");
      const current = await group(id);
      // inProject holds the same project write lock for creation, joining and roster
      // edits. Compare after taking that lock, including idempotent replacements.
      // Removing a project or org member cascades the assignment without changing
      // the workshop revision. Also compare the roster the editor actually opened.
      const { memberIds: ids, previousMemberIds, revision, ...profile } = input;
      if (current.revision !== revision || !sameMembers(current.memberIds, previousMemberIds)) {
        fail("AIDT_GROUP_REVISION_CONFLICT");
      }
      await checkMembers(tx, id, ids, { previousIds: current.memberIds });
      if ("name" in profile) {
        const { name, ...details } = profile;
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
      await checkMembers(tx, id, ids, "join");
      await tx.setMembers(id, ids, "members");
      return { group: await group(id) };
    });
  }
}

export const AIDT_GROUPS_SERVICE = Symbol("AidtGroupsService");
