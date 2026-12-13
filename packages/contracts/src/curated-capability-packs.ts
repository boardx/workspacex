/**
 * Contract bundle `curated-capability-packs` artifact #3 (ADR-023 form A).
 *
 * This bundle does **not** add or modify any schema (confirmed item-by-item in design-signoff.md #3:
 * request still has only `packId`/`packVersion`/`idempotencyKey`, success body is still
 * `SkillStarterImportResult`, and failure still uses the five existing codes). The sole API source
 * of truth is `wave2Runtime.operations.importSkillStarterPack` in `wave2-runtime.ts`.
 *
 * This file is a **named pointer** (re-exporting the same objects), not a second declaration —
 * any schema changes must be made in `wave2-runtime.ts`; standalone `z.object` definitions are
 * never permitted here.
 */
export {
  SkillStarterPackFile,
  SkillStarterPackEntry,
  UnsignedSkillStarterPack,
  SkillStarterPack,
  SkillStarterImportError,
  SkillStarterImportResult,
} from "./wave2-runtime";
