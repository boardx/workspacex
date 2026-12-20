/**
 * Consulting PII & Sensitive Data Privacy Guard (Big-Four Security & Privacy Standard).
 *
 * Automatically detects and masks high-risk PII before content is persisted onto
 * consulting sticky notes, sent to AI reasoning prompts, or rendered into A4/A3/A1
 * print/PDF deliverables:
 *  - Mainland China 11-digit mobile numbers -> 138****8888
 *  - 18-digit Resident ID numbers -> 3101**********1234
 *  - 16–19-digit Bank Card / Corporate Account numbers -> 6222 **** **** 8899
 *  - Email addresses -> a***@domain.com
 */

export interface PrivacyRedactionResult {
  readonly sanitized: string;
  readonly redactedCount: number;
  readonly categories: readonly ("mobile" | "id_card" | "bank_card" | "email")[];
}

const ID_CARD_RE = /\b([1-9]\d{3})\d{10}(\d{3}[\dXx])\b/g;
const BANK_CARD_RE = /\b(\d{4})[\s-]?\d{4}[\s-]?\d{4}[\s-]?(\d{4,7})\b/g;
const MOBILE_RE = /(?<!\d)(1[3-9]\d)\d{4}(\d{4})(?!\d)/g;
const EMAIL_RE = /\b([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*(@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;

const MASK_4 = "*".repeat(4);
const MASK_10 = "*".repeat(10);
const MASK_3 = "*".repeat(3);

export function redactConsultingPii(input: string): PrivacyRedactionResult {
  if (!input) {
    return { sanitized: input, redactedCount: 0, categories: [] };
  }
  let out = input;
  let redactedCount = 0;
  const categories = new Set<"mobile" | "id_card" | "bank_card" | "email">();

  out = out.replace(ID_CARD_RE, (_m, head: string, tail: string) => {
    redactedCount += 1;
    categories.add("id_card");
    return `${head}${MASK_10}${tail}`;
  });

  out = out.replace(BANK_CARD_RE, (_m, head: string, tail: string) => {
    redactedCount += 1;
    categories.add("bank_card");
    return `${head} ${MASK_4} ${MASK_4} ${tail.slice(-4)}`;
  });

  out = out.replace(MOBILE_RE, (_m, head: string, tail: string) => {
    redactedCount += 1;
    categories.add("mobile");
    return `${head}${MASK_4}${tail}`;
  });

  out = out.replace(EMAIL_RE, (_m, first: string, domain: string) => {
    redactedCount += 1;
    categories.add("email");
    return `${first}${MASK_3}${domain}`;
  });

  return {
    sanitized: out,
    redactedCount,
    categories: [...categories],
  };
}

export function auditWorkbenchPrivacy(
  texts: readonly string[],
): { readonly totalRedacted: number; readonly clean: boolean } {
  let totalRedacted = 0;
  for (const t of texts) {
    totalRedacted += redactConsultingPii(t).redactedCount;
  }
  return { totalRedacted, clean: totalRedacted === 0 };
}
