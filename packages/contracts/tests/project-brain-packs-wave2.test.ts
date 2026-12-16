import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  ALL_BRAIN_STEP_CODES,
  BilingualText,
  HUMAN_ONLY_BRAIN_STEP_CODES,
  INDUSTRY_PACKS_S04_TO_S10,
  INDUSTRY_PACKS_S04_TO_S10_BY_CODE,
  IndustryChallengeOption,
  IndustryHardProhibition,
  IndustryMethodPack,
  IndustryMetricBenchmark,
  IndustryPackSpec,
  IndustryRoleChallenge,
  IndustryScenarioProfile,
  IndustryStepContract,
  IndustryStepSpec,
  S04_RETAIL_PACK,
  S05_CROSSBORDER_PACK,
  S06_DINING_PACK,
  S07_LOGISTICS_PACK,
  S08_SOFTWARE_PACK,
  S09_TOURISM_PACK,
  S10_PROPERTY_PACK,
} from "../src/project-brain-packs/catalog-s04-s10";

const TESTS_DIR = dirname(fileURLToPath(import.meta.url));
const PACKS_DIR = join(TESTS_DIR, "../src/project-brain-packs");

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
  if (def?.schema) collectZodObjects(def.schema, path, out, seen);
  if (def?.type) collectZodObjects(def.type, `${path}[]`, out, seen);
  if (def?.innerType) collectZodObjects(def.innerType, path, out, seen);
  for (const opt of def?.options ?? []) collectZodObjects(opt, path, out, seen);
  return out;
}

function collectBilingualNodes(
  node: unknown,
  path: string,
  out: { path: string; zh: string; en: string }[] = [],
): { path: string; zh: string; en: string }[] {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    node.forEach((item, idx) => collectBilingualNodes(item, `${path}[${idx}]`, out));
    return out;
  }
  const rec = node as Record<string, unknown>;
  const keys = Object.keys(rec);
  if (keys.length === 2 && typeof rec.zh === "string" && typeof rec.en === "string") {
    out.push({ path, zh: rec.zh, en: rec.en });
    return out;
  }
  for (const [k, v] of Object.entries(rec)) {
    collectBilingualNodes(v, `${path}.${k}`, out);
  }
  return out;
}

describe("Project Brain Industry Packs Wave 2 (S04..S10)", () => {
  it("exports exactly 7 packs (S04..S10) totaling 210 step contracts and 70 role challenges", () => {
    expect(INDUSTRY_PACKS_S04_TO_S10).toHaveLength(7);
    expect(INDUSTRY_PACKS_S04_TO_S10.map((p) => p.packCode)).toEqual([
      "S04", "S05", "S06", "S07", "S08", "S09", "S10",
    ]);

    const totalSteps = INDUSTRY_PACKS_S04_TO_S10.reduce(
      (sum, pack) => sum + pack.stepContracts.length,
      0,
    );
    const totalChallenges = INDUSTRY_PACKS_S04_TO_S10.reduce(
      (sum, pack) => sum + pack.roleChallenges.length,
      0,
    );
    expect(totalSteps).toBe(210);
    expect(totalChallenges).toBe(70);

    for (const code of ["S04", "S05", "S06", "S07", "S08", "S09", "S10"]) {
      expect(INDUSTRY_PACKS_S04_TO_S10_BY_CODE[code]?.packCode).toBe(code);
    }
  });

  it("enforces .strict() on every nested ZodObject across pack-types-s04-s10", () => {
    const schemas: [string, z.ZodTypeAny][] = [
      ["BilingualText", BilingualText],
      ["IndustryHardProhibition", IndustryHardProhibition],
      ["IndustryChallengeOption", IndustryChallengeOption],
      ["IndustryRoleChallenge", IndustryRoleChallenge],
      ["IndustryStepContract", IndustryStepContract],
      ["IndustryStepSpec", IndustryStepSpec],
      ["IndustryMetricBenchmark", IndustryMetricBenchmark],
      ["IndustryScenarioProfile", IndustryScenarioProfile],
      ["IndustryMethodPack", IndustryMethodPack],
      ["IndustryPackSpec", IndustryPackSpec],
    ];

    const loosePaths: string[] = [];
    let inspectedCount = 0;
    for (const [name, schema] of schemas) {
      const found = collectZodObjects(schema, name);
      inspectedCount += found.length;
      for (const [path, obj] of found) {
        if (obj._def.unknownKeys !== "strict") {
          loosePaths.push(path);
        }
      }
    }
    expect(inspectedCount).toBeGreaterThanOrEqual(15);
    expect(loosePaths).toEqual([]);

    // Negative assertion: unknown keys at root and nested levels must fail .strict() parsing
    expect(
      BilingualText.safeParse({ zh: "测试", en: "Test", extraField: true }).success,
    ).toBe(false);
    expect(
      IndustryPackSpec.safeParse({ ...S04_RETAIL_PACK, unexpectedRootKey: "drift" }).success,
    ).toBe(false);
    expect(
      IndustryStepSpec.safeParse({
        ...S04_RETAIL_PACK.stepContracts[0],
        unexpectedNestedKey: 123,
      }).success,
    ).toBe(false);
  });

  it("validates all 7 packs with canonical 01.1..10.3 ordering, DAG upstreams, and human-only 09.2/09.3 gates", () => {
    const stepIndex = new Map<string, number>(
      ALL_BRAIN_STEP_CODES.map((code, idx) => [code, idx]),
    );

    for (const pack of INDUSTRY_PACKS_S04_TO_S10) {
      const parsed = IndustryMethodPack.safeParse(pack);
      expect(parsed.success, `Zod parse failed for ${pack.packCode}`).toBe(true);

      expect(pack.stepContracts.map((s) => s.brainStepCode)).toEqual([...ALL_BRAIN_STEP_CODES]);

      for (const contract of pack.stepContracts) {
        expect(contract.packStepCode).toBe(`${pack.packCode}-${contract.brainStepCode}`);
        expect(contract.brainStepCode.startsWith(`${contract.phaseCode}.`)).toBe(true);

        const currIdx = stepIndex.get(contract.brainStepCode)!;
        for (const upstream of contract.upstreamStepCodes) {
          const upIdx = stepIndex.get(upstream)!;
          expect(upIdx).toBeLessThan(currIdx);
        }

        if ((HUMAN_ONLY_BRAIN_STEP_CODES as readonly string[]).includes(contract.brainStepCode)) {
          expect(
            contract.aiPermitted,
            `${contract.packStepCode} must enforce aiPermitted === false`,
          ).toBe(false);
        } else {
          expect(contract.aiPermitted).toBe(true);
        }
      }

      const expectedChallengeIds = Array.from(
        { length: 10 },
        (_, i) => `${pack.packCode}-RC${String(i + 1).padStart(2, "0")}`,
      );
      expect(pack.roleChallenges.map((rc) => rc.challengeId)).toEqual(expectedChallengeIds);

      for (const rc of pack.roleChallenges) {
        expect(rc.options.length).toBeGreaterThanOrEqual(3);
        expect(rc.options.filter((o) => o.isRecommended)).toHaveLength(1);
      }
    }

    // Negative assertion: attempting to enable AI on 09.2 or 09.3 must fail schema validation
    const step092 = S04_RETAIL_PACK.stepContracts.find((s) => s.brainStepCode === "09.2")!;
    const step093 = S10_PROPERTY_PACK.stepContracts.find((s) => s.brainStepCode === "09.3")!;
    expect(IndustryStepContract.safeParse({ ...step092, aiPermitted: true }).success).toBe(false);
    expect(IndustryStepContract.safeParse({ ...step093, aiPermitted: true }).success).toBe(false);

    // Negative assertion: 0 or 2 recommended options on a role challenge must fail validation
    const sampleRc = S05_CROSSBORDER_PACK.roleChallenges[0]!;
    expect(
      IndustryRoleChallenge.safeParse({
        ...sampleRc,
        options: sampleRc.options.map((o) => ({ ...o, isRecommended: false })),
      }).success,
    ).toBe(false);
    expect(
      IndustryRoleChallenge.safeParse({
        ...sampleRc,
        options: sampleRc.options.map((o) => ({ ...o, isRecommended: true })),
      }).success,
    ).toBe(false);
  });

  it("ensures every BilingualText node across all 7 packs has non-empty distinct zh and en strings", () => {
    const bilingualNodes = collectBilingualNodes(INDUSTRY_PACKS_S04_TO_S10, "packs");
    // 7 packs * (30 steps * 6 bilingual fields + 10 challenges * ~6 bilingual fields + profile + prohibitions) > 1,700 nodes
    expect(bilingualNodes.length).toBeGreaterThan(1700);

    const cjkRegex = /[\u4e00-\u9fff]/;
    const latinRegex = /[A-Za-z]/;

    for (const node of bilingualNodes) {
      expect(node.zh.trim().length, `Empty zh at ${node.path}`).toBeGreaterThan(0);
      expect(node.en.trim().length, `Empty en at ${node.path}`).toBeGreaterThan(0);
      expect(node.zh, `Identical zh/en at ${node.path}`).not.toBe(node.en);
      expect(cjkRegex.test(node.zh), `Missing Chinese characters at ${node.path}.zh`).toBe(true);
      expect(latinRegex.test(node.en), `Missing English letters at ${node.path}.en`).toBe(true);
    }
  });

  it("verifies anchor realities and hard prohibitions for each of S04 through S10", () => {
    // S04 Brick-and-Mortar Retail (Shiguang Department Store)
    const s04Json = JSON.stringify(S04_RETAIL_PACK);
    expect(S04_RETAIL_PACK.scenarioProfile.anchorOrgName.zh).toContain("拾光百货");
    expect(s04Json).toContain("0/40");
    expect(s04Json).toContain("1/30");
    expect(s04Json).toContain("2/30");
    expect(S04_RETAIL_PACK.prohibitedActions.map((p) => p.actionSlug)).toEqual([
      "lock_or_mutate_pos_erp_inventory",
      "send_shopper_pickup_notifications_directly",
      "promise_pickup_availability_without_counter_check",
    ]);

    // S05 Cross-Border Trade (Yuanting Home Furnishings)
    const s05Json = JSON.stringify(S05_CROSSBORDER_PACK);
    expect(S05_CROSSBORDER_PACK.scenarioProfile.anchorOrgName.zh).toContain("远汀家居");
    expect(s05Json).toContain("120");
    expect(s05Json).toContain("96");
    expect(s05Json).toContain("24");
    expect(s05Json).toContain("0/24");
    expect(s05Json).toContain("2/16");
    expect(S05_CROSSBORDER_PACK.prohibitedActions.map((p) => p.actionSlug)).toEqual([
      "edit_erp_or_trade_orders",
      "send_external_buyer_confirmations",
      "sign_customs_or_shipping_documents",
      "issue_customs_tariff_rulings",
    ]);

    // S06 Chain Dining (Sanhe Bistro)
    const s06Json = JSON.stringify(S06_DINING_PACK);
    expect(S06_DINING_PACK.scenarioProfile.anchorOrgName.zh).toContain("三禾小馆");
    expect(s06Json).toContain("2/100");
    expect(S06_DINING_PACK.prohibitedActions.map((p) => p.actionSlug)).toEqual([
      "alter_kitchen_prep_orders_automatically",
      "auto_purchase_ingredients",
      "rank_or_penalize_individual_staff",
    ]);

    // S07 Warehousing & Logistics (Beiling Logistics)
    const s07Json = JSON.stringify(S07_LOGISTICS_PACK);
    expect(S07_LOGISTICS_PACK.scenarioProfile.anchorOrgName.zh).toContain("北岭仓配");
    expect(s07Json).toContain("18");
    expect(s07Json).toContain("12");
    expect(S07_LOGISTICS_PACK.prohibitedActions.map((p) => p.actionSlug)).toEqual([
      "sign_parcel_receipt_or_pod_for_humans",
      "unauthorized_carrier_rerouting",
      "declare_parcels_lost",
    ]);

    // S08 Enterprise Software (Jianzhan Collaboration)
    const s08Json = JSON.stringify(S08_SOFTWARE_PACK);
    expect(S08_SOFTWARE_PACK.scenarioProfile.anchorOrgName.zh).toContain("简栈协作");
    expect(s08Json).toContain("Space");
    expect(s08Json).toContain("Project");
    expect(s08Json).toContain("Unknown");
    expect(s08Json).toContain("28/30");
    expect(S08_SOFTWARE_PACK.prohibitedActions.map((p) => p.actionSlug)).toEqual([
      "access_unsealed_or_sealed_blind_answer_keys",
      "count_unverified_or_uncited_answers_as_correct",
      "mutate_tenant_feature_flags_or_billing_plans",
    ]);

    // S09 Cultural & Tourism Venues (Manyou Venues)
    const s09Json = JSON.stringify(S09_TOURISM_PACK);
    expect(S09_TOURISM_PACK.scenarioProfile.anchorOrgName.zh).toContain("漫游展馆");
    expect(s09Json).toContain("0/30");
    expect(s09Json).toContain("2m");
    expect(s09Json).toContain("4m");
    expect(S09_TOURISM_PACK.prohibitedActions.map((p) => p.actionSlug)).toEqual([
      "alter_ticketing_or_showtime_schedules",
      "issue_refunds_or_tickets",
      "widen_pilot_directly_to_public_social_channels",
    ]);

    // S10 Commercial Property (Qingjie Property)
    const s10Json = JSON.stringify(S10_PROPERTY_PACK);
    expect(S10_PROPERTY_PACK.scenarioProfile.anchorOrgName.zh).toContain("青阶物业");
    expect(s10Json).toContain("North");
    expect(s10Json).toContain("South");
    expect(s10Json).toContain("6/6");
    expect(s10Json).toContain("3/3");
    expect(S10_PROPERTY_PACK.prohibitedActions.map((p) => p.actionSlug)).toEqual([
      "complete_blind_takeover_drills_on_behalf_of_client_staff",
      "auto_close_tenant_work_orders",
      "extend_external_consultant_access_past_handover",
    ]);
  });

  it("keeps every Wave 2 source file strictly within its modular line budget", () => {
    const budgets: [string, number][] = [
      ["pack-types-s04-s10.ts", 200],
      ["s04-retail.ts", 900],
      ["s05-crossborder.ts", 900],
      ["s06-dining.ts", 900],
      ["s07-logistics.ts", 900],
      ["s08-software.ts", 900],
      ["s09-tourism.ts", 900],
      ["s10-property.ts", 900],
      ["catalog-s04-s10.ts", 100],
    ];

    for (const [filename, maxLines] of budgets) {
      const content = readFileSync(join(PACKS_DIR, filename), "utf8");
      const lineCount = content.split("\n").length;
      expect(lineCount, `${filename} exceeded ${maxLines} lines (${lineCount})`).toBeLessThan(
        maxLines,
      );
    }
  });
});
