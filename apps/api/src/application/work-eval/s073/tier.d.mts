import type { ReadChange, Regulated, Tier } from "../s073-types";

export const minLeadDays: Readonly<Record<Tier, number>>;
export function scoreTier(input: { share: number; pricingChange: boolean; breaking: boolean; regulated: Regulated[];
  changes: ReadChange[] }): { tier: Tier;
  tierTrace: { reach: number; monetization: number; migration: number; regulatory: number; total: number } };
