import { execFile } from "node:child_process";
import { lstat, readFile } from "node:fs/promises";
import { win32 } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const verified = new Map<string, Promise<{ dev: number; ino: number }>>();

async function directoryIdentity(path: string) {
  const stat = await lstat(path);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("credit_spool_directory_not_private");
  return { dev: stat.dev, ino: stat.ino };
}

async function checkWindowsDirectory(directory: string) {
  const systemRoot = process.env.SystemRoot;
  if (!systemRoot || !win32.isAbsolute(systemRoot)) throw new Error("credit_spool_windows_system_root_missing");
  // The launcher owns the parent profile. Only create its dedicated journal directory.
  await directoryIdentity(win32.dirname(directory));
  const powershell = win32.join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  try {
    const source = new URL("../../../../../packages/local-runtime/src/private-windows-journal.ps1", import.meta.url);
    const script = await readFile(source, "utf8");
    await run(powershell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], {
      env: { SystemRoot: systemRoot, WORKSPACEX_RECEIPT_ACL_PATH: directory },
      windowsHide: true,
      timeout: 10_000,
    });
  } catch (cause) {
    throw new Error("credit_spool_directory_not_private", { cause });
  }
  return directoryIdentity(directory);
}

export async function ensureWindowsCreditDirectory(directory: string): Promise<void> {
  let verification = verified.get(directory);
  if (!verification) {
    verification = checkWindowsDirectory(directory);
    verified.set(directory, verification);
  }
  try {
    const expected = await verification;
    const current = await directoryIdentity(directory);
    if (current.dev !== expected.dev || current.ino !== expected.ino) throw new Error("credit_spool_directory_changed");
  } catch (error) {
    if (verified.get(directory) === verification) verified.delete(directory);
    throw error;
  }
}
