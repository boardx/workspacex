import { isDeepStrictEqual } from "node:util";
import { BankMonthEndCloseInput, BankMonthEndCloseOutput, BoundMonthEndCloseRequest, CutoffMonthEndCloseInput, CutoffMonthEndCloseOutput, MonthEndCutoffEvidence, MonthEndBankEvidence, MonthEndCloseCheck } from "@repo/contracts/month-end-close-candidate";
import { z } from "zod";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import { readS084BankControl } from "../work-content/read-s084-bank-control";
import { readS084CutoffControl } from "../work-content/read-s084-cutoff-control";
import { monthEndCloseTrialScript, prepareMonthEndCloseTrial } from "./prepare-month-end-close-trial";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "0c667736b17011053fb393a479357ea124fd88255c1c1b5bfc8b4e8366534b9b";
const cutoffDigest = "21ff070a6d702dbf2d14914549027a9d4bdac591b31a3c26028e7360458a1a48";
const bankLocator = MonthEndBankEvidence.shape.sourceRefs.shape.bank.omit({ anchor: true });
const request = BoundMonthEndCloseRequest.extend({
  compatibility: z.literal("S084-finance-with-bank-v1"),
  bankControl: z.object({ accountId: MonthEndBankEvidence.shape.accountId, bank: bankLocator, ledger: bankLocator }).strict().nullable(),
});

const cutoffRequest = request.extend({
  compatibility: z.literal("S084-finance-with-cutoff-v1"),
  cutoff: MonthEndCutoffEvidence.shape.source.nullable(),
});

export function bankMonthEndCloseProfile(skill: PinnedSkillContent): "bank" | "cutoff" | null {
  const pkg = skill.package;
  if (skill.stableName !== "month-end-close" || pkg?.versionId !== skill.versionId) return null;
  const digest =
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    })));
  return digest === candidateDigest ? "bank" : digest === cutoffDigest ? "cutoff" : null;
}

export function isExactBankMonthEndCloseCandidate(skill: PinnedSkillContent): boolean {
  return bankMonthEndCloseProfile(skill) === "bank";
}

export async function prepareBankMonthEndCloseTrial(
  deps: Parameters<typeof prepareMonthEndCloseTrial>[0],
  projectPolicy: SyntheticTrialProject | undefined,
  actor: Parameters<typeof prepareMonthEndCloseTrial>[1],
  sampleInput: string,
  profile: NonNullable<ReturnType<typeof bankMonthEndCloseProfile>> = "bank",
) {
  try {
    const selected = (profile === "bank" ? request : cutoffRequest).parse(JSON.parse(sampleInput));
    const { projectId, reconciliation, bankControl } = selected;
    const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
    if (trusted?.projectId !== projectId) return null;
    const base = await prepareMonthEndCloseTrial(deps, actor, JSON.stringify({
      compatibility: "S084-finance-reconciliation-v1", projectId, reconciliation,
    }));
    if (!base) return null;
    const bankEvidence = bankControl && await readS084BankControl(
      projectPolicy, deps.sources, actor, { ...bankControl, projectId, period: base.period },
    );
    if (bankControl && !bankEvidence) return null;
    if (!("cutoff" in selected)) return BankMonthEndCloseInput.parse({ ...base, bankEvidence });
    const cutoffEvidence = selected.cutoff && await readS084CutoffControl(
      projectPolicy, deps.sources, actor, { projectId, period: base.period, snapshot: selected.cutoff },
    );
    if (selected.cutoff && !cutoffEvidence) return null;
    return CutoffMonthEndCloseInput.parse({ ...base, bankEvidence, cutoffEvidence });
  } catch {
    return null;
  }
}

export function bankMonthEndCloseTrialScript(input: z.infer<typeof BankMonthEndCloseInput>) {
  return monthEndCloseTrialScript(input);
}

type CloseTrialInput = z.infer<typeof BankMonthEndCloseInput> | z.infer<typeof CutoffMonthEndCloseInput>;

export function matchesBankMonthEndCloseOutput(
  input: CloseTrialInput,
  files: readonly { readonly name: string; readonly sizeBytes: number; readonly contentBase64: string }[],
): boolean {
  const [file] = files;
  if (files.length !== 1 || file?.name !== "month-end-checklist-draft.json") return false;
  const bytes = Buffer.from(file.contentBase64, "base64");
  if (bytes.length !== file.sizeBytes) return false;
  try {
    const raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    const result = ("cutoffEvidence" in input ? CutoffMonthEndCloseOutput : BankMonthEndCloseOutput).parse(raw);
    const cutoff = "cutoffEvidence" in input ? input.cutoffEvidence : null;
    if ("cutoffEvidence" in result && !isDeepStrictEqual(result.cutoffEvidence, cutoff)) return false;
    const { bankEvidence } = input;
    if (result.period !== input.period ||
        !isDeepStrictEqual(result.financeEvidence, input.financeEvidence) ||
        !isDeepStrictEqual(result.bankEvidence, bankEvidence)) return false;
    const expectedChecks = MonthEndCloseCheck.options.map(check => {
      const control = check === "bank-reconciliation" ? bankEvidence : check === "cutoff-review" ? cutoff : null;
      const state = control?.state ?? "missing";
      const proposedAction = state === "evidence-ready" ? "review-evidence" : state === "unknown" ? "clarify-open-count"
        : state === "open-exceptions" ? "resolve-open-exceptions" : "obtain-current-evidence";
      return {
        check, state, proposedAction, openExceptionCount: state === "evidence-ready" ? 0 : null,
        currentEvidenceIds: !control ? [] : control.check === "bank-reconciliation"
          ? [control.sourceRefs.bank.versionId, control.sourceRefs.ledger.versionId] : [control.source.versionId],
        staleEvidenceIds: [],
      };
    });
    const ready = expectedChecks.filter(row => row.state === "evidence-ready").length;
    const summary = cutoff !== null
      ? `${ready} of 4 monthly close controls are ready for human review. Remaining controls need evidence or resolution.`
      : bankEvidence === null ? "0 of 4 required checks have current evidence with no open exceptions reported."
      : bankEvidence.state === "evidence-ready" ? "Bank evidence is ready for review. Three independent controls still need evidence."
        : "Bank evidence needs reconciliation or clarification. Three independent controls still need evidence.";
    return result.summary === summary && isDeepStrictEqual(result.checks, expectedChecks) &&
      isDeepStrictEqual(result.riskFlags, expectedChecks.filter(row => row.state !== "evidence-ready").map(({ check, state }) => ({ check, state })));
  } catch {
    return false;
  }
}
