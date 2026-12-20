import { interview } from "@repo/contracts";
import type { z } from "zod";
import { apiRequest, ApiError } from "@/lib/api-client";
import { GUEST_LOCAL_OFFLINE_TOKEN } from "@/lib/guest-workspace-store";
import { isLocalOrGuestInterviewId } from "@/lib/itv-guest-runtime";
import type { SessionInfo } from "@/components/session/session-provider";
import type { StudioData } from "./studio-types";

export type StudioCard = z.infer<typeof interview.DigitalInterviewStudioCard>;
export type StudioRecord = z.infer<typeof interview.DigitalInterviewStudio>;
export function studioScope(session?: SessionInfo | null) {
  return session && session.sessionToken !== GUEST_LOCAL_OFFLINE_TOKEN
    ? JSON.stringify([session.currentOrgId, session.userId])
    : "guest";
}
const path = (id: string) => "/interviews/digital/" + encodeURIComponent(id) + "/studio";
const key = (scope: string, id: string) => "wsx.interview.studio.v1:" + scope + ":" + id;

function readLocal(scope: string, id: string): StudioRecord {
  const raw = localStorage.getItem(key(scope, id));
  return raw === null ? { version: 0, data: null } : interview.DigitalInterviewStudio.parse(JSON.parse(raw));
}
export async function getStudio(scope: string, id: string): Promise<StudioRecord> {
  if (isLocalOrGuestInterviewId(id)) return readLocal(scope, id);
  const res = await apiRequest(path(id));
  return interview.DigitalInterviewStudio.parse(res);
}

export async function listStudios(scope: string, ids: string[]) {
  const cards = new Map<string, StudioCard>();
  for (const id of ids.filter(isLocalOrGuestInterviewId)) {
    const { data, version } = readLocal(scope, id);
    if (data) {
      const { mode, title, brief, tags, stage, summary } = data;
      cards.set(id, { interviewId: id, version, data: { mode, title, brief, tags, stage, summary } });
    }
  }
  if (ids.some((id) => !isLocalOrGuestInterviewId(id) && !id.startsWith("mock-batch-"))) {
    const contract = interview.operations.listDigitalInterviewStudios;
    const { items } = contract.out.parse(await apiRequest(contract.path));
    for (const item of items) cards.set(item.interviewId, item);
  }
  return cards;
}

export function removeLocalStudio(scope: string, id: string) {
  if (isLocalOrGuestInterviewId(id)) localStorage.removeItem(key(scope, id));
}

export async function putStudio(scope: string, id: string, expectedVersion: number, data: StudioData) {
  const body = interview.SaveDigitalInterviewStudio.parse({ expectedVersion, data });
  if (isLocalOrGuestInterviewId(id)) {
    const persist = () => {
      if (readLocal(scope, id).version !== expectedVersion)
        throw new ApiError(409, "CONCURRENT_MODIFICATION", null);
      const saved = { version: expectedVersion + 1, data: body.data };
      localStorage.setItem(key(scope, id), JSON.stringify(saved));
      return saved;
    };
    return navigator.locks?.request ? navigator.locks.request(key(scope, id), persist) : persist();
  }
  const record = interview.DigitalInterviewStudio.parse(await apiRequest(path(id), { method: "PUT", body }));
  if (!record.data) throw new Error("Missing saved interview");
  return record;
}

// A later edit can replace the queued snapshot, never the in-flight request.
// A failed write leaves the newest draft in memory and retains its expected version.
export class StudioWriter {
  private current: StudioData;
  private saved: StudioData;
  private inFlight?: Promise<number>;
  constructor(
    private version: number,
    data: StudioData,
    private write: (version: number, data: StudioData) => Promise<{ version: number }>,
  ) {
    this.current = this.saved = data;
  }
  get data() {
    return this.current;
  }
  get dirty() {
    return this.saved !== this.current;
  }
  edit(patch: Partial<StudioData>) {
    const next = { ...this.current, ...patch };
    if (JSON.stringify(next) === JSON.stringify(this.current)) return false;
    this.current = next;
    return true;
  }
  flush(): Promise<number> {
    if (!this.inFlight)
      this.inFlight = this.drain().finally(() => {
        this.inFlight = undefined;
      });
    return this.inFlight;
  }
  private async drain() {
    while (this.dirty) {
      const pending = this.current;
      const result = await this.write(this.version, pending);
      this.version = result.version;
      this.saved = pending;
    }
    return this.version;
  }
}
