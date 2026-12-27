import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { NestFactory, Reflector } from "@nestjs/core";
import { projectInvitation as C } from "@repo/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { EMAIL_VERIFICATION_TOKEN_CODEC } from "../../src/application/auth/email-verification-ports";
import { PASSWORD_HASHER, SESSION_TOKEN_STORE, TOKEN_FACTORY } from "../../src/application/auth/ports";
import { DECISION_ID_FACTORY, IDENTITY_REPOSITORY, type IdentityRepository } from "../../src/application/identity/ports";
import { TRANSACTIONAL_MAIL_TRANSPORT } from "../../src/application/notifications/transactional-mail-ports";
import { LOGGER_PORT } from "../../src/application/ports/logger.port";
import { PRINCIPAL_RESOLVER_PORT, type PrincipalResolverPort } from "../../src/application/ports/principal-resolver.port";
import { NON_WORKSHOP_MEMBER_REPOSITORY, type NonWorkshopMemberRepository } from "../../src/application/project/non-workshop-member-ports";
import {
  APP_PUBLIC_URL_PROVIDER, PROJECT_INVITATION_REPOSITORY, type ProjectInvitationRepository,
} from "../../src/application/project/project-invitation-ports";
import { PROVENANCE_WRITER } from "../../src/application/provenance/ports";
import { toOrgId } from "../../src/domain/org-id";
import {
  INVITE_AIDT_ORG_MEMBERS_SCHEMA, ProjectInvitationController,
} from "../../src/interface/controllers/project-invitation.controller";
import { AllExceptionsFilter } from "../../src/interface/filters/all-exceptions.filter";
import { PrincipalGuard } from "../../src/interface/guards/principal.guard";

// Run the real guard, controller, permission decision and use case. Only the storage and delivery ports are fakes.
const findOrgMembership = vi.fn<IdentityRepository["findOrgMembership"]>();
const findContainer = vi.fn<NonWorkshopMemberRepository["findContainer"]>();
const findStanding = vi.fn<NonWorkshopMemberRepository["findStanding"]>();
const prepareAidtOrgInvitations = vi.fn<ProjectInvitationRepository["prepareAidtOrgInvitations"]>();
const send = vi.fn(async () => ({}));
const context = { projectName: "小组", inviterName: "组长" };

const operation = C.operations.inviteAidtOrgMembers;
const projectId = "aidt-group";
const principal = { userId: "manager", orgId: toOrgId("aidt-org") };
const resolver: PrincipalResolverPort = {
  async resolve(headers) { return headers.authorization === "Bearer manager" ? principal : null; },
};
const limit = C.PROJECT_INVITATION_LIMITS.emailsPerRequest;
const batch = Array.from({ length: limit }, (_, i) => `member-${i}`);
const input = { projectId, userIds: ["member"] };
let app: INestApplication;
let url: string;

beforeAll(async () => {
  const unused = [
    EMAIL_VERIFICATION_TOKEN_CODEC, PASSWORD_HASHER, SESSION_TOKEN_STORE, TOKEN_FACTORY,
    LOGGER_PORT, PROVENANCE_WRITER,
  ];
  app = await NestFactory.create({
    module: class InvitationFixture {},
    controllers: [ProjectInvitationController],
    providers: [
      ...unused.map(provide => ({ provide, useValue: {} })),
      { provide: PRINCIPAL_RESOLVER_PORT, useValue: resolver },
      { provide: IDENTITY_REPOSITORY, useValue: { findOrgMembership } },
      { provide: DECISION_ID_FACTORY, useValue: { next: () => "decision" } },
      { provide: NON_WORKSHOP_MEMBER_REPOSITORY, useValue: { findContainer, findStanding } },
      { provide: PROJECT_INVITATION_REPOSITORY, useValue: { prepareAidtOrgInvitations } },
      { provide: TRANSACTIONAL_MAIL_TRANSPORT, useValue: { send } },
      { provide: APP_PUBLIC_URL_PROVIDER, useValue: { get: () => "https://app.example.com" } },
    ],
  }, { logger: false, abortOnError: false });
  app.useGlobalGuards(new PrincipalGuard(resolver, app.get(Reflector)));
  app.useGlobalFilters(new AllExceptionsFilter({ info: vi.fn(), error: vi.fn() }, {
    record: vi.fn().mockResolvedValue(undefined), list: vi.fn(), getLifecycle: vi.fn(), updateLifecycle: vi.fn(),
  }));
  await app.listen(0, "127.0.0.1");
  url = (await app.getUrl()) + operation.path.replace(":projectId", projectId);
});
afterAll(async () => { await app?.close(); });
beforeEach(() => {
  vi.clearAllMocks();
  findOrgMembership.mockResolvedValue({ orgRole: "consultant", teamId: null });
  findContainer.mockResolvedValue({ kind: "general", status: "active", aidt: true });
  findStanding.mockResolvedValue({ memberRole: "owner", containerHasOwner: true });
  prepareAidtOrgInvitations.mockImplementation(async ({ userIds }) => ({
    ok: true, context, items: userIds.map(userId => ({ userId, outcome: "joined" as const })),
  }));
});

function post(body: unknown, authenticated = true) {
  return fetch(url, {
    method: operation.method,
    headers: { "content-type": "application/json", ...(authenticated ? { authorization: "Bearer manager" } : {}) },
    body: JSON.stringify(body),
  });
}

describe("AIDT organization member invitations (#8720)", () => {
  it("uses the contract and authenticated identity, returning only the per-member outcomes", async () => {
    expect(INVITE_AIDT_ORG_MEMBERS_SCHEMA).toBe(operation.in);
    findStanding.mockResolvedValueOnce({ memberRole: "collaborator", aidtAdmin: true, containerHasOwner: true });
    prepareAidtOrgInvitations.mockImplementationOnce(async ({ planEmail }) => ({
      ok: true, context, items: [
        { userId: "wx", outcome: "joined" },
        { userId: "mail", outcome: "email", invitation: { ...planEmail("mail@example.com"), outcome: "created" } },
        { userId: "existing", outcome: "already_member" }, { userId: "missing", outcome: "unavailable" },
      ],
    }));
    const response = await post({ projectId, userIds: [" wx ", "mail", "existing", "missing", "wx"] });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ invitations: [
      { userId: "wx", outcome: "joined" }, { userId: "mail", outcome: "sent" },
      { userId: "existing", outcome: "already_member" }, { userId: "missing", outcome: "unavailable" },
    ] });
    expect(prepareAidtOrgInvitations).toHaveBeenCalledTimes(1);
    expect(prepareAidtOrgInvitations).toHaveBeenCalledWith(expect.objectContaining({
      invitedBy: principal.userId, orgId: principal.orgId, projectId, userIds: ["wx", "mail", "existing", "missing"],
    }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: "mail@example.com" }));
  });

  it("accepts the maximum batch size and a 254-character member id", async () => {
    const userIds = ["x".repeat(254), ...batch.slice(1)];
    expect((await post({ projectId, userIds })).status).toBe(201);
    expect(prepareAidtOrgInvitations).toHaveBeenCalledWith(expect.objectContaining({ userIds }));
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    [{ projectId, userIds: [] }, "userIds"],
    [{ projectId, userIds: [...batch, "extra"] }, "userIds"],
    [{ projectId, userIds: ["  "] }, "userIds.0"],
    [{ projectId, userIds: ["x".repeat(255)] }, "userIds.0"],
    [{ ...input, orgId: "spoofed" }, "(root)"],
    [{ ...input, actorId: "spoofed" }, "(root)"],
    [{ ...input, emails: ["target@example.com"] }, "(root)"],
    [{ ...input, aidtAdmin: true }, "(root)"],
  ] as const)("rejects invalid payload %# before processing", async (body, path) => {
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "validation_failed", fields: [{ path }] });
    expect(findContainer).not.toHaveBeenCalled();
    expect(prepareAidtOrgInvitations).not.toHaveBeenCalled();
  });

  it("rejects an anonymous or mismatched project request before processing", async () => {
    expect((await post(input, false)).status).toBe(401);
    expect((await post({ ...input, projectId: "other" })).status).toBe(400);
    expect(findContainer).not.toHaveBeenCalled();
    expect(prepareAidtOrgInvitations).not.toHaveBeenCalled();
  });

  it.each([
    ["non-member", "NO_PROJECT_ROLE", 403, () => findOrgMembership.mockResolvedValueOnce(null)],
    ["organization admin outside the project", "NO_PROJECT_ROLE", 403, () => {
      findOrgMembership.mockResolvedValueOnce({ orgRole: "admin", teamId: null });
      findStanding.mockResolvedValueOnce({ memberRole: null, containerHasOwner: true });
    }],
    ["collaborator", "PROJECT_ROLE_INSUFFICIENT", 403, () => findStanding.mockResolvedValueOnce({
      memberRole: "collaborator", containerHasOwner: true,
    })],
    ["non-AIDT", "PROJECT_ROLE_INSUFFICIENT", 403, () => findContainer.mockResolvedValueOnce({ kind: "general", status: "active" })],
    ["archived", "PROJECT_ARCHIVED", 409, () => findContainer.mockResolvedValueOnce({ kind: "general", aidt: true, status: "archived" })],
    ["identity outage", "AUTH_SERVICE_UNAVAILABLE", 503, () => findOrgMembership.mockRejectedValueOnce(new Error("offline"))],
  ] as const)("rejects %s before any member write", async (_, reasonCode, status, arrange) => {
    arrange();
    const response = await post(input);
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ reasonCode });
    expect(prepareAidtOrgInvitations).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ["daily-cap", 429], ["forbidden", 403], ["archived", 409],
  ] as const)("propagates a %s rejection from the transaction without sending mail", async (reason, status) => {
    prepareAidtOrgInvitations.mockResolvedValueOnce({ ok: false, reason });
    expect((await post(input)).status).toBe(status);
    expect(prepareAidtOrgInvitations).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
  });

  it("excludes private contact information from the response contract", () => {
    expect(operation.out.safeParse({
      invitations: [{ userId: "member", outcome: "joined", email: "private@example.com" }],
    }).success).toBe(false);
  });
});
