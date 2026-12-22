import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runBackfillStandardSkillPacks } from "../../scripts/backfill-standard-skill-packs";
import { PLATFORM_ORG_ID } from "../../src/domain/org-id";

const cli = vi.hoisted(() => ({
  pack: { packId: "standard-methods", packVersion: "1.2.3" },
  other: { packId: "other", packVersion: "2.0.0" },
  appConfig: vi.fn(() => ({ user: "app" })),
  migrationConfig: vi.fn(() => ({ user: "owner" })),
  connect: vi.fn(),
  close: vi.fn(),
  begin: vi.fn(),
  lock: vi.fn(),
  commit: vi.fn(),
  rollback: vi.fn(),
  seed: vi.fn(),
  check: vi.fn(),
}));
vi.mock("../../src/infrastructure/db/pg-config", () => cli);
vi.mock("../../src/infrastructure/db/pg-database", () => ({
  PgDatabase: class {
    constructor(config: unknown) { cli.connect(config); }
    close = cli.close;
    async withTenant(org: string, fn: (session: { query: typeof cli.lock }) => Promise<void>) {
      cli.begin(org);
      try {
        await fn({ query: cli.lock });
        cli.commit();
      } catch (error) {
        cli.rollback();
        throw error;
      }
    }
  },
}));
vi.mock("../../src/infrastructure/skill/ensure-platform-skill-catalog", () => ({
  SERVICE_ACTOR_ID: "service",
}));
vi.mock("../../src/infrastructure/skill/ensure-standard-skill-packs", () => ({
  enabledPlatformSkillPacks: () => [cli.other, cli.pack],
  ensureStandardSkillPacksSeeded: cli.seed,
}));
vi.mock("../../src/infrastructure/skill/standard-skill-pack-health", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/infrastructure/skill/standard-skill-pack-health")>(),
  checkStandardSkillPack: cli.check,
}));

const run = runBackfillStandardSkillPacks;
const target = ["--pack", cli.pack.packId];
const secret = "postgres://secret@example.invalid";
const missing = { ok: false, code: "IMPORT_MISSING", missing: [secret] };
describe("backfill-standard-skill-packs CLI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    cli.seed.mockResolvedValue([{ ...cli.pack, ok: true, created: true }]);
    cli.check.mockResolvedValue({ ok: true, code: "OK", missing: [] });
  });
  afterEach(() => {
    const logs = inspect([...vi.mocked(console.error).mock.calls, ...vi.mocked(console.log).mock.calls]);
    vi.restoreAllMocks();
    expect(logs).not.toContain(secret);
  });

  it("keeps the zero-argument local owner bootstrap", async () => {
    expect(await run([])).toBe(0);
    expect(cli.connect).toHaveBeenCalledWith({ user: "owner" });
    expect(cli.seed).toHaveBeenCalledWith(expect.anything(), "service");
    expect(cli.check).not.toHaveBeenCalled();
    expect(cli.close).toHaveBeenCalledTimes(1);
  });

  it.each([
    [""], [" "], ["--"], ["--check"], ["--apply"], ["--pack"], target,
    ["--pack", "", "--apply"], ["--pack", " ", "--check"], ["--pack", "disabled", "--apply"],
    ["--pack", "standard", "--apply"], ["--pack", "standard-methods@1.2.3", "--check"],
    ["--pack", secret, "--check"], [...target, "--unknown"], [...target, "--apply", "--check"],
    [...target, "--apply", "--apply"], [...target, ...target, "--apply"], [...target, "--apply", ""],
  ].map(args => ({ args })))("rejects $args before opening a pool", async ({ args }) => {
    expect(await run(args)).toBe(2);
    expect(cli.connect).not.toHaveBeenCalled();
    expect(cli.seed).not.toHaveBeenCalled();
    expect(cli.check).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(expect.not.stringContaining(secret));
  });

  it("checks only the exact enabled pack using app credentials and never seeds", async () => {
    expect(await run([...target, "--check"])).toBe(0);
    expect(cli.connect).toHaveBeenCalledWith({ user: "app" });
    expect(cli.migrationConfig).not.toHaveBeenCalled();
    expect(cli.seed).not.toHaveBeenCalled();
    expect(cli.check).toHaveBeenCalledWith(expect.anything(), cli.pack);
    expect(cli.begin).not.toHaveBeenCalled();
    expect(cli.close).toHaveBeenCalledTimes(1);
  });

  it.each([
    "IMPORT_MISSING", "IMPORT_FAILED", "UNMANAGED", "PUBLICATION_MISSING",
  ])("repairs %s only for the selected release and checks it again before committing", async (code) => {
    cli.check.mockResolvedValueOnce({ ...missing, code });
    cli.seed.mockResolvedValueOnce([{ ...cli.other, ok: true, created: false }]);
    expect(await run(["--apply", "--pack", cli.other.packId])).toBe(0);
    expect(cli.connect).toHaveBeenCalledWith({ user: "app" });
    expect(cli.begin).toHaveBeenCalledWith(PLATFORM_ORG_ID);
    expect(cli.begin).toHaveBeenCalledTimes(1);
    expect(cli.lock).toHaveBeenCalledWith(expect.stringContaining("pg_advisory_xact_lock"), [PLATFORM_ORG_ID]);
    expect(cli.lock.mock.invocationCallOrder[0]).toBeLessThan(cli.check.mock.invocationCallOrder[0]!);
    expect(cli.seed).toHaveBeenCalledTimes(1);
    expect(cli.seed).toHaveBeenCalledWith(expect.anything(), "service", [cli.other]);
    expect(cli.check).toHaveBeenCalledTimes(2);
    expect(cli.check).toHaveBeenNthCalledWith(1, cli.seed.mock.calls[0]?.[0], cli.other);
    expect(cli.check).toHaveBeenNthCalledWith(2, cli.seed.mock.calls[0]?.[0], cli.other);
    expect(cli.seed.mock.invocationCallOrder[0]).toBeGreaterThan(cli.check.mock.invocationCallOrder[0]!);
    expect(cli.seed.mock.invocationCallOrder[0]).toBeLessThan(cli.check.mock.invocationCallOrder[1]!);
    expect(cli.commit.mock.invocationCallOrder[0]).toBeGreaterThan(cli.check.mock.invocationCallOrder[1]!);
    expect(cli.close).toHaveBeenCalledTimes(1);
  });

  it("rolls back an incidental retirement outside the selected manifest", async () => {
    cli.check.mockResolvedValueOnce(missing);
    cli.seed.mockResolvedValueOnce([{ ...cli.pack, ok: true, retiredSkillIds: ["other"] }]);
    expect(await run([...target, "--apply"])).toBe(1);
    expect(cli.rollback).toHaveBeenCalledOnce();
    expect(cli.commit).not.toHaveBeenCalled();
  });

  it("does not write to a healthy catalog on --apply", async () => {
    expect(await run([...target, "--apply"])).toBe(0);
    expect(cli.check).toHaveBeenCalledTimes(1);
    expect(cli.seed).not.toHaveBeenCalled();
  });

  it.each([
    "ADMIN_VERSION", "SKILL_DISABLED", "RESTRICTED_AUDIENCE", "UNPUBLISHED", "IMPORT_PENDING",
    "RECEIPT_INVALID", "READ_FAILED", "CONTENT_MISMATCH", "PUBLICATION_UNCONFIRMED", "UNKNOWN",
  ])("refuses to write when preflight reports %s", async (code) => {
    cli.check.mockResolvedValueOnce({ ...missing, code });
    expect(await run([...target, "--apply"])).toBe(1);
    expect(cli.check).toHaveBeenCalledTimes(1);
    expect(cli.seed).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining(code));
    expect(cli.close).toHaveBeenCalledTimes(1);
  });

  it.each(["--apply", "--check"])("fails %s on missing catalog or receipt", async (mode) => {
    cli.check.mockResolvedValue(missing);
    expect(await run([...target, mode])).toBe(1);
    expect(cli.seed).toHaveBeenCalledTimes(mode === "--apply" ? 1 : 0);
    expect(cli.rollback).toHaveBeenCalledTimes(mode === "--apply" ? 1 : 0);
    expect(cli.commit).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining(missing.code));
    expect(cli.close).toHaveBeenCalledTimes(1);
  });

  it("does not silently treat an empty seed result as a repair", async () => {
    cli.check.mockResolvedValueOnce(missing);
    cli.seed.mockResolvedValueOnce([]);
    expect(await run([...target, "--apply"])).toBe(1);
    expect(cli.rollback).toHaveBeenCalledTimes(1);
    expect(cli.close).toHaveBeenCalledTimes(1);
  });

  it.each([{ args: [] }, { args: [...target, "--apply"] }])("redacts import failures for $args", async ({ args }) => {
    if (args.length) cli.check.mockResolvedValueOnce(missing);
    cli.seed.mockResolvedValueOnce([{ ...cli.pack, ok: false, error: new Error(secret) }]);
    expect(await run(args)).toBe(1);
    expect(console.error).toHaveBeenCalled();
    expect(cli.rollback).toHaveBeenCalledTimes(args.length ? 1 : 0);
    expect(cli.close).toHaveBeenCalledTimes(1);
  });

  it("fails closed on invalid app configuration without falling back to the owner", async () => {
    cli.appConfig.mockImplementationOnce(() => { throw new Error(secret); });
    expect(await run([...target, "--apply"])).toBe(1);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("invalid_db_config"));
    expect(cli.connect).not.toHaveBeenCalled();
    expect(cli.migrationConfig).not.toHaveBeenCalled();
    expect(cli.seed).not.toHaveBeenCalled();
  });

  it("closes the pool and redacts thrown errors", async () => {
    cli.check.mockRejectedValueOnce(new Error(secret));
    expect(await run([...target, "--check"])).toBe(1);
    expect(cli.close).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith(expect.not.stringContaining(secret));
  });
});
