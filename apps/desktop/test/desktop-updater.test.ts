import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ElectronDesktopUpdater, parseTrustedUpdateUrl } from "../src/desktop-updater";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "wsx-electron-updater-"));
  tempDirs.push(dir);
  return dir;
}

async function waitForTerminal(updater: ElectronDesktopUpdater, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const st = updater.getState();
    if (st.status === "ready" || st.status === "error") return st;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Timed out waiting for updater terminal state: ${JSON.stringify(updater.getState())}`);
}

describe("ElectronDesktopUpdater (Round 1)", () => {
  it("enforces official update URL allowlist and rejects untrusted hosts", () => {
    expect(parseTrustedUpdateUrl("https://files.workspacex.cn/workspacex/WorkspaceX-0.3.18-arm64.dmg")).toBe(
      "https://files.workspacex.cn/workspacex/WorkspaceX-0.3.18-arm64.dmg",
    );
    expect(parseTrustedUpdateUrl("http://files.workspacex.cn/workspacex/a.dmg")).toBeNull();
    expect(parseTrustedUpdateUrl("https://evil.example.com/payload.dmg")).toBeNull();
    expect(parseTrustedUpdateUrl("file:///etc/passwd")).toBeNull();
    expect(parseTrustedUpdateUrl("http://127.0.0.1:9999/test.dmg", false)).toBeNull();
    expect(parseTrustedUpdateUrl("http://127.0.0.1:9999/test.dmg", true)).toBe("http://127.0.0.1:9999/test.dmg");
  });

  it("streams download, verifies SHA-256, reuses verified file, and opens installer", async () => {
    const payload = Buffer.from("WorkspaceX-v0.3.18-installer-binary-payload".repeat(64));
    const expectedSha = createHash("sha256").update(payload).digest("hex");
    let hits = 0;

    const server = createServer((req, res) => {
      hits += 1;
      res.writeHead(200, { "content-length": String(payload.length) });
      res.end(payload);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    try {
      const openInstallerPath = vi.fn(async () => "");
      const updater = new ElectronDesktopUpdater({
        downloadDir: makeTempDir(),
        allowLoopbackForTest: true,
        openInstallerPath,
      });

      const started = updater.startDownload({
        url: `http://127.0.0.1:${port}/WorkspaceX-0.3.18-arm64.dmg`,
        version: "0.3.18",
        expected_sha256: expectedSha,
      });
      expect(started.status).toBe("downloading");

      const done = await waitForTerminal(updater);
      expect(done.status).toBe("ready");
      expect(done.percent).toBe(100);
      expect(done.sha256).toBe(expectedSha);
      expect(done.file_path && existsSync(done.file_path)).toBe(true);
      expect(hits).toBe(1);

      // Re-downloading same verified file reuses disk copy without hitting network.
      updater.startDownload({
        url: `http://127.0.0.1:${port}/WorkspaceX-0.3.18-arm64.dmg`,
        version: "0.3.18",
        expected_sha256: expectedSha,
      });
      const reused = await waitForTerminal(updater);
      expect(reused.status).toBe("ready");
      expect(hits).toBe(1);

      const installed = await updater.installUpdate();
      expect(installed.ok).toBe(true);
      expect(openInstallerPath).toHaveBeenCalledWith(done.file_path);
    } finally {
      server.close();
    }
  });

  it("fails closed and removes .part file when SHA-256 mismatches", async () => {
    const payload = Buffer.from("corrupted-installer-bytes");
    const server = createServer((_req, res) => {
      res.writeHead(200, { "content-length": String(payload.length) });
      res.end(payload);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    try {
      const dir = makeTempDir();
      const updater = new ElectronDesktopUpdater({
        downloadDir: dir,
        allowLoopbackForTest: true,
      });
      updater.startDownload({
        url: `http://127.0.0.1:${port}/WorkspaceX-0.3.18-arm64.dmg`,
        version: "0.3.18",
        expected_sha256: "0".repeat(64),
      });
      const failed = await waitForTerminal(updater);
      expect(failed.status).toBe("error");
      expect(failed.error).toContain("SHA-256");
      expect(existsSync(join(dir, "WorkspaceX-0.3.18-arm64.dmg"))).toBe(false);
      expect(existsSync(join(dir, "WorkspaceX-0.3.18-arm64.dmg.part"))).toBe(false);
    } finally {
      server.close();
    }
  });
});
