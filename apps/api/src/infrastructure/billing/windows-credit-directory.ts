import { execFile } from "node:child_process";
import { lstat } from "node:fs/promises";
import { win32 } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const verified = new Map<string, Promise<{ dev: number; ino: number }>>();
const script = `
$ErrorActionPreference = 'Stop'
$path = $env:WORKSPACEX_RECEIPT_ACL_PATH
$sidType = [System.Security.Principal.SecurityIdentifier]
$owner = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
$security = [System.Security.AccessControl.DirectorySecurity]::new()
$security.SetOwner($owner)
$security.SetAccessRuleProtection($true, $false)
$security.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new(
  $owner, 'FullControl', 'ContainerInherit, ObjectInherit', 'None', 'Allow'))
$directory = [System.IO.Directory]::CreateDirectory($path, $security)
if ($directory.Attributes -band [System.IO.FileAttributes]::ReparsePoint) { throw 'reparse point' }
$actual = $directory.GetAccessControl()
if (-not $actual.AreAccessRulesProtected -or $actual.GetOwner($sidType) -ne $owner) { throw 'unsafe owner or inheritance' }
foreach ($rule in $actual.GetAccessRules($true, $true, $sidType)) {
  if ($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference -ne $owner) { throw 'unexpected access rule' }
}
`;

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
