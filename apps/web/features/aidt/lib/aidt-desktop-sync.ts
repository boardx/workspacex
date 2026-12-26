import type { SyncedAidtWorkshopRecord } from "@repo/contracts/local-sync";
import type { AidtSyncAuthorization } from "./aidt-offline-staging";
import {
  buildAidtWorkshopSyncPayload,
  compactDesktopWorkshop,
  matchesWorkshopDigest,
  createHttpAidtCloudSyncTransport,
  hydrateLocalWorkshopFromCloud,
} from "./aidt-studio-cloud-sync";

const localBase = "/_aidt/api/workshops";

export interface DesktopWorkshop {
  id: string;
  title: string;
  teamName?: string;
  confirmedCount: number;
  reportConfirmed: boolean;
}

export interface DesktopSnapshot {
  local: DesktopWorkshop[];
  cloud: readonly SyncedAidtWorkshopRecord[];
}

export function cloudProgress(workshop: SyncedAidtWorkshopRecord) {
  const { steps, report } = workshop.payload;
  return {
    confirmedCount: Object.values(steps).filter((step) =>
      step && typeof step === "object" && "confirmed" in step && step.confirmed === true
    ).length,
    reportConfirmed: typeof report === "object" && report?.confirmed === true,
  };
}

export class DesktopSyncHttpError extends Error {
  constructor(readonly status: number) {
    super("unavailable");
  }
}

function checkResponse(status?: number): never {
  if (status === 401 || status === 403) throw new Error("auth");
  if (status === 413) throw new Error("size");
  if (status) throw new DesktopSyncHttpError(status);
  throw new Error("unavailable");
}

/** A successful write receipt is not evidence that the payload can be read back.
 * Fetch the account's authoritative copy, without hydrating or claiming anything. */
export function desktopAidtSync(auth: AidtSyncAuthorization, cloudApiBase: string, request: typeof fetch = fetch) {
  const fetchImpl: typeof fetch = (url, init) => request(url, { ...init, cache: "no-store" });
  const transport = createHttpAidtCloudSyncTransport({ cloudApiBase, fetchImpl });

  async function list(): Promise<DesktopSnapshot> {
    const [local, remote] = await Promise.all([fetchImpl(localBase + "?createDefault=false"), transport.listCloudWorkshops(auth)]);
    if (!local.ok) checkResponse(local.status);
    if (remote.status !== "ok") checkResponse(remote.httpStatus);
    if (remote.storageAuthority !== "cloud-authoritative" || remote.workshops.some((ws) =>
      ws.orgId !== auth.tenantId || ws.userId !== auth.userId ||
      ws.workshopId !== ws.payload.workshopId || ws.storageAuthority !== "cloud-authoritative"
    )) throw new Error("scope");
    const { workshops } = await local.json();
    if (!Array.isArray(workshops)) throw new Error("unavailable");
    return { local: workshops, cloud: remote.workshops };
  }

  async function readLocal(id: string) {
    if (!/^[\w-]{1,128}$/.test(id)) throw new Error("invalid");
    const res = await fetchImpl(`${localBase}/${encodeURIComponent(id)}`);
    if (res.status === 404) return null;
    if (!res.ok) checkResponse(res.status);
    const { workshop } = await res.json();
    if (workshop?.id !== id || !Array.isArray(workshop.steps)) throw new Error("invalid");
    return buildAidtWorkshopSyncPayload(workshop);
  }

  async function check(id: string, snapshot: DesktopSnapshot) {
    const local = await readLocal(id);
    const remote = snapshot.cloud.find((ws) => ws.workshopId === id);
    if (!remote) return { local, remote, matches: false };
    const content = await buildAidtWorkshopSyncPayload(remote.payload);
    // Recompute over the actual steps, artifacts and report rather than trusting the receipt.
    if (!await matchesWorkshopDigest(remote, content)) throw new Error("invalid");
    return { local, remote, matches: local?.contentSha256 === content.contentSha256 };
  }

  async function sync(id: string, expectedRevision: number) {
    const current = await check(id, await list());
    if (!current.local) throw new Error("missing");
    if (current.matches) return;
    if (current.remote?.isConflictCopy || (current.remote?.revision ?? 0) !== expectedRevision) {
      throw new Error("conflict");
    }
    // 0 protects a new local project's first push against a concurrent create.
    const result = await transport.pushWorkshopDelta(auth, {
      tenantId: auth.tenantId,
      userId: auth.userId,
      workshopId: id,
      baseCloudRevision: expectedRevision,
      idempotencyKey: `aidt-${expectedRevision}-${current.local.contentSha256}`,
      payload: compactDesktopWorkshop(current.local),
    });
    if (result.status === "conflict") throw new Error("conflict");
    if (result.status !== "accepted" && result.status !== "duplicate") checkResponse(result.httpStatus);
  }

  async function restore(id: string, expectedRevision: number) {
    const { local, remote } = await check(id, await list());
    if (local || !remote || remote.revision !== expectedRevision) throw new Error("conflict");
    await hydrateLocalWorkshopFromCloud(remote, {
      fetchImpl: async (url, init) => {
        const res = await fetchImpl(url, init);
        if (!res.ok) checkResponse(res.status);
        return res;
      },
    });
  }

  return { list, check, sync, restore };
}
