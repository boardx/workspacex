import type {
  ReleaseErrorCode, ReleaseOverview, ReleasePacket, ReleasePacketInput, ReleaseSignoff, ReleaseSignoffInput,
} from "@repo/contracts/consulting-release";
import type { Principal } from "../../domain/principal";

export const CONSULTING_RELEASE = Symbol("consulting-release");
export type ReleaseScope = Principal & { projectId: string; batchId?: string };
type BatchScope = ReleaseScope & { batchId: string };

export interface ConsultingRelease {
  overview(scope: ReleaseScope): Promise<ReleaseOverview | null>;
  open(scope: BatchScope, command: ReleasePacketInput): Promise<ReleasePacket | ReleaseErrorCode>;
  sign(scope: BatchScope & { packetId: string }, command: ReleaseSignoffInput): Promise<ReleaseSignoff | ReleaseErrorCode>;
}
