import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const major = readFileSync(new URL("../../../.nvmrc", import.meta.url), "utf8").trim();
const targetArch = { darwin: "arm64", win32: "x64" }[process.platform];
if (!targetArch || process.arch !== targetArch || process.versions.node.split(".")[0] !== major) {
  throw new Error(`Use target architecture Node ${major} for desktop packaging. Found Node ${process.versions.node} on ${process.platform}/${process.arch}.`);
}

const runtime = realpathSync(process.execPath);
const location = dirname(runtime);
const license = [join(location, "LICENSE"), join(location, "..", "LICENSE")].find(existsSync);
if (!license) throw new Error(`Node distribution LICENSE is missing next to ${runtime}.`);

const bin = fileURLToPath(new URL("../bin/", import.meta.url));
mkdirSync(bin, { recursive: true });
const output = join(bin, process.platform === "win32" ? "node.exe" : "node");
copyFileSync(runtime, output);
if (process.platform !== "win32") chmodSync(output, 0o755);
copyFileSync(license, join(bin, "NODE_LICENSE"));
console.log(`Staged Node ${process.versions.node} (${process.platform}/${process.arch}).`);
