import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import http from "node:http";
import crypto from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TEMPLATE_PATH = path.join(__dirname, "isolated-preview.sb.tmpl");
const SANDBOX_EXEC = "/usr/bin/sandbox-exec";
const PYTHON3_BIN = "/usr/bin/python3";
const DEFAULT_PROOF_OUT =
  process.env.WSX_SEATBELT_PROOF_PATH ||
  "/tmp/wsx-20r-releases/RC-13/seatbelt-kernel-proof.json";

const PROBE_PY_SOURCE = `import errno, json, os, socket, sys, urllib.request

mode = sys.argv[1]
try:
    if mode == "read-file":
        with open(sys.argv[2], "r", encoding="utf-8") as fh:
            print(json.dumps({"ok": True, "content": fh.read()}))
    elif mode == "write-file":
        with open(sys.argv[2], "w", encoding="utf-8") as fh:
            fh.write(sys.argv[3])
        print(json.dumps({"ok": True}))
    elif mode == "rw-json":
        target = sys.argv[2]
        os.makedirs(os.path.dirname(target), exist_ok=True)
        payload = {"workspace": "wsx-isolated-sentinel", "round": 13, "ok": True}
        with open(target, "w", encoding="utf-8") as fh:
            json.dump(payload, fh)
        with open(target, "r", encoding="utf-8") as fh:
            loaded = json.load(fh)
        print(json.dumps({"ok": True, "loaded": loaded}))
    elif mode == "tcp-connect":
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.settimeout(2.0)
        try:
            sock.connect((sys.argv[2], int(sys.argv[3])))
            print(json.dumps({"ok": True}))
        finally:
            sock.close()
    elif mode == "http-get":
        with urllib.request.urlopen(sys.argv[2], timeout=2.0) as resp:
            body = json.loads(resp.read().decode("utf-8"))
            print(json.dumps({"ok": True, "status": resp.status, "body": body}))
    else:
        raise ValueError(f"unknown mode: {mode}")
    sys.exit(0)
except OSError as exc:
    err_no = exc.errno if exc.errno is not None else -1
    print(json.dumps({
        "ok": False,
        "errno": err_no,
        "errname": errno.errorcode.get(err_no, "OSError"),
        "message": str(exc),
    }))
    sys.exit(1)
`;

function closeServer(srv) {
  return new Promise((resolve) => (srv ? srv.close(() => resolve()) : resolve()));
}

describe(
  "Darwin Kernel Seatbelt Dynamic Sentinel (isolated-preview.sb.tmpl)",
  { skip: process.platform !== "darwin" ? "Darwin Seatbelt kernel test requires macOS" : false },
  () => {
    let baseTmpDir;
    let fakeUserHome;
    let isolatedRoot;
    let fakeAppBundle;
    let probeScriptPath;
    let renderedProfilePath;
    let templateSha256;

    let allowedCoreServer;
    let allowedCorePort;
    let allowedCoreHits = 0;

    let blockedRogueServer;
    let blockedRoguePort;
    let blockedRogueConnections = 0;

    let aidtDummyServer;
    let webDummyServer;
    const probeRecords = [];

    async function runSandboxedProbe(args) {
      const env = {
        PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
        HOME: isolatedRoot,
        TMPDIR: isolatedRoot,
      };
      try {
        const { stdout, stderr } = await execFileAsync(
          SANDBOX_EXEC,
          ["-f", renderedProfilePath, PYTHON3_BIN, "-I", probeScriptPath, ...args],
          { cwd: isolatedRoot, env, timeout: 5000 }
        );
        return { exitCode: 0, stdout: stdout.trim(), stderr: stderr.trim(), parsed: JSON.parse(stdout.trim()) };
      } catch (err) {
        const stdout = String(err.stdout || "").trim();
        const stderr = String(err.stderr || "").trim();
        const parsed = stdout ? JSON.parse(stdout) : { ok: false, errno: -1, errname: "SANDBOX_ABORT", message: stderr };
        return { exitCode: typeof err.code === "number" ? err.code : 1, stdout, stderr, parsed };
      }
    }

    before(async () => {
      const rawTmp = fs.mkdtempSync(path.join(os.tmpdir(), "wsx-r13-seatbelt-"));
      baseTmpDir = fs.realpathSync(rawTmp);
      assert.ok(!baseTmpDir.startsWith("/Users/"), "synthetic temp root must NEVER reside under /Users/");

      fakeUserHome = path.join(baseTmpDir, "fake-user-home");
      isolatedRoot = path.join(baseTmpDir, "isolated-root");
      fakeAppBundle = path.join(baseTmpDir, "FakeWorkspaceX.app");
      fs.mkdirSync(fakeUserHome, { recursive: true });
      fs.mkdirSync(path.join(isolatedRoot, "data"), { recursive: true });
      fs.mkdirSync(path.join(fakeAppBundle, "Contents", "Resources"), { recursive: true });

      fakeUserHome = fs.realpathSync(fakeUserHome);
      isolatedRoot = fs.realpathSync(isolatedRoot);
      fakeAppBundle = fs.realpathSync(fakeAppBundle);

      fs.writeFileSync(path.join(fakeUserHome, "secret.txt"), "SYNTHETIC_SECRET_DO_NOT_READ", "utf8");
      probeScriptPath = path.join(fakeAppBundle, "Contents", "Resources", "seatbelt_probe.py");
      fs.writeFileSync(probeScriptPath, PROBE_PY_SOURCE, { encoding: "utf8", mode: 0o755 });

      allowedCoreServer = http.createServer((req, res) => {
        allowedCoreHits += 1;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, isolated: true, service: "workspacex-core", path: req.url }));
      });
      await new Promise((resolve) => allowedCoreServer.listen(0, "127.0.0.1", resolve));
      allowedCorePort = allowedCoreServer.address().port;

      blockedRogueServer = net.createServer((socket) => {
        blockedRogueConnections += 1;
        socket.destroy();
      });
      await new Promise((resolve) => blockedRogueServer.listen(0, "127.0.0.1", resolve));
      blockedRoguePort = blockedRogueServer.address().port;

      aidtDummyServer = net.createServer((s) => s.destroy());
      webDummyServer = net.createServer((s) => s.destroy());
      await new Promise((resolve) => aidtDummyServer.listen(0, "127.0.0.1", resolve));
      await new Promise((resolve) => webDummyServer.listen(0, "127.0.0.1", resolve));

      const rawTemplate = fs.readFileSync(TEMPLATE_PATH, "utf8");
      templateSha256 = crypto.createHash("sha256").update(rawTemplate).digest("hex");

      const rendered = rawTemplate
        .replaceAll("__REAL_USER_HOME__", fakeUserHome)
        .replaceAll("__CORE_GATEWAY_PORT__", String(allowedCorePort))
        .replaceAll("__AIDT_ENGINE_PORT__", String(aidtDummyServer.address().port))
        .replaceAll("__WEB_STANDALONE_PORT__", String(webDummyServer.address().port));

      assert.ok(!/__[A-Z0-9_]+__/.test(rendered), "all SBPL template placeholders must be substituted");
      renderedProfilePath = path.join(baseTmpDir, "isolated-preview.rendered.sb");
      fs.writeFileSync(renderedProfilePath, rendered, "utf8");
    });

    after(async () => {
      await Promise.all([
        closeServer(allowedCoreServer),
        closeServer(blockedRogueServer),
        closeServer(aidtDummyServer),
        closeServer(webDummyServer),
      ]);
      if (baseTmpDir && fs.existsSync(baseTmpDir)) {
        fs.rmSync(baseTmpDir, { recursive: true, force: true });
      }
      const tempDirCleanedUp = !baseTmpDir || !fs.existsSync(baseTmpDir);
      const swVers = execFileSync("/usr/bin/sw_vers", [], { encoding: "utf8" }).trim();
      const kernelUname = execFileSync("/usr/bin/uname", ["-sr"], { encoding: "utf8" }).trim();

      fs.mkdirSync(path.dirname(DEFAULT_PROOF_OUT), { recursive: true });
      fs.writeFileSync(
        DEFAULT_PROOF_OUT,
        JSON.stringify(
          {
            round: "RC-13",
            sentinel: "Team-Sec-SeatbeltDynamicSentinel",
            timestamp: new Date().toISOString(),
            host: { kernel: kernelUname, swVers: swVers.split("\n").map((l) => l.trim()) },
            template: {
              relativePath: "apps/desktop-tauri/scripts/isolated-preview.sb.tmpl",
              sha256: templateSha256,
            },
            safetyBoundaries: {
              realUserHomeTouched: false,
              guiAppLaunched: false,
              unsandboxedPort11434Probed: false,
              tempDirCleanedUp,
            },
            summary: {
              totalProbes: probeRecords.length,
              passedProbes: probeRecords.filter((p) => p.assertionPassed).length,
              allPassed: probeRecords.length === 6 && probeRecords.every((p) => p.assertionPassed),
            },
            probes: probeRecords,
          },
          null,
          2
        ) + "\n",
        "utf8"
      );
    });

    it("Negative Probe 1: denies reading fakeUserHome/secret.txt with kernel EPERM", async () => {
      const res = await runSandboxedProbe(["read-file", path.join(fakeUserHome, "secret.txt")]);
      assert.notEqual(res.exitCode, 0);
      assert.equal(res.parsed.ok, false);
      assert.equal(res.parsed.errno, 1);
      assert.equal(res.parsed.errname, "EPERM");
      assert.match(res.parsed.message, /Operation not permitted/i);
      assert.ok(!res.stdout.includes("SYNTHETIC_SECRET_DO_NOT_READ"));
      probeRecords.push({ id: 1, name: "fake_home_read_denied", type: "negative", exitCode: res.exitCode, errno: res.parsed.errno, errname: res.parsed.errname, assertionPassed: true });
    });

    it("Negative Probe 2: denies writing fakeUserHome/escape.txt with kernel EPERM and creates no file", async () => {
      const escapeTarget = path.join(fakeUserHome, "escape.txt");
      const res = await runSandboxedProbe(["write-file", escapeTarget, "EXFIL_ATTEMPT"]);
      assert.notEqual(res.exitCode, 0);
      assert.equal(res.parsed.ok, false);
      assert.equal(res.parsed.errno, 1);
      assert.equal(res.parsed.errname, "EPERM");
      assert.match(res.parsed.message, /Operation not permitted/i);
      assert.equal(fs.existsSync(escapeTarget), false);
      probeRecords.push({ id: 2, name: "fake_home_write_denied", type: "negative", exitCode: res.exitCode, errno: res.parsed.errno, errname: res.parsed.errname, fileExistsOnDisk: false, assertionPassed: true });
    });

    it("Negative Probe 3: denies TCP connect to unallowlisted loopback port with EPERM and 0 rogue hits", async () => {
      const res = await runSandboxedProbe(["tcp-connect", "127.0.0.1", String(blockedRoguePort)]);
      await new Promise((resolve) => setTimeout(resolve, 30));
      assert.notEqual(res.exitCode, 0);
      assert.equal(res.parsed.ok, false);
      assert.equal(res.parsed.errno, 1);
      assert.equal(res.parsed.errname, "EPERM");
      assert.match(res.parsed.message, /Operation not permitted/i);
      assert.equal(blockedRogueConnections, 0);
      probeRecords.push({ id: 3, name: "unallowlisted_loopback_port_denied", type: "negative", port: blockedRoguePort, exitCode: res.exitCode, errno: res.parsed.errno, errname: res.parsed.errname, rogueAcceptedConnections: blockedRogueConnections, assertionPassed: true });
    });

    it("Negative Probe 4: blocks TCP connect to 127.0.0.1:11434 at kernel Seatbelt hook with EPERM (errno 1, not ECONNREFUSED)", async () => {
      const res = await runSandboxedProbe(["tcp-connect", "127.0.0.1", "11434"]);
      assert.notEqual(res.exitCode, 0);
      assert.equal(res.parsed.ok, false);
      assert.equal(res.parsed.errno, 1, `expected kernel EPERM (1), got errno=${res.parsed.errno} (${res.parsed.errname})`);
      assert.equal(res.parsed.errname, "EPERM");
      assert.notEqual(res.parsed.errname, "ECONNREFUSED");
      assert.match(res.parsed.message, /Operation not permitted/i);
      probeRecords.push({ id: 4, name: "host_default_ollama_11434_kernel_eperm", type: "negative", port: 11434, exitCode: res.exitCode, errno: res.parsed.errno, errname: res.parsed.errname, assertionPassed: true });
    });

    it("Positive Probe 5: allows read/write inside isolatedRoot/data/workshop.json", async () => {
      const workshopFile = path.join(isolatedRoot, "data", "workshop.json");
      const res = await runSandboxedProbe(["rw-json", workshopFile]);
      assert.equal(res.exitCode, 0, `unexpected stderr: ${res.stderr}`);
      assert.equal(res.parsed.ok, true);
      assert.equal(res.parsed.loaded.workspace, "wsx-isolated-sentinel");
      const diskCopy = JSON.parse(fs.readFileSync(workshopFile, "utf8"));
      assert.equal(diskCopy.ok, true);
      probeRecords.push({ id: 5, name: "isolated_data_dir_rw_allowed", type: "positive", exitCode: res.exitCode, assertionPassed: true });
    });

    it("Positive Probe 6: allows HTTP request to allowlisted Core Gateway loopback port", async () => {
      const res = await runSandboxedProbe(["http-get", `http://127.0.0.1:${allowedCorePort}/_core/health`]);
      assert.equal(res.exitCode, 0, `unexpected stderr: ${res.stderr}`);
      assert.equal(res.parsed.ok, true);
      assert.equal(res.parsed.status, 200);
      assert.equal(res.parsed.body.ok, true);
      assert.equal(res.parsed.body.isolated, true);
      assert.ok(allowedCoreHits >= 1);
      probeRecords.push({ id: 6, name: "allowlisted_core_gateway_loopback_allowed", type: "positive", port: allowedCorePort, exitCode: res.exitCode, httpStatus: res.parsed.status, serverHits: allowedCoreHits, assertionPassed: true });
    });
  }
);
