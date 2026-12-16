import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKUP_FORMAT_VERSION, createBackup, verifyBackup } from "../src/backup";
import { restoreBackup } from "../src/restore";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "wsx-data-protection-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function pathExists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

const BACKUP_DUMP = new Uint8Array([1, 2, 3, 4, 5]);
const COUNTS: Record<string, number> = { organizations: 1, projects: 2, chat_threads: 5 };

async function createSampleBackup(opts?: {
  destRoot?: string;
  dump?: Uint8Array;
  objects?: Record<string, string>;
  now?: Date;
}) {
  const srcObjects = await mkdtemp(join(root, "src-objects-"));
  const files = opts?.objects ?? {
    "shared.txt": "backup-shared-content",
    "nested/backup-only.txt": "backup-only-content",
  };
  for (const [rel, content] of Object.entries(files)) {
    const full = join(srcObjects, rel);
    await mkdir(join(full, ".."), { recursive: true });
    await writeFile(full, content, "utf8");
  }
  return createBackup({
    destRoot: opts?.destRoot ?? join(root, "backups"),
    appVersion: "0.2.0",
    dumpDatabase: async () => opts?.dump ?? BACKUP_DUMP,
    countRows: async (t) => COUNTS[t] ?? null,
    objectsDir: srcObjects,
    now: opts?.now,
  });
}

async function seedExistingWorkspace(): Promise<string> {
  const dataDir = join(root, "workspace-data");
  await mkdir(join(dataDir, "pgdata"), { recursive: true });
  await mkdir(join(dataDir, "objects", "nested"), { recursive: true });
  await writeFile(join(dataDir, "pgdata", "old-db.bin"), "old-database-state", "utf8");
  await writeFile(join(dataDir, "objects", "shared.txt"), "old-shared-content", "utf8");
  await writeFile(join(dataDir, "objects", "old-only.txt"), "old-only-attachment", "utf8");
  await writeFile(join(dataDir, "objects", "nested", "old-nested.txt"), "old-nested-attachment", "utf8");
  return dataDir;
}

describe("WSX-01: restore protects existing objects and rolls back on failure", () => {
  it("moves existing objects aside on success and restores a clean objects directory without old-only bleed-in", async () => {
    const backup = await createSampleBackup({ now: new Date("2026-09-23T10:00:00Z") });
    expect(backup.ok).toBe(true);
    if (!backup.ok) return;

    const dataDir = await seedExistingWorkspace();
    const res = await restoreBackup({
      backupDir: backup.dir,
      dataDir,
      writeDatabase: async (pgDataDir, dump) => {
        await mkdir(pgDataDir, { recursive: true });
        await writeFile(join(pgDataDir, "restored-db.bin"), dump);
      },
      countRows: async (t) => COUNTS[t] ?? null,
      now: new Date("2026-09-23T11:22:33"),
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    // Both pgdata and objects must have been moved aside intact
    expect(res.movedAsideTo).not.toBeNull();
    expect(res.movedObjectsAsideTo).not.toBeNull();
    expect(await readFile(join(res.movedAsideTo!, "old-db.bin"), "utf8")).toBe("old-database-state");
    expect(await readFile(join(res.movedObjectsAsideTo!, "shared.txt"), "utf8")).toBe("old-shared-content");
    expect(await readFile(join(res.movedObjectsAsideTo!, "old-only.txt"), "utf8")).toBe("old-only-attachment");
    expect(await readFile(join(res.movedObjectsAsideTo!, "nested", "old-nested.txt"), "utf8")).toBe("old-nested-attachment");

    // Restored objects must contain ONLY backup attachments — zero old-only bleed-in
    expect(await readFile(join(dataDir, "objects", "shared.txt"), "utf8")).toBe("backup-shared-content");
    expect(await readFile(join(dataDir, "objects", "nested", "backup-only.txt"), "utf8")).toBe("backup-only-content");
    expect(await pathExists(join(dataDir, "objects", "old-only.txt"))).toBe(false);
    expect(await pathExists(join(dataDir, "objects", "nested", "old-nested.txt"))).toBe(false);
  });

  it("rolls back both pgdata and objects intact when row-count verification fails", async () => {
    const backup = await createSampleBackup({ now: new Date("2026-09-23T10:00:00Z") });
    expect(backup.ok).toBe(true);
    if (!backup.ok) return;

    const dataDir = await seedExistingWorkspace();
    const res = await restoreBackup({
      backupDir: backup.dir,
      dataDir,
      writeDatabase: async (pgDataDir, dump) => {
        await mkdir(pgDataDir, { recursive: true });
        await writeFile(join(pgDataDir, "restored-db.bin"), dump);
      },
      countRows: async (t) => (t === "chat_threads" ? 1 : COUNTS[t] ?? null),
      now: new Date("2026-09-23T11:22:33"),
    });

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toContain("chat_threads");
    expect(res.reason).toMatch(/没有被删除/);

    // Original pgdata and objects must be rolled back completely intact
    expect(await readFile(join(dataDir, "pgdata", "old-db.bin"), "utf8")).toBe("old-database-state");
    expect(await pathExists(join(dataDir, "pgdata", "restored-db.bin"))).toBe(false);
    expect(await readFile(join(dataDir, "objects", "shared.txt"), "utf8")).toBe("old-shared-content");
    expect(await readFile(join(dataDir, "objects", "old-only.txt"), "utf8")).toBe("old-only-attachment");
    expect(await readFile(join(dataDir, "objects", "nested", "old-nested.txt"), "utf8")).toBe("old-nested-attachment");
    expect(await pathExists(join(dataDir, "objects", "nested", "backup-only.txt"))).toBe(false);
  });

  it("rolls back both pgdata and objects intact when writeDatabase throws", async () => {
    const backup = await createSampleBackup({ now: new Date("2026-09-23T10:00:00Z") });
    expect(backup.ok).toBe(true);
    if (!backup.ok) return;

    const dataDir = await seedExistingWorkspace();
    const res = await restoreBackup({
      backupDir: backup.dir,
      dataDir,
      writeDatabase: async () => {
        throw new Error("disk full");
      },
      countRows: async (t) => COUNTS[t] ?? null,
      now: new Date("2026-09-23T11:22:33"),
    });

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toContain("disk full");
    expect(await readFile(join(dataDir, "pgdata", "old-db.bin"), "utf8")).toBe("old-database-state");
    expect(await readFile(join(dataDir, "objects", "shared.txt"), "utf8")).toBe("old-shared-content");
    expect(await readFile(join(dataDir, "objects", "old-only.txt"), "utf8")).toBe("old-only-attachment");
  });

  it("assigns collision-safe moved-aside directories on same-second repeated restores", async () => {
    const backup = await createSampleBackup({ now: new Date("2026-09-23T10:00:00Z") });
    expect(backup.ok).toBe(true);
    if (!backup.ok) return;

    const dataDir = await seedExistingWorkspace();
    const sameNow = new Date("2026-09-23T11:22:33");

    const r1 = await restoreBackup({
      backupDir: backup.dir,
      dataDir,
      writeDatabase: async (pgDataDir, dump) => {
        await mkdir(pgDataDir, { recursive: true });
        await writeFile(join(pgDataDir, "restored-v1.bin"), dump);
      },
      countRows: async (t) => COUNTS[t] ?? null,
      now: sameNow,
    });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;

    const r2 = await restoreBackup({
      backupDir: backup.dir,
      dataDir,
      writeDatabase: async (pgDataDir, dump) => {
        await mkdir(pgDataDir, { recursive: true });
        await writeFile(join(pgDataDir, "restored-v2.bin"), dump);
      },
      countRows: async (t) => COUNTS[t] ?? null,
      now: sameNow,
    });
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;

    expect(r1.movedAsideTo).not.toBe(r2.movedAsideTo);
    expect(r1.movedObjectsAsideTo).not.toBe(r2.movedObjectsAsideTo);
    expect(await readFile(join(r1.movedObjectsAsideTo!, "old-only.txt"), "utf8")).toBe("old-only-attachment");
    expect(await readFile(join(r2.movedObjectsAsideTo!, "shared.txt"), "utf8")).toBe("backup-shared-content");
  });
});

describe("WSX-02: same-second backups never collide or overwrite", () => {
  it("creates distinct directories and preserves the first backup when called twice with identical fixed now", async () => {
    const destRoot = join(root, "same-fixed-now");
    const fixedNow = new Date("2026-09-23T10:11:12Z");

    const first = await createSampleBackup({
      destRoot,
      dump: new Uint8Array([11, 11, 11]),
      objects: { "file.txt": "first-backup-payload" },
      now: fixedNow,
    });
    const second = await createSampleBackup({
      destRoot,
      dump: new Uint8Array([22, 22, 22, 22]),
      objects: { "file.txt": "second-backup-payload" },
      now: fixedNow,
    });

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;

    expect(first.dir).not.toBe(second.dir);
    expect(await readFile(join(first.dir, "objects", "file.txt"), "utf8")).toBe("first-backup-payload");
    expect(await readFile(join(second.dir, "objects", "file.txt"), "utf8")).toBe("second-backup-payload");
    expect(await readFile(join(first.dir, "database.tar.gz"))).toEqual(Buffer.from([11, 11, 11]));
    expect(await readFile(join(second.dir, "database.tar.gz"))).toEqual(Buffer.from([22, 22, 22, 22]));
    expect((await verifyBackup(first.dir)).ok).toBe(true);
    expect((await verifyBackup(second.dir)).ok).toBe(true);
  });

  it("creates distinct directories on back-to-back calls with real wall clock", async () => {
    const destRoot = join(root, "same-real-clock");

    const first = await createSampleBackup({
      destRoot,
      dump: new Uint8Array([33, 33]),
      objects: { "doc.txt": "real-clock-1" },
    });
    const second = await createSampleBackup({
      destRoot,
      dump: new Uint8Array([44, 44, 44]),
      objects: { "doc.txt": "real-clock-2" },
    });

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;

    expect(first.dir).not.toBe(second.dir);
    expect((await readdir(destRoot)).length).toBe(2);
    expect(await readFile(join(first.dir, "objects", "doc.txt"), "utf8")).toBe("real-clock-1");
    expect(await readFile(join(second.dir, "objects", "doc.txt"), "utf8")).toBe("real-clock-2");
    expect((await verifyBackup(first.dir)).ok).toBe(true);
    expect((await verifyBackup(second.dir)).ok).toBe(true);
  });
});

describe("WSX-03: unlisted attachments are rejected and never restored", () => {
  it("rejects extra unlisted file dropped into backupDir/objects and never copies it into dataDir/objects", async () => {
    const backup = await createSampleBackup({ now: new Date("2026-09-23T10:00:00Z") });
    expect(backup.ok).toBe(true);
    if (!backup.ok) return;

    await writeFile(join(backup.dir, "objects", "sneaky.txt"), "unlisted-payload", "utf8");

    const verification = await verifyBackup(backup.dir);
    expect(verification.ok).toBe(false);
    if (!verification.ok) {
      expect(verification.reason).toContain("objects/sneaky.txt");
    }

    const dataDir = await seedExistingWorkspace();
    const restored = await restoreBackup({
      backupDir: backup.dir,
      dataDir,
      writeDatabase: async (pgDataDir, dump) => {
        await mkdir(pgDataDir, { recursive: true });
        await writeFile(join(pgDataDir, "restored.bin"), dump);
      },
      countRows: async (t) => COUNTS[t] ?? null,
    });

    expect(restored.ok).toBe(false);
    expect(await pathExists(join(dataDir, "objects", "sneaky.txt"))).toBe(false);
    // Existing data must remain untouched
    expect(await readFile(join(dataDir, "pgdata", "old-db.bin"), "utf8")).toBe("old-database-state");
    expect(await readFile(join(dataDir, "objects", "shared.txt"), "utf8")).toBe("old-shared-content");
  });

  it("rejects unlisted symlink dropped into backupDir/objects", async () => {
    const backup = await createSampleBackup({ now: new Date("2026-09-23T10:00:00Z") });
    expect(backup.ok).toBe(true);
    if (!backup.ok) return;

    const outsideSecret = join(root, "outside-secret.txt");
    await writeFile(outsideSecret, "secret-data", "utf8");
    await symlink(outsideSecret, join(backup.dir, "objects", "escape-link.txt"));

    const verification = await verifyBackup(backup.dir);
    expect(verification.ok).toBe(false);
    if (!verification.ok) {
      expect(verification.reason).toContain("objects/escape-link.txt");
    }
  });
});

describe("WSX-04: corrupt manifests return { ok: false, reason } without throwing", () => {
  const validSha = "a".repeat(64);
  const corruptManifestCases: Array<{ name: string; raw: string }> = [
    { name: "null", raw: "null" },
    { name: "array", raw: "[]" },
    { name: "string primitive", raw: JSON.stringify("str") },
    { name: "number primitive", raw: "42" },
    { name: "empty object", raw: "{}" },
    { name: "malformed JSON", raw: "{broken" },
    {
      name: "entries containing null",
      raw: JSON.stringify({ formatVersion: BACKUP_FORMAT_VERSION, entries: [null], rowCounts: {} }),
    },
    {
      name: "entry with parent traversal path",
      raw: JSON.stringify({
        formatVersion: BACKUP_FORMAT_VERSION,
        entries: [{ path: "../evil", bytes: 1, sha256: validSha }],
        rowCounts: {},
      }),
    },
    {
      name: "entry with absolute path",
      raw: JSON.stringify({
        formatVersion: BACKUP_FORMAT_VERSION,
        entries: [{ path: "/etc/passwd", bytes: 1, sha256: validSha }],
        rowCounts: {},
      }),
    },
    {
      name: "entry with backslash traversal",
      raw: JSON.stringify({
        formatVersion: BACKUP_FORMAT_VERSION,
        entries: [{ path: "objects\\..\\evil", bytes: 1, sha256: validSha }],
        rowCounts: {},
      }),
    },
    {
      name: "entry with negative bytes",
      raw: JSON.stringify({
        formatVersion: BACKUP_FORMAT_VERSION,
        entries: [{ path: "database.tar.gz", bytes: -1, sha256: validSha }],
        rowCounts: {},
      }),
    },
    {
      name: "entry with non-hex sha256",
      raw: JSON.stringify({
        formatVersion: BACKUP_FORMAT_VERSION,
        entries: [{ path: "database.tar.gz", bytes: 4, sha256: "not-a-valid-sha" }],
        rowCounts: {},
      }),
    },
    {
      name: "rowCounts is null",
      raw: JSON.stringify({
        formatVersion: BACKUP_FORMAT_VERSION,
        entries: [{ path: "database.tar.gz", bytes: 4, sha256: validSha }],
        rowCounts: null,
      }),
    },
    {
      name: "rowCounts contains negative value",
      raw: JSON.stringify({
        formatVersion: BACKUP_FORMAT_VERSION,
        entries: [{ path: "database.tar.gz", bytes: 4, sha256: validSha }],
        rowCounts: { chat_threads: -3 },
      }),
    },
  ];

  for (const tc of corruptManifestCases) {
    it(`handles corrupt manifest (${tc.name}) cleanly in verifyBackup and restoreBackup`, async () => {
      const badDir = await mkdtemp(join(root, "corrupt-"));
      await writeFile(join(badDir, "manifest.json"), tc.raw, "utf8");

      const v = await verifyBackup(badDir);
      expect(v.ok).toBe(false);
      if (!v.ok) {
        expect(typeof v.reason).toBe("string");
        expect(v.reason.length).toBeGreaterThan(0);
      }

      const dataDir = join(root, `target-${Math.random().toString(36).slice(2)}`);
      const r = await restoreBackup({
        backupDir: badDir,
        dataDir,
        writeDatabase: async () => {
          throw new Error("should not be called");
        },
        countRows: async () => null,
      });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(typeof r.reason).toBe("string");
        expect(r.reason.length).toBeGreaterThan(0);
      }
    });
  }
});
