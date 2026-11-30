import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { materializeArtifact } from "../src/application/artifact/materialize-artifact";
import { toOrgId } from "../src/domain/org-id";
import { PgArtifactRepository } from "../src/infrastructure/artifact/pg-artifact-repository";
import { appConfig } from "../src/infrastructure/db/pg-config";
import { PgDatabase } from "../src/infrastructure/db/pg-database";
import { FsObjectStore } from "../src/infrastructure/storage/fs-object-store";

const env = process.env;
const namespace = /^wsx_([a-f0-9]{20})$/.exec(env.WORKSPACEX_DB ?? "")?.[1];
if (env.CHAT_E2E_W002_LIVE_ROLLOVER !== "1" || !namespace || env.PGHOST !== "127.0.0.1" ||
    env.PGDATABASE !== env.WORKSPACEX_DB || env.COMPOSE_PROJECT_NAME !== `wsx-${namespace}` ||
    env.WORKSPACEX_OBJECT_STORE !== "fs" || !env.WORKSPACEX_OBJECT_ROOT?.startsWith("/tmp/wsx-r105-objects.") ||
    !env.CHAT_E2E_TASK_GATES_RECEIPT_FILE?.startsWith("/tmp/wsx-r105-rollover.")) {
  throw new Error("R105 isolated fixture required");
}

const { currentSource } = JSON.parse(await readFile(env.CHAT_E2E_TASK_GATES_RECEIPT_FILE, "utf8")) as {
  currentSource: { artifactId: string; versionId: string; contentHash: string };
};
const orgId = toOrgId("org-chat-read-e2e");
const projectId = "project-chat-read-e2e-restructure";
const actorId = "user-chat-read-vision-credit-e2e";
const database = new PgDatabase(appConfig());
try {
  const repo = new PgArtifactRepository(database);
  const store = new FsObjectStore(env.WORKSPACEX_OBJECT_ROOT);
  const original = await repo.findVersion(orgId, currentSource.versionId);
  if (original?.artifactId !== currentSource.artifactId || original.contentHash !== currentSource.contentHash ||
      original.pinnedBy !== actorId || original.versionNumber !== 1 ||
      await repo.headVersionNumber(orgId, currentSource.artifactId) !== 1) {
    throw new Error("Expected exact current R105 meeting notes source");
  }
  const revised = await materializeArtifact({ repo, store, ids: { next: () => randomUUID() } }, {
    orgId, projectId, actorId, source: "upload", title: "Updated synthetic notes",
    artifactId: original.artifactId, versionNumber: 2,
    parts: { original: Buffer.from("PROPOSAL D4 | Discuss updated inventory handling.") },
  });
  await writeResult({
    artifactId: revised.artifactId, oldVersionId: original.id, oldSha256: original.contentHash,
    newVersionId: revised.versionId, newSha256: revised.contentHash,
    head: await repo.headVersionNumber(orgId, revised.artifactId),
  });
} finally {
  await database.close();
}

async function writeResult(result: object) {
  await writeFile(`${env.CHAT_E2E_TASK_GATES_RECEIPT_FILE}.rollover`, JSON.stringify(result), { mode: 0o600 });
}
