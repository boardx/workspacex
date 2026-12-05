export type S190Locale = "zh-CN" | "en-US";
export type ArticleType = "how-to" | "troubleshooting" | "known-issue" | "faq";
export type ConfirmationKind = "support-reproduced" | "customer-confirmed" | "engineering-confirmed";
export type Category = "customer-name" | "account-id" | "user-data" | "internal-ticket-id" | "staff-name" | "other-customer";
type Visibility = "public" | "internal";
type Applicable = { productAreas: string[]; versionRange: string; deployment: "saas" | "on-prem" | "both" | "unknown"; edition?: string };
type Section = { kind: "prerequisites" | "symptom" | "cause" | "steps" | "verification" | "workaround" | "escalate-when" | "related"; content: string;
  altText?: string; imageRequired?: boolean; destructive?: boolean; rollback?: string };
export type ArticleContent = { title: string; opening: string; searchTerms: string[]; sections: Section[] };
export type KnownIssue = { fixStatus: "investigating" | "fix-scheduled" | "fixed-in-version"; workaround?: string; expiresWhen?: string };
export type Input = {
  mode: "from-resolution" | "from-faq-pattern"; audience: "customer" | "support-agent" | "both"; locale: S190Locale;
  resolution?: { ticketIds: string[]; s011Ref?: string; resolutionStatement: string; confirmedBy?: { kind: ConfirmationKind; ref: string } };
  pattern?: { ticketIds: string[]; windowDays: number };
  existingArticles?: { articleId: string; visibility: Visibility; sourceRecordRef: string }[];
  thread?: { messageId: string; text: string; at: string }[];
  policy?: { minRepeat?: number; redactionPolicyRef?: string; articleTemplateRef?: string };
};
export type KbArtifact =
  | { kind: "kb-ticket"; ticketId: string; topic: string; reportedAt: string; confirmationRef?: string }
  | { kind: "kb-confirmation"; runId: string; topic: string; ticketIds: string[]; confirmationKind: ConfirmationKind;
      articleType: ArticleType; applicability: Applicable; body: Partial<Record<S190Locale, ArticleContent>>;
      publicBody?: Partial<Record<S190Locale, ArticleContent>>; publicEvidenceRef?: string; rawEvidence?: string;
      knownIssue?: KnownIssue; publicKnownIssue?: KnownIssue; customerSpecific?: boolean; withheldInternal?: boolean; rootCauseRef?: string }
  | { kind: "kb-article"; articleId: string; visibility: Visibility; topic: string; coverage: number; versionRange: string; retired?: boolean }
  | { kind: "kb-redaction"; rules: { category: Category; value: string }[] }
  | { kind: "kb-template"; sectionOrder: Section["kind"][] };
