import { afterEach, expect, it, vi } from "vitest";

const available = vi.hoisted(() => vi.fn());
vi.mock("node:os", async (load) => ({
  ...await load<typeof import("node:os")>(),
  availableParallelism: available,
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("isolates webpack compilation in regular builds with all checks enabled", async () => {
  vi.stubEnv("WORKSPACEX_RELEASE_BUILD", "0");
  vi.stubEnv("WORKSPACEX_DESKTOP_WEB_BUILD", "0");
  // @ts-expect-error Next loads this configuration as executable ESM.
  const { default: config } = await import("../next.config.mjs");
  expect(config.experimental.webpackBuildWorker).toBe(true);
  expect(config.typescript?.ignoreBuildErrors).not.toBe(true);
  expect(config.eslint.ignoreDuringBuilds).not.toBe(true);
});

it.each([
  { cores: 1, desktop: false, workers: 1 },
  { cores: 8, desktop: false, workers: 2 },
  { cores: 8, desktop: true, workers: 1 },
])("uses $workers page workers on $cores cores (desktop=$desktop)", async ({ cores, desktop, workers }) => {
  available.mockReturnValue(cores);
  vi.stubEnv("WORKSPACEX_RELEASE_BUILD", desktop ? "0" : "1");
  vi.stubEnv("WORKSPACEX_DESKTOP_WEB_BUILD", desktop ? "1" : "0");
  vi.stubEnv("WORKSPACEX_DESKTOP_SKIP_TYPECHECK", "0");
  // @ts-expect-error Next loads this configuration as executable ESM.
  const { default: config } = await import("../next.config.mjs");
  expect(config.experimental).toMatchObject({
    cpus: workers,
    parallelServerCompiles: false,
    parallelServerBuildTraces: false,
  });
  expect(config.typescript.ignoreBuildErrors).not.toBe(true);
  expect(config.eslint.ignoreDuringBuilds).not.toBe(true);
});

it.each([
  { release: true, desktop: false, distDir: ".next", enabled: true },
  { release: false, desktop: false, distDir: ".next", enabled: false },
  { release: true, desktop: true, distDir: ".next", enabled: false },
  { release: true, desktop: false, distDir: ".next-e2e", enabled: false },
])("limits the concurrent check to the release client ($release, $desktop, $distDir)", async ({ release, desktop, distDir, enabled }) => {
  vi.stubEnv("WORKSPACEX_RELEASE_BUILD", release ? "1" : "0");
  vi.stubEnv("WORKSPACEX_DESKTOP_WEB_BUILD", desktop ? "1" : "0");
  vi.stubEnv("NEXT_DIST_DIR", distDir);
  // @ts-expect-error Next loads this configuration as executable ESM.
  const { default: config } = await import("../next.config.mjs");
  const webpack = { NormalModuleReplacementPlugin: class {} };
  function checks(isServer: boolean, dev: boolean) {
    const { plugins } = config.webpack({ plugins: [] }, { webpack, isServer, dev });
    return plugins.filter((plugin: { name?: string }) => plugin.name === "ReleaseTypeCheck");
  }
  expect(checks(false, false)).toHaveLength(enabled ? 1 : 0);
  expect(checks(true, false)).toHaveLength(0);
  expect(checks(false, true)).toHaveLength(0);
});

it("rejects the private E2E adapter before webpack resolves files absent from the release image", async () => {
  vi.stubEnv("WORKSPACEX_RELEASE_BUILD", "1");
  vi.stubEnv("WORKSPACEX_DESKTOP_WEB_BUILD", "0");
  vi.stubEnv("FULLSTACK_E2E_BOARD_RECEIPTS", "1");
  // @ts-expect-error Next loads this configuration as executable ESM.
  const { default: config } = await import("../next.config.mjs");
  const webpack = { NormalModuleReplacementPlugin: class {}, DefinePlugin: class {} };
  expect(() => config.webpack({ plugins: [] }, { webpack, isServer: false, dev: false }))
    .toThrow("ISOLATED_RECEIPT_OBSERVER_BUILD_REQUIRED");
});
