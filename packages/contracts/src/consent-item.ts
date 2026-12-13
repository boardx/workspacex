/**
 * Consent items — **repo-wide single source of truth** (Decision X-7 / XC-18, 2026-08-05, issue #533).
 *
 * ## What this enum answers
 *
 * Which permissions a participant has granted for how a conversation may be processed. Each of the
 * four items governs a distinct downstream output, so they cannot be collapsed into one boolean:
 *
 * - `record`: whether audio is captured. If false, no audio track is created.
 * - `transcript`: whether captured audio is transcribed to text. If false, audio exists without a transcript.
 * - `ai_analysis`: whether the transcript enters AI synthesis. If false, only verbatim quotes are allowed.
 * - `attribution`: whether quotes may identify the speaker. If false, always anonymize to a role description.
 *
 * ## Why it lives here instead of `interview.ts` or `recording.ts`
 *
 * Before 2026-08-05 it was declared in **two** places: `interview.ConsentKey` (4 items) and
 * `recording.RecordingConsentItem` (3 items, missing `attribution`). The first three items were
 * identical strings with no mechanical guard against drift.
 *
 * Per human-authorized decision (#533), this was an omission rather than two separate designs:
 * `attribution` applies equally to workshop and chat-thread recordings, which also produce quotable
 * segments. Both `interview.ConsentKey` and `recording.RecordingConsentItem` are now **aliases**
 * pointing to this exact enum object.
 *
 * ## Enforcement
 *
 * - `apps/api/tests/rec/consent-items-single-source.test.ts`: asserts object identity (`toBe`) and
 *   scans `src/` to ensure no second list of item names exists.
 * - `apps/api/tests/rec/recording-consent-single-source.test.ts`: reconciles the
 *   `recording_consent_cells` migration `CHECK` constraint against `.options` and ensures gates
 *   read enum cardinality rather than hardcoded numbers.
 * - **tsc**: `ConsentBits` shape and `CONSENT_ITEM_COPY` keys are mechanically derived from this
 *   tuple so missing or extra keys fail compilation.
 *
 * ## Change discipline
 *
 * WARNING: **Closedness is not fixed cardinality** (`contract-design.md` hard rule 7): the invariant
 * is that this is a **closed** enum (no ad-hoc fifth item elsewhere), not that it must forever have
 * four items. Adding or removing items requires a **human decision** recorded here by decision ID.
 *
 * WARNING: Adding or removing items changes the recording start-gate cardinality (`blocksStart`
 * reads `.options.length`) and the `recording_consent_cells` `CHECK` constraint. Never edit those
 * numbers/values by hand — update this tuple and let the reconciliation tests drive downstream updates.
 */
import { z } from "zod";

/**
 * **Authoritative order** of the four items. The order itself is part of the contract: consent
 * forms render items in this order (`ConsentItemCopy`), and `diffConsentBits` outputs in this order.
 */
export const CONSENT_ITEMS = ["record", "transcript", "ai_analysis", "attribution"] as const;

/**
 * Closed enum form. Both `interview.ConsentKey` and `recording.RecordingConsentItem` alias this.
 *
 * WARNING: **`Key` in the name avoids collision**: `apps/web/lib/mock/entry.ts` already defines
 * `interface ConsentItem` (the UI view model for a consent form row: label / desc / defaultChecked),
 * which is a separate concept. Naming this enum `ConsentItem` triggers `lint-contract-source.mjs`
 * (flagging a duplicate contract type in web; see PR #585). Naming it `ConsentItemKey` avoids the
 * collision and clarifies that it is the **key**, not the item object itself.
 */
export const ConsentItemKey = z.enum(CONSENT_ITEMS);

export type ConsentItemValue = (typeof CONSENT_ITEMS)[number];

/**
 * Per-item booleans. WARNING: **All four false is a valid, complete result**, not a failure state —
 * a participant may decline every item while the interview still proceeds (with recording,
 * transcription, AI analysis, and attribution all disabled).
 *
 * The shape is generated mechanically from `CONSENT_ITEMS` rather than handwritten: handwritten
 * object keys would become another copy of the enum that text scanners might miss, whereas the
 * mapped type `Record<ConsentItemValue, ...>` enforces exact key parity via tsc.
 */
export const ConsentBits = z.object(
  Object.fromEntries(CONSENT_ITEMS.map((k) => [k, z.boolean()])) as {
    [K in ConsentItemValue]: z.ZodBoolean;
  },
).strict();
