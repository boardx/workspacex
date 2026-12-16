import { type IndustryMethodPack } from "./pack-types-s04-s10";
import { S04_RETAIL_PACK } from "./s04-retail";
import { S05_CROSSBORDER_PACK } from "./s05-crossborder";
import { S06_DINING_PACK } from "./s06-dining";
import { S07_LOGISTICS_PACK } from "./s07-logistics";
import { S08_SOFTWARE_PACK } from "./s08-software";
import { S09_TOURISM_PACK } from "./s09-tourism";
import { S10_PROPERTY_PACK } from "./s10-property";

export * from "./pack-types-s04-s10";
export {
  S04_RETAIL_PACK,
  S05_CROSSBORDER_PACK,
  S06_DINING_PACK,
  S07_LOGISTICS_PACK,
  S08_SOFTWARE_PACK,
  S09_TOURISM_PACK,
  S10_PROPERTY_PACK,
};

export const INDUSTRY_PACKS_S04_TO_S10: readonly IndustryMethodPack[] = [
  S04_RETAIL_PACK,
  S05_CROSSBORDER_PACK,
  S06_DINING_PACK,
  S07_LOGISTICS_PACK,
  S08_SOFTWARE_PACK,
  S09_TOURISM_PACK,
  S10_PROPERTY_PACK,
] as const;

export const INDUSTRY_PACKS_S04_TO_S10_BY_CODE: Readonly<Record<string, IndustryMethodPack>> = {
  S04: S04_RETAIL_PACK,
  S05: S05_CROSSBORDER_PACK,
  S06: S06_DINING_PACK,
  S07: S07_LOGISTICS_PACK,
  S08: S08_SOFTWARE_PACK,
  S09: S09_TOURISM_PACK,
  S10: S10_PROPERTY_PACK,
};
