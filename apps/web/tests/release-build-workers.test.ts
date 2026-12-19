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
