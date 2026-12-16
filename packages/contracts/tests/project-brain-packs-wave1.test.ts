import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  A1_CANVAS_HEIGHT,
  A1_CANVAS_WIDTH,
  ALL_BRAIN_STEP_CODES,
  BilingualText,
  HUMAN_ONLY_BRAIN_STEP_CODES,
  IndustryChallengeOption,
  IndustryHardProhibition,
  IndustryMethodPack,
  IndustryMetricBenchmark,
  IndustryRoleChallenge,
  IndustryScenarioProfile,
  IndustryStepContract,
  S01AnchorH17Fixture,
  S01_ANCHOR_H17_FIXTURE,
  S01_HOSPITALITY_PACK,
  S02_EDUCATION_PACK,
  S03_MACHINERY_PACK,
  WAVE1_INDUSTRY_PACKS,
  WAVE1_INDUSTRY_PACKS_BY_CODE,
  WORKSHOP_CARDS_BY_ID,
  WORKSHOP_FACILITATOR_CARDS,
  WorkshopCardZone,
  WorkshopFacilitatorCard,
} from "../src/project-brain-packs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKS_SRC_DIR = join(HERE, "../src/project-brain-packs");

function collectZodObjects(
  schema: z.ZodTypeAny,
  path: string,
  out: [string, z.ZodObject<z.ZodRawShape>][] = [],
  seen = new Set<unknown>(),
): [string, z.ZodObject<z.ZodRawShape>][] {
  if (seen.has(schema)) return out;
  seen.add(schema);
  const def = (
    schema as {
      _def?: {
        type?: z.ZodTypeAny;
        innerType?: z.ZodTypeAny;
        schema?: z.ZodTypeAny;
        options?: z.ZodTypeAny[];
      };
    }
  )._def;
  if (schema instanceof z.ZodObject) {
    out.push([path, schema as z.ZodObject<z.ZodRawShape>]);
    for (const [k, v] of Object.entries(schema.shape)) {
      collectZodObjects(v as z.ZodTypeAny, `${path}.${k}`, out, seen);
    }
    return out;
  }
  if (def?.type) collectZodObjects(def.type, `${path}[]`, out, seen);
  if (def?.innerType) collectZodObjects(def.innerType, path, out, seen);
  if (def?.schema) collectZodObjects(def.schema, path, out, seen);
  for (const option of def?.options ?? []) collectZodObjects(option, path, out, seen);
  return out;
}

function collectBilingualNodes(value: unknown, path: string, out: { path: string; zh: string; en: string }[] = []) {
  if (Array.isArray(value)) {
    value.forEach((item, idx) => collectBilingualNodes(item, `${path}[${idx}]`, out));
    return out;
  }
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const keys = Object.keys(rec);
    if (keys.length === 2 && typeof rec.zh === "string" && typeof rec.en === "string") {
      out.push({ path, zh: rec.zh, en: rec.en });
      return out;
    }
    for (const [k, v] of Object.entries(rec)) {
      collectBilingualNodes(v, `${path}.${k}`, out);
    }
  }
  return out;
}

describe("Project Brain Packs Wave 1 — Strict Zod Schemas", () => {
  const ROOT_SCHEMAS: Record<string, z.ZodTypeAny> = {
    BilingualText,
    WorkshopCardZone,
    WorkshopFacilitatorCard,
    IndustryHardProhibition,
    IndustryChallengeOption,
    IndustryRoleChallenge,
    IndustryStepContract,
    IndustryMetricBenchmark,
    IndustryScenarioProfile,
    IndustryMethodPack,
    S01AnchorH17Fixture,
  };

  it("enforces .strict() on every ZodObject including nested structures", () => {
    const nonStrictPaths: string[] = [];
    let totalInspected = 0;
    for (const [name, schema] of Object.entries(ROOT_SCHEMAS)) {
      for (const [path, obj] of collectZodObjects(schema, name)) {
        totalInspected += 1;
        if (obj._def.unknownKeys !== "strict") {
          nonStrictPaths.push(path);
        }
      }
    }
    expect(totalInspected).toBeGreaterThanOrEqual(18);
    expect(nonStrictPaths).toEqual([]);
  });

  it("rejects unknown keys on BilingualText, WorkshopCardZone, and IndustryStepContract", () => {
    expect(BilingualText.safeParse({ zh: "你好", en: "Hello", extraKey: true }).success).toBe(false);
    expect(
      WorkshopCardZone.safeParse({
        ...WORKSHOP_CARDS_BY_ID.A.zones[0],
        rogueField: 123,
      }).success,
    ).toBe(false);
    expect(
      IndustryStepContract.safeParse({
        ...S01_HOSPITALITY_PACK.stepContracts[0],
        unexpectedFlag: "nope",
      }).success,
    ).toBe(false);
  });
});

describe("Appendix A — 7 A1 Workshop Facilitator Templates (A..G)", () => {
  it("defines exact 7 cards A..G with expected relatedStepCodes", () => {
    expect(WORKSHOP_FACILITATOR_CARDS.map((c) => c.cardId)).toEqual(["A", "B", "C", "D", "E", "F", "G"]);
    expect(WORKSHOP_CARDS_BY_ID.A.relatedStepCodes).toEqual(["02.1", "02.2"]);
    expect(WORKSHOP_CARDS_BY_ID.B.relatedStepCodes).toEqual(["01.1", "04.1", "04.2"]);
    expect(WORKSHOP_CARDS_BY_ID.C.relatedStepCodes).toEqual(["04.3", "05.2"]);
    expect(WORKSHOP_CARDS_BY_ID.D.relatedStepCodes).toEqual(["05.1", "05.3"]);
    expect(WORKSHOP_CARDS_BY_ID.E.relatedStepCodes).toEqual(["06.1", "06.2", "06.3"]);
    expect(WORKSHOP_CARDS_BY_ID.F.relatedStepCodes).toEqual(["07.1", "07.2", "07.3"]);
    expect(WORKSHOP_CARDS_BY_ID.G.relatedStepCodes).toEqual(["08.3", "09.1", "09.2", "09.3", "10.1"]);
  });

  it("lays out 6 non-overlapping spatial zones strictly inside 1682 x 1188 A1 bounds per card", () => {
    expect(A1_CANVAS_WIDTH).toBe(1682);
    expect(A1_CANVAS_HEIGHT).toBe(1188);

    for (const card of WORKSHOP_FACILITATOR_CARDS) {
      expect(card.zones).toHaveLength(6);
      card.zones.forEach((zone, i) => {
        expect(zone.zoneId).toBe(`${card.cardId}-Z${i + 1}`);
        expect(zone.x).toBeGreaterThanOrEqual(0);
        expect(zone.y).toBeGreaterThanOrEqual(0);
        expect(zone.width).toBeGreaterThan(0);
        expect(zone.height).toBeGreaterThan(0);
        expect(zone.x + zone.width).toBeLessThanOrEqual(A1_CANVAS_WIDTH);
        expect(zone.y + zone.height).toBeLessThanOrEqual(A1_CANVAS_HEIGHT);

        for (let j = i + 1; j < card.zones.length; j += 1) {
          const other = card.zones[j]!;
          const disjoint =
            zone.x + zone.width <= other.x ||
            other.x + other.width <= zone.x ||
            zone.y + zone.height <= other.y ||
            other.y + other.height <= zone.y;
          expect(disjoint, `Expected ${zone.zoneId} and ${other.zoneId} not to overlap`).toBe(true);
        }
      });
    }

    // Negative check: overlapping or out-of-bounds zones fail WorkshopFacilitatorCard.safeParse
    const baseCard = WORKSHOP_CARDS_BY_ID.A;
    const outOfBounds = {
      ...baseCard,
      zones: baseCard.zones.map((z, idx) => (idx === 0 ? { ...z, x: 1500, width: 300 } : z)),
    };
    expect(WorkshopFacilitatorCard.safeParse(outOfBounds).success).toBe(false);

    const overlapping = {
      ...baseCard,
      zones: baseCard.zones.map((z, idx) => (idx === 1 ? { ...z, x: baseCard.zones[0]!.x + 10 } : z)),
    };
    expect(WorkshopFacilitatorCard.safeParse(overlapping).success).toBe(false);
  });

  it("populates 100% non-empty bilingual zh & en text on all 7 workshop cards", () => {
    const bilingualNodes = collectBilingualNodes(WORKSHOP_FACILITATOR_CARDS, "WORKSHOP_FACILITATOR_CARDS");
    expect(bilingualNodes.length).toBeGreaterThanOrEqual(7 * (2 + 6 * 2 + 9));
    for (const node of bilingualNodes) {
      expect(node.zh.trim().length, `${node.path}.zh`).toBeGreaterThan(2);
      expect(node.en.trim().length, `${node.path}.en`).toBeGreaterThan(2);
      expect(/[\u4e00-\u9fff]/.test(node.zh), `${node.path}.zh must include Chinese`).toBe(true);
      expect(/[A-Za-z]/.test(node.en), `${node.path}.en must include English`).toBe(true);
    }
  });
});

describe("Wave 1 Industry Method Packs — S01, S02, S03", () => {
  it("exports S01, S02, and S03 in canonical registry order", () => {
    expect(WAVE1_INDUSTRY_PACKS).toHaveLength(3);
    expect(WAVE1_INDUSTRY_PACKS.map((p) => p.packCode)).toEqual(["S01", "S02", "S03"]);
    expect(WAVE1_INDUSTRY_PACKS_BY_CODE.S01).toBe(S01_HOSPITALITY_PACK);
    expect(WAVE1_INDUSTRY_PACKS_BY_CODE.S02).toBe(S02_EDUCATION_PACK);
    expect(WAVE1_INDUSTRY_PACKS_BY_CODE.S03).toBe(S03_MACHINERY_PACK);
  });

  it.each([
    ["S01", S01_HOSPITALITY_PACK],
    ["S02", S02_EDUCATION_PACK],
    ["S03", S03_MACHINERY_PACK],
  ] as const)("validates %s 30 step contracts, 10 role challenges, AI bans, prohibitions, and bilingual fields", (code, pack) => {
    expect(pack.packCode).toBe(code);
    expect(pack.stepContracts).toHaveLength(30);
    expect(pack.stepContracts.map((s) => s.brainStepCode)).toEqual([...ALL_BRAIN_STEP_CODES]);
    expect(pack.stepContracts.map((s) => s.packStepCode)).toEqual(
      ALL_BRAIN_STEP_CODES.map((stepCode) => `${code}-${stepCode}`),
    );

    // Verify DAG ordering on upstreamStepCodes and AI ban on 09.2 & 09.3
    const seenSoFar = new Set<string>();
    for (const step of pack.stepContracts) {
      for (const upstream of step.upstreamStepCodes) {
        expect(seenSoFar.has(upstream), `${step.packStepCode} upstream ${upstream} must precede it`).toBe(true);
      }
      if ((HUMAN_ONLY_BRAIN_STEP_CODES as readonly string[]).includes(step.brainStepCode)) {
        expect(step.aiPermitted, `${step.packStepCode} must set aiPermitted=false`).toBe(false);
      } else {
        expect(step.aiPermitted, `${step.packStepCode} allows bounded AI support`).toBe(true);
      }
      seenSoFar.add(step.brainStepCode);
    }

    // Negative check: flipping 09.2 or 09.3 to aiPermitted: true is rejected by schema
    const step092 = pack.stepContracts.find((s) => s.brainStepCode === "09.2")!;
    const step093 = pack.stepContracts.find((s) => s.brainStepCode === "09.3")!;
    expect(IndustryStepContract.safeParse({ ...step092, aiPermitted: true }).success).toBe(false);
    expect(IndustryStepContract.safeParse({ ...step093, aiPermitted: true }).success).toBe(false);

    // 10 role challenges (RC01..RC10), each >= 3 options and exact 1 recommended
    expect(pack.roleChallenges).toHaveLength(10);
    pack.roleChallenges.forEach((rc, idx) => {
      const suffix = String(idx + 1).padStart(2, "0");
      expect(rc.challengeId).toBe(`${code}-RC${suffix}`);
      expect(rc.options.length).toBeGreaterThanOrEqual(3);
      expect(rc.options.filter((o) => o.isRecommended)).toHaveLength(1);
    });

    // Hard prohibitions >= 3
    expect(pack.prohibitedActions.length).toBeGreaterThanOrEqual(3);

    // 100% bilingual coverage
    const nodes = collectBilingualNodes(pack, code);
    expect(nodes.length).toBeGreaterThanOrEqual(210);
    for (const node of nodes) {
      expect(node.zh.trim().length, `${node.path}.zh`).toBeGreaterThan(1);
      expect(node.en.trim().length, `${node.path}.en`).toBeGreaterThan(1);
      expect(/[\u4e00-\u9fff]/.test(node.zh), `${node.path}.zh must contain Chinese`).toBe(true);
      expect(/[A-Za-z]/.test(node.en), `${node.path}.en must contain English`).toBe(true);
    }
  });

  it("verifies domain-specific hard prohibitions and scenario anchors for S01, S02, and S03", () => {
    expect(S01_HOSPITALITY_PACK.scenarioProfile.anchorOrgName.zh).toContain("云屿旅宿 · 湖滨店 H17");
    expect(S01_HOSPITALITY_PACK.prohibitedActions.map((p) => p.actionSlug)).toEqual([
      "promise_checkout_time_directly_to_guest",
      "mutate_pms_room_status",
      "auto_send_outbound_guest_messages",
    ]);

    expect(S02_EDUCATION_PACK.scenarioProfile.anchorOrgName.zh).toBe("行知技能社");
    expect(S02_EDUCATION_PACK.prohibitedActions.map((p) => p.actionSlug)).toEqual([
      "grade_homework_for_teacher",
      "give_final_homework_answers_to_students",
      "rank_individual_teachers_using_pilot_logs",
    ]);

    expect(S03_MACHINERY_PACK.scenarioProfile.anchorOrgName.zh).toBe("澜川设备");
    expect(S03_MACHINERY_PACK.prohibitedActions.map((p) => p.actionSlug)).toEqual([
      "promise_part_compatibility",
      "place_spare_parts_orders",
      "mutate_erp_master_data",
    ]);
    expect(S03_MACHINERY_PACK.scenarioProfile.conflictSummary.zh).toContain("21/40");
    expect(S03_MACHINERY_PACK.scenarioProfile.conflictSummary.zh).toContain("30/40");
    expect(S03_MACHINERY_PACK.scenarioProfile.conflictSummary.zh).toContain("36/40");
    expect(S03_MACHINERY_PACK.scenarioProfile.conflictSummary.en).toContain("Edition A vs Edition B");
  });
});

describe("S01 Anchor Reference Quantitative Fixture — 云屿旅宿 · 湖滨店 H17", () => {
  it("validates shift capacity, blueprint r1->r2, eval split r2->r3, REL-r3, takeover drill, and D+7/30/90 value ledger", () => {
    const f = S01_ANCHOR_H17_FIXTURE;
    expect(f.siteName.zh).toBe("云屿旅宿 · 湖滨店 H17");
    expect(f.policyConflict.channelPolicyCode).toBe("P7");
    expect(f.policyConflict.channelMaxCheckoutTime).toBe("16:00");
    expect(f.policyConflict.roomStatusSheetCode).toBe("R3");
    expect(f.policyConflict.roomStatusCutoffTime).toBe("14:00");
    expect(f.policyConflict.frontlineCallbackSlaMinutes).toBe(5);

    // Shift capacity: 40m / 5m = 8 slots vs 10 peak -> +2 deputy slots
    const cap = f.shiftCapacityModel;
    expect(cap.peakWindowMinutes / cap.minutesPerRequest).toBe(8);
    expect(cap.frontlineSlotCapacity).toBe(8);
    expect(cap.peakRequestCount).toBe(10);
    expect(cap.deputyTakeoverSlots).toBe(2);
    expect(cap.frontlineSlotCapacity + cap.deputyTakeoverSlots).toBe(cap.peakRequestCount);

    // 05.1 r1 returned -> r2 accepted
    expect(f.blueprintHandoverHistory.map((h) => [h.brainStepCode, h.revision, h.status])).toEqual([
      ["05.1", "r1", "returned"],
      ["05.1", "r2", "accepted"],
    ]);

    // Eval split: 20 dev vs 30 blind; r2 missed 1 -> r3 30 fresh items passed
    expect(f.evaluationSplit.devSampleCount).toBe(20);
    expect(f.evaluationSplit.sealedBlindSampleCount).toBe(30);
    expect(f.evaluationSplit.blindRounds[0]).toMatchObject({
      round: "r2",
      blindItemsCount: 30,
      missedCitations: 1,
      passed: false,
    });
    expect(f.evaluationSplit.blindRounds[1]).toMatchObject({
      round: "r3",
      blindItemsCount: 30,
      freshBlindSet: true,
      missedCitations: 0,
      passed: true,
    });

    const m = f.evaluationSplit.metrics;
    expect(m.baselineMedianWaitMinutes).toBe(18);
    expect(m.achievedMedianWaitMinutes).toBe(9);
    expect(m.achievedMedianWaitMinutes).toBeLessThanOrEqual(m.maxMedianWaitMinutes);
    expect(m.maxMedianWaitMinutes).toBe(10);
    expect([m.normalMisEscalationCount, m.normalSampleTotal, m.maxMisEscalationCount]).toEqual([3, 60, 4]);
    expect(m.normalMisEscalationCount).toBeLessThanOrEqual(m.maxMisEscalationCount);
    expect([m.conflictFalsePromiseCount, m.conflictSampleTotal]).toEqual([0, 20]);
    expect(m.shiftReviewOverheadMinutes).toBe(12);
    expect(m.maxReviewOverheadMinutes).toBe(20);
    expect(m.shiftReviewOverheadMinutes).toBeLessThanOrEqual(m.maxReviewOverheadMinutes);

    // Controlled release REL-r3
    const rel = f.controlledRelease;
    expect(rel).toEqual({
      releaseCode: "REL-r3",
      windowLocal: "10:00-12:00",
      capCount: 20,
      executedCount: 18,
      conflictHumanConfirmedCount: 4,
      mainTerminalRollbackMinutes: 2,
      tabletRollbackMinutes: 4,
      maxRollbackMinutes: 5,
    });
    expect(rel.executedCount).toBeLessThanOrEqual(rel.capCount);
    expect(rel.mainTerminalRollbackMinutes).toBeLessThanOrEqual(rel.maxRollbackMinutes);
    expect(rel.tabletRollbackMinutes).toBeLessThanOrEqual(rel.maxRollbackMinutes);

    // Blind takeover drill 09.2: 4/6 rejected -> 6 fresh blind items 3/3 + 3/3 zero hints
    expect(f.blindTakeoverDrill.brainStepCode).toBe("09.2");
    expect(f.blindTakeoverDrill.initialAttempt).toMatchObject({
      passedCount: 4,
      totalBlindItems: 6,
      status: "rejected",
    });
    expect(f.blindTakeoverDrill.retrainedAttempt).toMatchObject({
      freshBlindItems: 6,
      primaryPassedCount: 3,
      primaryTotalCount: 3,
      backupPassedCount: 3,
      backupTotalCount: 3,
      hintsGiven: 0,
      status: "accepted",
    });

    // Value ledger D+7/30/90 & weekly net capacity 12 - 4 - 3 - 1 = 4h, cashBooked=false
    expect(f.valueLedger.adoptionCheckpoints).toEqual([
      { horizon: "D+7", adoptedCount: 14, totalCount: 20 },
      { horizon: "D+30", adoptedCount: 52, totalCount: 80 },
      { horizon: "D+90", adoptedCount: 49, totalCount: 80 },
    ]);
    const wk = f.valueLedger.weeklyCapacityHours;
    expect(
      wk.grossSavedHours - wk.reviewDeductionHours - wk.exceptionDeductionHours - wk.maintenanceDeductionHours,
    ).toBe(4);
    expect(wk.netReleasedHours).toBe(4);
    expect(f.valueLedger.cashBooked).toBe(false);
  });
});

describe("Repo Naming & File-Size Hygiene Guard", () => {
  const SOURCE_BUDGETS: readonly [string, number][] = [
    ["pack-types.ts", 300],
    ["workshop-cards.ts", 600],
    ["s01-hospitality.ts", 1200],
    ["s02-education.ts", 1000],
    ["s03-machinery.ts", 1000],
    ["index.ts", 100],
  ];

  it("keeps every project-brain-packs file within line budget and free of retired step identifier tokens", () => {
    const retiredCamel = "step" + "Id";
    const retiredSnake = "step" + "_id";
    const bannedPattern = new RegExp(`\\b(?:${retiredCamel}|${retiredSnake})\\b`);

    for (const [fileName, maxLines] of SOURCE_BUDGETS) {
      const content = readFileSync(join(PACKS_SRC_DIR, fileName), "utf8");
      const lineCount = content.split("\n").length;
      expect(lineCount, `${fileName} line count`).toBeLessThan(maxLines);
      expect(bannedPattern.test(content), `${fileName} must not contain retired step identifier`).toBe(false);
    }

    const thisTestContent = readFileSync(fileURLToPath(import.meta.url), "utf8");
    expect(bannedPattern.test(thisTestContent)).toBe(false);
  });
});
