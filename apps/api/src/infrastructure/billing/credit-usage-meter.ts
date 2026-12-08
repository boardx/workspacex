import {lstat} from "node:fs/promises";
import {join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import type {DatabasePort} from "../../application/ports/database.port";
import {PgTokenUsageRepository} from "../auth/pg-token-usage-repository";
import {readDeploymentEdition} from "../deployment/edition";
import {DurableCreditUsageMeter} from "./durable-credit-usage";
const meters=new WeakMap<DatabasePort,DurableCreditUsageMeter>();
const legacyMeters=new WeakMap<DatabasePort,DurableCreditUsageMeter>();

function legacyDevelopmentDirectory(): string {
  return join(fileURLToPath(new URL("../../../../../.harness/state/.cache/credit-receipts", import.meta.url)),
    encodeURIComponent(process.env.WORKSPACEX_ISOLATION_ID ?? "default"));
}
/** Shared private receipt directory; root replay uses its own independent transactions. */
export function creditUsageMeter(db: DatabasePort): DurableCreditUsageMeter {
  let meter = meters.get(db);
  if (meter) return meter;

  const windowsDesktop = process.platform === "win32" && readDeploymentEdition() === "local";
  const requireExplicitDirectory = windowsDesktop || process.env.NODE_ENV === "production";
  const directory = process.env.WORKSPACEX_CREDIT_RECEIPT_DIR
    ?? (requireExplicitDirectory ? undefined : legacyDevelopmentDirectory());
  meter = new DurableCreditUsageMeter(new PgTokenUsageRepository(db), {
    directory,
    retainUntilReplay: true,
    requireExplicitDirectory,
    ...(windowsDesktop ? { storage: "sqlite" as const } : {}),
  });
  meters.set(db, meter);
  return meter;
}

/** Only recover earlier installations that still expose their private journal. */
export async function replayLegacyLocalCreditUsage(db: DatabasePort) {
  const profilePath = process.env.WORKSPACEX_CREDIT_RECEIPT_DIR;
  if (process.platform === "win32" || readDeploymentEdition() !== "local" || !profilePath) return;
  const directory = legacyDevelopmentDirectory();
  if (resolve(profilePath) === directory) return;
  try {
    if (!(await lstat(directory)).isDirectory()) return;
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) return;
    throw error;
  }
  let legacy = legacyMeters.get(db);
  if (legacy?.directory !== directory) {
    legacy = new DurableCreditUsageMeter(new PgTokenUsageRepository(db), { directory });
    legacyMeters.set(db, legacy);
  }
  return legacy.replayPending();
}
