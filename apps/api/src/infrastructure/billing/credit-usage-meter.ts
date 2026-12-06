import {join} from "node:path";
import {fileURLToPath} from "node:url";
import type {DatabasePort} from "../../application/ports/database.port";
import {PgTokenUsageRepository} from "../auth/pg-token-usage-repository";
import {readDeploymentEdition} from "../deployment/edition";
import {DurableCreditUsageMeter} from "./durable-credit-usage";
const meters=new WeakMap<DatabasePort,DurableCreditUsageMeter>();
/** Shared private receipt directory; root replay uses its own independent transactions. */
export function creditUsageMeter(db:DatabasePort):DurableCreditUsageMeter{
 let meter=meters.get(db);if(!meter){
  const windowsDesktop=process.platform==="win32"&&readDeploymentEdition()==="local";
  const requireExplicitDirectory=windowsDesktop||process.env.NODE_ENV==="production";
  const directory=process.env.WORKSPACEX_CREDIT_RECEIPT_DIR??(requireExplicitDirectory?undefined:join(fileURLToPath(new URL("../../../../../.harness/state/.cache/credit-receipts",import.meta.url)),encodeURIComponent(process.env.WORKSPACEX_ISOLATION_ID??"default")));
  meter=new DurableCreditUsageMeter(new PgTokenUsageRepository(db),{directory,retainUntilReplay:true,requireExplicitDirectory,...(windowsDesktop?{storage:"sqlite" as const}:{})});meters.set(db,meter);
 }
 return meter;
}
