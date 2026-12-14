import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { StreamableFile } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addOrgMember,
  addProjectMember,
  ensureDatabase,
  migrateOnce,
  resetOrgs,
  seedOrg,
} from "../support/db";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { PgArtifactRepository } from "../../src/infrastructure/artifact/pg-artifact-repository";
import { PgDownloadGrantRepository } from "../../src/infrastructure/files/pg-download-grant-repository";
import { PgIdentityRepository } from "../../src/infrastructure/identity/pg-identity-repository";
import { PgProvenanceRepository } from "../../src/infrastructure/provenance/pg-provenance-repository";
import { IsolatedDownloadUrlBuilder } from "../../src/infrastructure/files/isolated-download-url-builder";
import { ObjectStoreHeadProbe } from "../../src/infrastructure/files/object-store-head-probe";
import { ObjectStoreIntegrityChecker } from "../../src/infrastructure/files/object-store-integrity-checker";
import { FsObjectStore } from "../../src/infrastructure/storage/fs-object-store";
import { resolveObjectPath } from "../../src/infrastructure/storage/object-store-path";
import { materializeArtifact } from "../../src/application/artifact/materialize-artifact";
import { materializeSource } from "../../src/application/files/materialize-source";
import {
  FilesDeliveryError,
  issueDownloadUrl,
  redeemDownloadUrl,
  type DeliveryDeps,
} from "../../src/application/files/deliver-artifact";
import type {
  ConsumedDownloadGrant,
  DownloadGrantRepository,
  NewDownloadGrant,
} from "../../src/application/files/download-ports";
import { guard } from "../../src/application/security/permission-filter";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { FilesDeliveryController } from "../../src/interface/controllers/files-delivery.controller";
import { hashDownloadToken } from "../../src/domain/files/download-grant";
import { toOrgId } from "../../src/domain/org-id";
import type { Principal } from "../../src/domain/principal";

const ORG = "org-m3-mat-integrity";
const PROJECT = "proj-m3-mat-integrity";
const USER = "u-m3-fac";

class SeqIds {
  private n = 0;
  next(prefix = "id"): string {
    return `${prefix}-${randomUUID().slice(0, 8)}-${++this.n}`;
  }
}

let db: PgDatabase;
let root: string;
let store: FsObjectStore;
let artifacts: PgArtifactRepository;
let depsWithFileObjects: DeliveryDeps;
let depsWithoutFileObjects: DeliveryDeps;
let controller: FilesDeliveryController;

const tokenOf = (url: string): string => decodeURIComponent(url.split("/").pop()!);

async function readStreamableBytes(res: StreamableFile): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of res.getStream()) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

beforeAll(async () => {
  ensureDatabase();
  await migrateOnce();
  await resetOrgs(ORG);

  const fixture = await seedOrg({ orgId: ORG, projectId: PROJECT, teamNames: ["energy"] });
  await addOrgMember(ORG, USER, "consultant", fixture.teams.energy!);
  await addProjectMember(ORG, PROJECT, USER, "facilitator", null, true);

  root = await mkdtemp(join(tmpdir(), "wsx-m3-integrity-"));
  store = new FsObjectStore(root);
  db = new PgDatabase(appConfig());
  artifacts = new PgArtifactRepository(db);

  const repo = new PgIdentityRepository(db);
  const grants = new PgDownloadGrantRepository(db);
  const urls = new IsolatedDownloadUrlBuilder();
  const provenance = new PgProvenanceRepository(db);
  const probe = new ObjectStoreHeadProbe(store);
  const integrity = new ObjectStoreIntegrityChecker(store);
  const ids = new SeqIds();
  const idFactory = new SeqIds();

  depsWithFileObjects = {
    repo,
    ids,
    grants,
    objectStore: probe,
    fileObjects: store,
    integrity,
    urls,
    provenance,
    idFactory,
    now: () => new Date(),
  };

  depsWithoutFileObjects = {
    ...depsWithFileObjects,
    fileObjects: undefined,
  };

  controller = new FilesDeliveryController(
    grants,
    urls,
    probe,
    integrity,
    repo,
    ids,
    idFactory,
    provenance,
    undefined,
    undefined,
    store,
  );
});

afterAll(async () => {
  await db?.close();
  await resetOrgs(ORG);
  if (root) await rm(root, { recursive: true, force: true }).catch(() => undefined);
});

describe("#7160 materialized source integrity & file download bytes", () => {
  it("single-part materialized conversation (versionContentHash) issues download URL and streams bytes via StreamableFile", async () => {
    const msgBytes = new TextEncoder().encode('{"role":"user","content":"hello m3"}\n');
    const mat = await materializeSource(
      { store, repo: artifacts, ids: new SeqIds() },
      {
        orgId: toOrgId(ORG),
        projectId: PROJECT,
        sourceType: "conversation",
        sourceRef: "conv-1",
        actorId: USER,
        parts: { "messages.jsonl": msgBytes },
      },
    );

    const issued = await issueDownloadUrl(depsWithFileObjects, {
      userId: USER,
      orgId: toOrgId(ORG),
      versionId: mat.versionId,
      purpose: "download",
    });
    expect(issued.oneTime).toBe(true);

    const principal: Principal = { userId: USER, orgId: toOrgId(ORG) };
    const response = await controller.redeem(principal, tokenOf(issued.url));
    expect(response).toBeInstanceOf(StreamableFile);
    const downloaded = await readStreamableBytes(response as StreamableFile);
    expect(new Uint8Array(downloaded)).toEqual(msgBytes);
  });

  it("preserves legacy JSON RedeemResponse when fileObjects byte reader is not wired", async () => {
    const uploadBytes = new TextEncoder().encode("upload original bytes");
    const mat = await materializeArtifact(
      { store, repo: artifacts, ids: new SeqIds() },
      {
        orgId: toOrgId(ORG),
        projectId: PROJECT,
        source: "upload",
        title: "legacy-unit-compat.txt",
        actorId: USER,
        parts: { original: uploadBytes },
      },
    );

    const issued = await issueDownloadUrl(depsWithoutFileObjects, {
      userId: USER,
      orgId: toOrgId(ORG),
      versionId: mat.versionId,
      purpose: "download",
    });
    const redeemed = await redeemDownloadUrl(depsWithoutFileObjects, {
      userId: USER,
      orgId: toOrgId(ORG),
      tokenHash: hashDownloadToken(tokenOf(issued.url)),
    });
    expect(redeemed.bytes).toBeUndefined();
    expect(redeemed.versionId).toBe(mat.versionId);
  });

  it("multi-part MATERIALIZATION_PLAN (survey) verifies all parts and rejects missing or tampered schema.json with 422 + audit", async () => {
    const mat = await materializeArtifact(
      { store, repo: artifacts, ids: new SeqIds() },
      {
        orgId: toOrgId(ORG),
        projectId: PROJECT,
        source: "survey",
        title: "survey-m3",
        actorId: USER,
        parts: {
          "responses.csv": new TextEncoder().encode("id,q1\n1,yes\n"),
          "schema.json": new TextEncoder().encode('{"questions":["q1"]}'),
        },
      },
    );

    // Valid multi-part passes issueDownloadUrl & streams primary bytes
    const ok = await issueDownloadUrl(depsWithFileObjects, {
      userId: USER,
      orgId: toOrgId(ORG),
      versionId: mat.versionId,
      purpose: "download",
    });
    const principal: Principal = { userId: USER, orgId: toOrgId(ORG) };
    const streamed = await controller.redeem(principal, tokenOf(ok.url));
    expect(streamed).toBeInstanceOf(StreamableFile);

    // Tamper second part (schema.json)
    const schemaKey = mat.materializedKeys[1]!;
    await writeFile(resolveObjectPath(root, schemaKey), new TextEncoder().encode('{"questions":["tampered"]}'));

    await expect(
      issueDownloadUrl(depsWithFileObjects, {
        userId: USER,
        orgId: toOrgId(ORG),
        versionId: mat.versionId,
        purpose: "download",
      }),
    ).rejects.toMatchObject({ reasonCode: "INTEGRITY_CHECK_FAILED" });

    // Remove second part completely -> object-missing -> INTEGRITY_CHECK_FAILED
    await rm(resolveObjectPath(root, schemaKey));
    await expect(
      issueDownloadUrl(depsWithFileObjects, {
        userId: USER,
        orgId: toOrgId(ORG),
        versionId: mat.versionId,
        purpose: "download",
      }),
    ).rejects.toMatchObject({ reasonCode: "INTEGRITY_CHECK_FAILED" });

    const audit = await new PgProvenanceRepository(db).query(toOrgId(ORG), {
      targetKind: "artifact-version",
      targetId: mat.versionId,
      limit: 10,
    });
    expect(audit.events.some((e) => e.type === "integrity-check-failed")).toBe(true);
  });

  it("multi-part SEVEN_SOURCE_FILE_PLAN (canvas & workshop) verifies required & optional parts and rejects tampered optional part", async () => {
    // 1. Canvas (SEVEN_SOURCE_FILE_PLAN: diagram.mermaid.md + layout-snapshot.json)
    const canvas = await materializeSource(
      { store, repo: artifacts, ids: new SeqIds() },
      {
        orgId: toOrgId(ORG),
        projectId: PROJECT,
        sourceType: "canvas",
        sourceRef: "canvas-1",
        actorId: USER,
        parts: {
          "diagram.mermaid.md": new TextEncoder().encode("graph TD\nA-->B\n"),
          "layout-snapshot.json": new TextEncoder().encode('{"nodes":[]}'),
        },
      },
    );
    const canvasUrl = await issueDownloadUrl(depsWithFileObjects, {
      userId: USER,
      orgId: toOrgId(ORG),
      versionId: canvas.versionId,
      purpose: "download",
    });
    expect(canvasUrl.oneTime).toBe(true);

    // 2. Workshop with optional whiteboard.jpg materialized
    const workshop = await materializeSource(
      { store, repo: artifacts, ids: new SeqIds() },
      {
        orgId: toOrgId(ORG),
        projectId: PROJECT,
        sourceType: "workshop",
        sourceRef: "ws-1",
        actorId: USER,
        parts: {
          "transcript.jsonl": new TextEncoder().encode('{"text":"workshop"}\n'),
          "whiteboard.jpg": new TextEncoder().encode("fake-jpeg-bytes"),
        },
      },
    );
    const wsOk = await issueDownloadUrl(depsWithFileObjects, {
      userId: USER,
      orgId: toOrgId(ORG),
      versionId: workshop.versionId,
      purpose: "download",
    });
    expect(wsOk.oneTime).toBe(true);

    // Tamper optional part whiteboard.jpg -> 422 INTEGRITY_CHECK_FAILED
    const wbKey = workshop.materializedKeys[1]!;
    await writeFile(resolveObjectPath(root, wbKey), new TextEncoder().encode("corrupted-jpeg"));
    await expect(
      issueDownloadUrl(depsWithFileObjects, {
        userId: USER,
        orgId: toOrgId(ORG),
        versionId: workshop.versionId,
        purpose: "download",
      }),
    ).rejects.toMatchObject({ reasonCode: "INTEGRITY_CHECK_FAILED" });

    // Delete materialized optional part whiteboard.jpg -> 422 INTEGRITY_CHECK_FAILED (because its hash was part of contentHash)
    await rm(resolveObjectPath(root, wbKey));
    await expect(
      issueDownloadUrl(depsWithFileObjects, {
        userId: USER,
        orgId: toOrgId(ORG),
        versionId: workshop.versionId,
        purpose: "download",
      }),
    ).rejects.toMatchObject({ reasonCode: "INTEGRITY_CHECK_FAILED" });
  });

  it("interview without optional audio.webm succeeds; tampering between issue and redeem rejects 422 and preserves token", async () => {
    const interview = await materializeArtifact(
      { store, repo: artifacts, ids: new SeqIds() },
      {
        orgId: toOrgId(ORG),
        projectId: PROJECT,
        source: "interview",
        title: "interview-no-audio",
        actorId: USER,
        parts: {
          "transcript.jsonl": new TextEncoder().encode('{"speaker":"A","text":"hi"}\n'),
          "notes.md": new TextEncoder().encode("# Notes\n"),
        },
      },
    );

    const issued = await issueDownloadUrl(depsWithFileObjects, {
      userId: USER,
      orgId: toOrgId(ORG),
      versionId: interview.versionId,
      purpose: "download",
    });

    // Tamper notes.md AFTER issuance, BEFORE redemption
    const notesKey = interview.materializedKeys[1]!;
    const originalNotes = new TextEncoder().encode("# Notes\n");
    await writeFile(resolveObjectPath(root, notesKey), new TextEncoder().encode("# Tampered\n"));

    await expect(
      redeemDownloadUrl(depsWithFileObjects, {
        userId: USER,
        orgId: toOrgId(ORG),
        tokenHash: hashDownloadToken(tokenOf(issued.url)),
      }),
    ).rejects.toThrowError(FilesDeliveryError);

    // Restore notes.md -> token was rolled back, so redemption now succeeds!
    await writeFile(resolveObjectPath(root, notesKey), originalNotes);
    const redeemed = await redeemDownloadUrl(depsWithFileObjects, {
      userId: USER,
      orgId: toOrgId(ORG),
      tokenHash: hashDownloadToken(tokenOf(issued.url)),
    });
    expect(redeemed.bytes).toEqual(new TextEncoder().encode('{"speaker":"A","text":"hi"}\n'));
  });

  it("delivers legitimate 0-byte file objects when version.sizeBytes === 0 without false INTEGRITY_CHECK_FAILED", async () => {
    const emptyBytes = new Uint8Array(0);
    const emptyKey = `${ORG}/artifacts/art-zero/v1/content.md`;
    await store.putOnce(emptyKey, emptyBytes, "text/markdown");

    const issuedGrants = new Map<string, NewDownloadGrant>();
    const zeroGrants: DownloadGrantRepository = {
      async findVisibleVersion() {
        return {
          artifactId: "art-zero",
          projectId: PROJECT,
          version: guard(
            { kind: "artifact", id: "art-zero" },
            {
              versionId: "ver-zero",
              artifactId: "art-zero",
              projectId: PROJECT,
              source: "ai-generated",
              synthesized: true,
              objectKey: emptyKey,
              mime: "text/markdown",
              sizeBytes: 0,
              contentHash: versionContentHash([computeContentHash(emptyBytes)]),
              ingestionStatus: "READY",
            },
          ),
        };
      },
      async issue(grant) {
        issuedGrants.set(grant.tokenHash, grant);
      },
      async consume(input, onConsumed) {
        const stored = issuedGrants.get(input.tokenHash);
        if (!stored || stored.principalUserId !== input.principalUserId || stored.orgId !== input.orgId) {
          return { failure: "not-found" };
        }
        const consumed: ConsumedDownloadGrant = {
          sourceKind: stored.sourceKind,
          id: stored.id,
          artifactId: stored.artifactId,
          versionId: stored.versionId,
          objectKey: stored.objectKey,
          permissionDecisionId: stored.permissionDecisionId,
          purpose: stored.purpose,
          consumedAt: new Date().toISOString(),
        };
        await onConsumed({ query: async () => ({ rows: [] }) }, consumed);
        return { grant: consumed };
      },
    };

    const zeroDeps: DeliveryDeps = {
      ...depsWithFileObjects,
      grants: zeroGrants,
      provenance: {
        append: async () => "prov-zero",
        appendWithin: async () => "prov-zero",
      },
    };

    const issued = await issueDownloadUrl(zeroDeps, {
      userId: USER,
      orgId: toOrgId(ORG),
      versionId: "ver-zero",
      purpose: "download",
    });

    const zeroController = new FilesDeliveryController(
      zeroGrants,
      depsWithFileObjects.urls,
      depsWithFileObjects.objectStore,
      depsWithFileObjects.integrity,
      depsWithFileObjects.repo,
      depsWithFileObjects.ids,
      depsWithFileObjects.idFactory,
      zeroDeps.provenance,
      undefined,
      undefined,
      store,
    );
    const principal: Principal = { userId: USER, orgId: toOrgId(ORG) };
    const streamed = await zeroController.redeem(principal, tokenOf(issued.url));
    expect(streamed).toBeInstanceOf(StreamableFile);
    const downloaded = await readStreamableBytes(streamed as StreamableFile);
    expect(downloaded.byteLength).toBe(0);
  });
});
