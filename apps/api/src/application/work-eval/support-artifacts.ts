import type { TriageArtifact } from "./s187-types";
import type { ReplyArtifact } from "./s188-types";
import type { EscalationArtifact } from "./s189-types";

import type { KbArtifact } from "./s190-types";

import type { QbrArtifact } from "./s191-types";

import type { SaveArtifact } from "./s192-types";

import type { VocArtifact } from "./s193-types";

import type { OpsArtifact } from "./s194-types";

export type SupportArtifact = TriageArtifact | ReplyArtifact | EscalationArtifact | KbArtifact | QbrArtifact | SaveArtifact | VocArtifact | OpsArtifact;
