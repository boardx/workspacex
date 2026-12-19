import { readFileSync, readdirSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { basename, join, normalize } from "node:path/posix";
import { describe, expect, it } from "vitest";

type WorkspacePackage = { name: string; directory: string; dependencies: Record<string, string> };
const root = resolve(import.meta.dirname, "../../..");

function packagesAt(repository: string): WorkspacePackage[] {
  const directories = ["apps", "packages"].flatMap((area) =>
    readdirSync(resolve(repository, area), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(resolve(repository, area, entry.name, "package.json")))
      .map((entry) => `${area}/${entry.name}`),
  );
  return [".", ...directories].map((directory) => {
    const manifest = JSON.parse(readFileSync(resolve(repository, directory, "package.json"), "utf8"));
    return {
      name: manifest.name as string,
      directory,
      dependencies: { ...manifest.dependencies, ...manifest.devDependencies, ...manifest.optionalDependencies, ...manifest.peerDependencies },
    };
  });
}

function workspaceDirectories(packages: WorkspacePackage[], ...roots: string[]): string[] {
  const byName = new Map(packages.map((pkg) => [pkg.name, pkg]));
  const visited = new Set<string>();
  function visit(name: string): void {
    if (visited.has(name)) return;
    visited.add(name);
    const pkg = byName.get(name);
    if (!pkg) throw new Error(`Missing workspace package ${name}`);
    for (const [dependency, version] of Object.entries(pkg.dependencies)) {
      if (version.startsWith("workspace:")) visit(dependency);
    }
  }
  roots.forEach(visit);
  return [...visited].map((name) => byName.get(name)!.directory).sort();
}

// Follow only the declared parent stages. A sibling COPY is not an install input.
function stage(dockerfile: string, declaration: string): string {
  const body = dockerfile.split(`FROM ${declaration}\n`)[1];
  if (body === undefined) throw new Error(`Missing stage: ${declaration}`);
  return body.split(/^FROM /m)[0]!;
}

function installManifests(stageInputs: string): string[] {
  const install = stageInputs.search(/^RUN .*pnpm (?:--filter-prod \S+ )?install /m);
  if (install < 0) throw new Error("Missing pnpm install");
  return stageInputs.slice(0, install).split("\n")
    .filter((line) => /^COPY /.test(line) && !line.includes("--from="))
    .flatMap((line) => {
      const args = line.replace(/^COPY (?:--\S+ )*/, "");
      const tokens: string[] = args.startsWith("[") ? JSON.parse(args) : args.split(/\s+/);
      const target = tokens.pop()!.replace(/^\/opt\/workspacex\//, "");
      return tokens.filter((source) => basename(source) === "package.json" &&
        normalize(source) === (target.endsWith("/") ? join(target, "package.json") : normalize(target)));
    }).sort();
}

describe("release image dependency context", () => {
  const api = readFileSync(resolve(root, "deploy/aliyun/images/api.Dockerfile"), "utf8");
  const web = readFileSync(resolve(root, "deploy/aliyun/images/web.Dockerfile"), "utf8");
  const payload = stage(api, "base AS api-source");
  const common = stage(api, "${NODE_IMAGE} AS base") + stage(api, "base AS sources");
  const build = stage(api, "sources AS build-dependencies") + stage(api, "build-dependencies AS build");
  const runtime = stage(api, "sources AS runtime");
  const packages = packagesAt(root);
  const workspaceRoot = packages.find((pkg) => pkg.directory === ".")!.name;

  it.each([
    { name: "API build", inputs: common + build, roots: ["@repo/api", "web"] },
    { name: "API runtime", inputs: common + runtime, roots: ["@repo/api"] },
    { name: "Web build", inputs: stage(web, "${NODE_IMAGE} AS build-dependencies"), roots: ["web", "@workspacex/aidt-studio"] },
  ])("copies the root and transitive workspace manifests before $name install", ({ inputs, roots }) => {
    const expected = workspaceDirectories(packages, workspaceRoot, ...roots).map((dir) => join(dir, "package.json"));
    expect(installManifests(inputs)).toEqual(expected.sort());
  });

  it("overlays complete API workspaces and S010 policy after both installs", () => {
    const policy = "skills/work-research/risk-assessment/references/risk-scoring.json";
    expect(existsSync(resolve(root, policy))).toBe(true);
    const sources = workspaceDirectories(packages, "@repo/api").map((dir) => dir.startsWith("packages/") ? "packages" : dir);
    for (const path of new Set([...sources, policy])) {
      expect(payload.split("\n")).toContain(`COPY --chown=node:node ${path} ./${path}`);
    }
    const overlay = "COPY --from=api-source --chown=node:node /opt/workspacex/ ./";
    for (const [section, consumer] of [[build, "pnpm --filter @repo/api exec tsc"], [runtime, "node --import tsx"]] as const) {
      const [before, after] = section.split(overlay);
      expect(before).toContain("--frozen-lockfile");
      expect(after).toContain(consumer);
    }
    expect(common + payload + runtime).not.toMatch(/apps\/web|--filter(?:-prod)? web|COPY --from=build .*node_modules/);
    expect(runtime).toContain("pnpm --filter-prod @repo/api... install --prod --frozen-lockfile");
  });

  it("rejects missing, misplaced, late and sibling manifests even with full sources in another stage", () => {
    const graph: WorkspacePackage[] = [
      { name: "@repo/api", directory: "apps/api", dependencies: { "@repo/middle": "workspace:*" } },
      { name: "@repo/middle", directory: "packages/middle", dependencies: { "@repo/gateway": "workspace:*" } },
      { name: "@repo/gateway", directory: "apps/local-asr-gateway", dependencies: {} },
    ];
    expect(workspaceDirectories(graph, "@repo/api")).toContain("apps/local-asr-gateway");
    const manifest = "apps/local-asr-gateway/package.json";
    const copy = `COPY ${manifest} ./apps/local-asr-gateway/\n`;
    const install = "RUN pnpm install --frozen-lockfile\n";
    const sibling = `FROM base AS payload\n${copy}COPY apps/local-asr-gateway ./apps/local-asr-gateway\n`;
    for (const section of [install, install + copy, `COPY ${manifest} ./wrong-directory/\n${install}`]) {
      expect(installManifests(stage(sibling + "FROM base AS build\n" + section, "base AS build"))).toEqual([]);
    }
    expect(installManifests(`COPY --chown=node:node ["${manifest}", "./apps/local-asr-gateway/"]\n${install}`)).toEqual([manifest]);
  });
});
