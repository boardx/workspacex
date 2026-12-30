/** Read at request time on the server so Home and Billing always use the same subscription contract. */
export function personalPricingEnabled(): boolean {
  return process.env.BILLING_PERSONAL_PRICING_UI_ENABLED === "true";
}
