import type { PinnedSkillContent } from "../agent-run/ports";
import type { ObjectStore } from "../artifact/ports";
import type { TrialRunRow } from "./trial-run-async-ports";

const maxDraftBytes = 262_144;

/** Reads a known output from a trial already located by the org- and actor-scoped store. */
export async function readSourceBoundTrialDraft<Input, Draft>(options: {
  objects: Pick<ObjectStore, "get">;
  actorId: string;
  row: TrialRunRow;
  pinned: PinnedSkillContent;
  expectedName: string;
  isExactPackage: (skill: PinnedSkillContent) => boolean;
  prepareCurrentInput: () => Promise<Input | null>;
  validate: (input: Input, files: readonly { name: string; contentBase64: string }[]) => Draft | null;
}): Promise<Draft | null> {
  const { objects, actorId, row, pinned, expectedName, isExactPackage, prepareCurrentInput, validate } = options;
  if (row.status !== "succeeded" || row.actorId !== actorId ||
      row.versionId !== pinned.versionId || !isExactPackage(pinned) || row.artifacts.length !== 1) return null;
  const [file] = row.artifacts;
  if (!file || file.name !== expectedName || file.sizeBytes < 1 || file.sizeBytes > maxDraftBytes ||
      file.objectKey !== `skill-trial-runs/${row.id}/${expectedName}`) return null;
  try {
    const input = await prepareCurrentInput();
    if (input === null) return null;
    const bytes = await objects.get(file.objectKey);
    if (!bytes || bytes.byteLength !== file.sizeBytes) return null;
    return validate(input, [{ name: expectedName, contentBase64: Buffer.from(bytes).toString("base64") }]);
  } catch {
    return null;
  }
}
