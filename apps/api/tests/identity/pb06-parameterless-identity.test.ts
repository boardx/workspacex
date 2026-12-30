import { BadRequestException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import { IdentityController } from "../../src/interface/controllers/identity.controller";
import { LocalOrgController } from "../../src/interface/controllers/local-org.controller";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { CredentialRepository } from "../../src/application/auth/ports";
import type { CapabilityRepository } from "../../src/application/identity/capability-ports";
import type { EgressGuard, EgressLedgerReader, LocalModelRuntime } from "../../src/application/identity/local-org-ports";

describe("PB06 parameterless /identity/me and /identity/local-org/runtime", () => {
  it("resolves GET /identity/me using principal.orgId when orgId query is omitted, and returns 400 on malformed orgId", async () => {
    const sessionOrg = toOrgId("org-workspace");
    const repo = {
      findOrganization: vi.fn(async (id: string) =>
        id === "org-workspace"
          ? {
              id: "org-workspace",
              name: "我的本地工作区",
              kind: "organization",
              team: null,
              modelPolicy: "any",
              avatarUrl: null,
            }
          : null,
      ),
      findOrgMembership: vi.fn(async () => ({ orgRole: "admin", teamId: null })),
      findProjectMembership: vi.fn(async () => null),
    } as unknown as IdentityRepository;
    const credentials = {
      findByUserId: vi.fn(async () => ({ displayName: "本地用户", avatarUrl: null })),
    } as unknown as CredentialRepository;

    const controller = new IdentityController(
      repo,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      credentials,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const principal = { kind: "authenticated" as const, userId: "u-local", orgId: sessionOrg };

    const out = await controller.me(principal, undefined, undefined, "true");
    expect(out.org.id).toBe("org-workspace");
    expect(out.displayName).toBe("本地用户");
    expect(out).toMatchObject({ sessionOrgId: "org-workspace" });

    await expect(controller.me(principal, "INVALID ORG!!")).rejects.toBeInstanceOf(BadRequestException);
  });

  it("resolves GET /identity/local-org/runtime using caller personal-local org when orgId query is omitted, and returns 400 on malformed orgId", async () => {
    const repo = {
      findPersonalLocalOrg: vi.fn(async () => ({
        id: "org-local-u",
        name: "本地用户 的本地",
        kind: "personal-local",
        team: null,
        modelPolicy: "local-only",
        avatarUrl: null,
      })),
      countOrgMembers: vi.fn(async () => 1),
      findOrganization: vi.fn(async (id: string) =>
        id === "org-local-u"
          ? {
              id: "org-local-u",
              name: "本地用户 的本地",
              kind: "personal-local",
              team: null,
              modelPolicy: "local-only",
              avatarUrl: null,
            }
          : null,
      ),
      findOrgMembership: vi.fn(async () => ({ orgRole: "admin", teamId: null })),
    } as unknown as IdentityRepository;
    const runtime: LocalModelRuntime = {
      endpoint: "http://127.0.0.1:11435",
      probe: vi.fn(async () => ({ available: true, detail: "ok" })),
      complete: vi.fn(),
    };
    const egress = {
      assertLocalEndpoint: vi.fn(),
      runLocalOnly: vi.fn(async (_orgId: unknown, fn: () => Promise<unknown>) => fn()),
    } as unknown as EgressGuard;
    const controller = new LocalOrgController(
      repo,
      {} as CapabilityRepository,
      runtime,
      egress,
      {} as EgressLedgerReader,
    );
    const principal = { kind: "authenticated" as const, userId: "u-local", orgId: toOrgId("org-workspace") };

    const status = await controller.runtimeStatus(principal, undefined);
    expect(status).toEqual({
      available: true,
      endpoint: "http://127.0.0.1:11435",
      failure: null,
    });

    await expect(controller.runtimeStatus(principal, "BAD ORG!!")).rejects.toBeInstanceOf(BadRequestException);
  });
});
