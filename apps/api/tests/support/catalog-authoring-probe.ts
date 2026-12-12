import { insertAgentVersionFromDraft } from "../../src/infrastructure/agent/agent-version-insert";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { DatabasePort } from "../../src/application/ports/database.port";
import { AiCatalogAdminService } from "../../src/application/ai-catalog/admin-service";
import * as catalogStorage from "../../src/infrastructure/ai-catalog/catalog-storage";
import * as authorStorage from "../../src/infrastructure/ai-catalog/author-storage";
import { readPublishedCatalogAgent } from "../../src/infrastructure/ai-catalog/agent-adapter";
import { readPublishedCatalogSkill } from "../../src/infrastructure/skill/ai-catalog-skill-storage";
import { PgIdentityRepository } from "../../src/infrastructure/identity/pg-identity-repository";
import type { Principal } from "../../src/domain/principal";
import { PLATFORM_ORG_ID, toOrgId } from "../../src/domain/org-id";

/** Exercise the service using the same restricted transactions as the API. */
export async function verifyCatalogAuthoring(
  db: DatabasePort,
  author: Principal,
  consumer: Principal,
) {
  const service = new AiCatalogAdminService(
    {
      ...catalogStorage,
      ...authorStorage,
      readPublishedCatalogAgent,
      readPublishedCatalogSkill,
    },
    db,
    new PgIdentityRepository(db),
  );
  const operator = { userId: author.userId, orgId: toOrgId(PLATFORM_ORG_ID) };
  for (const definition of [
    {
      kind: "agent" as const,
      input: {
        name: "Reviewed agent",
        description: "A private draft",
        instructions: "Help",
        modelId: null,
      },
    },
    {
      kind: "skill" as const,
      input: {
        name: "Reviewed skill",
        stableName: "reviewed-" + randomUUID(),
        description: "A private draft",
        content: "# Help",
      },
    },
  ]) {
    await service.authorizeAuthoring(author, author.orgId);
    const draft = await service.create(author, author.orgId, definition);
    assert.ok(draft);
    const id = draft.id,
      kind = definition.kind;
    await assert.rejects(
      service.detail(author.orgId, kind, id, {}, "another-admin"),
    );
    await service.publish(author, author.orgId, kind, id, { audience: "all" });
    const reviews = await service.reviews();
    const review = reviews.entries.find((row) => row.entityId === id);
    assert.ok(review);
    assert.equal(review.definition.input.name, definition.input.name);
    const offers = async () =>
      (await service.publicList(consumer, consumer.orgId, { kind, limit: 100 }))
        .entries;
    assert.equal(
      (await offers()).some((row) => row.id === id),
      false,
    );
    await service.review(operator, review.id, { decision: "approve" });
    const offer = (await offers()).find((row) => row.id === id);
    assert.ok(offer);
    assert.equal(offer.enabled, false);
    const edited = {
      ...definition,
      input: { ...definition.input, description: "Unreviewed changes" },
    };
    await service.update(
      author,
      author.orgId,
      kind,
      id,
      definition.kind === "agent"
        ? {
            kind: "agent",
            input: {
              ...definition.input,
              description: edited.input.description,
            },
          }
        : {
            kind: "skill",
            input: {
              ...definition.input,
              description: edited.input.description,
            },
          },
    );
    await service.publish(author, author.orgId, kind, id, { audience: "all" });
    assert.equal(
      (await offers()).find((row) => row.id === id)?.versionId,
      review.versionId,
    );
    assert.equal(
      (await offers()).find((row) => row.id === id)?.description,
      definition.input.description,
    );
    const nextReview = (await service.reviews()).entries.find(
      (row) => row.entityId === id && row.status === "pending",
    );
    assert.ok(nextReview);
    const rejected = await service.review(operator, nextReview.id, {
      decision: "return",
      reason: "Please revise.",
    });
    assert.equal(rejected.status, "rejected");
    assert.equal(rejected.rejectionReason, "Please revise.");
    const enable = {
      kind,
      id,
      versionId: review.versionId,
      idempotencyKey: randomUUID(),
    };
    await service.enable(consumer, consumer.orgId, enable);
    assert.equal((await offers()).find((row) => row.id === id)?.enabled, true);
    await service.disableTenant(consumer, consumer.orgId, enable);
    await service.enable(consumer, consumer.orgId, enable);
    assert.equal(
      (await offers()).find((row) => row.id === id)?.tenantEnabled,
      false,
    );
  }
  const target = await service.create(operator, PLATFORM_ORG_ID, {
    kind: "skill",
    input: {
      name: "Scoped offer",
      stableName: "scoped-" + randomUUID(),
      description: "Single organization",
      content: "# Scoped",
    },
  });
  assert.ok(target);
  const pinnedAgent = await service.create(operator, PLATFORM_ORG_ID, {
    kind: "agent",
    input: {
      name: "Scoped dependency",
      description: "Pinned skill",
      instructions: "Use the exact skill",
      modelId: null,
    },
  });
  assert.ok(pinnedAgent && target.versionId);
  const pinnedVersion = randomUUID();
  await db.withTenant(operator.orgId, async (s) => {
    await insertAgentVersionFromDraft(s, {
      orgId: operator.orgId,
      agentId: pinnedAgent.id,
      versionId: pinnedVersion,
      semanticLabel: "1",
      instructionDigest: "0".repeat(64),
      instructions: "Use the exact skill",
      skillVersionIds: [target.versionId!],
      modelProvider: "deep-agent",
      modelId: "test",
      toolPolicy: [],
      creatorId: operator.userId,
      at: new Date().toISOString(),
    });
    await s.query(
      "UPDATE agents SET published_version_id=$2,publish_state='运行中' WHERE id=$1",
      [pinnedAgent.id, pinnedVersion],
    );
  });
  await assert.rejects(
    service.publish(operator, PLATFORM_ORG_ID, "agent", pinnedAgent.id, {
      audience: "organizations",
      targetOrgIds: [consumer.orgId],
    }),
    (error: unknown) =>
      (error as { response?: { reasonCode?: string } }).response?.reasonCode ===
      "CATALOG_DEPENDENCIES_REQUIRE_INSTALLATION",
  );
  await service.publish(operator, PLATFORM_ORG_ID, "skill", target.id, {
    audience: "organizations",
    targetOrgIds: [consumer.orgId],
  });
  for (const [viewer, visible] of [
    [author, false],
    [consumer, true],
  ] as const) {
    const offers = await service.publicList(viewer, viewer.orgId, {
      kind: "skill",
      limit: 100,
    });
    assert.equal(
      offers.entries.some((row) => row.id === target.id),
      visible,
    );
  }
  await assert.rejects(
    service.publish(operator, PLATFORM_ORG_ID, "agent", pinnedAgent.id, {
      audience: "all",
    }),
    (error: unknown) =>
      (error as { response?: { reasonCode?: string } }).response?.reasonCode ===
      "CATALOG_DEPENDENCIES_REQUIRE_INSTALLATION",
  );
  await assert.rejects(
    service.publish(operator, PLATFORM_ORG_ID, "agent", pinnedAgent.id, {
      audience: "organizations",
      targetOrgIds: [author.orgId],
    }),
  );
  assert.ok(
    (
      await service.publish(
        operator,
        PLATFORM_ORG_ID,
        "agent",
        pinnedAgent.id,
        { audience: "organizations", targetOrgIds: [consumer.orgId] },
      )
    )?.published,
  );
  const enableAgent = {
    kind: "agent" as const,
    id: pinnedAgent.id,
    versionId: pinnedVersion,
    idempotencyKey: randomUUID(),
  };
  const requiredSkill = {
    id: target.id,
    versionId: target.versionId!,
    name: target.name,
  };
  await assert.rejects(
    service.enable(consumer, consumer.orgId, enableAgent),
    (error: unknown) => {
      const response = (
        error as { response: { reasonCode: string; missingSkills: unknown } }
      ).response;
      assert.equal(
        response.reasonCode,
        "CATALOG_DEPENDENCIES_REQUIRE_INSTALLATION",
      );
      assert.deepEqual(response.missingSkills, [requiredSkill]);
      return true;
    },
  );
  assert.equal(
    (
      await service.publicList(consumer, consumer.orgId, {
        kind: "agent",
        limit: 100,
      })
    ).entries.find((entry) => entry.id === pinnedAgent.id)?.tenantEnabled,
    false,
  );
  await service.update(operator, PLATFORM_ORG_ID, "skill", target.id, {
    kind: "skill",
    input: {
      name: target.name,
      stableName: "unused-after-create",
      description: "Newer Skill",
      content: "# Next",
    },
  });
  const newer = await service.publish(
    operator,
    PLATFORM_ORG_ID,
    "skill",
    target.id,
    { audience: "organizations", targetOrgIds: [consumer.orgId] },
  );
  assert.ok(newer?.versionId && newer.versionId !== target.versionId);
  const enableSkill = (versionId: string) =>
    service.enable(consumer, consumer.orgId, {
      kind: "skill",
      id: target.id,
      versionId,
      idempotencyKey: randomUUID(),
    });
  await enableSkill(newer.versionId);
  await assert.rejects(
    service.enable(consumer, consumer.orgId, enableAgent),
    (error: unknown) => {
      assert.deepEqual(
        (error as { response: { missingSkills: unknown } }).response
          .missingSkills,
        [requiredSkill],
      );
      return true;
    },
  );
  await enableSkill(target.versionId!);
  assert.equal(
    (await service.enable(consumer, consumer.orgId, enableAgent)).versionId,
    pinnedVersion,
  );
}
