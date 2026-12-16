export * from "./pack-types";
export * from "./workshop-cards";
export * from "./s01-hospitality";
export * from "./s02-education";
export * from "./s03-machinery";

import { S01_HOSPITALITY_PACK } from "./s01-hospitality";
import { S02_EDUCATION_PACK } from "./s02-education";
import { S03_MACHINERY_PACK } from "./s03-machinery";
import type { IndustryMethodPack } from "./pack-types";

export const WAVE1_INDUSTRY_PACKS: readonly IndustryMethodPack[] = [
  S01_HOSPITALITY_PACK,
  S02_EDUCATION_PACK,
  S03_MACHINERY_PACK,
] as const;

export const WAVE1_INDUSTRY_PACKS_BY_CODE = {
  S01: S01_HOSPITALITY_PACK,
  S02: S02_EDUCATION_PACK,
  S03: S03_MACHINERY_PACK,
} as const;
