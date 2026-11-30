import { z } from "zod";

const path = z.string().min(1).max(180).regex(/^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]*$/);
export const SitemapReviewInput = z.object({
  syntheticOnly: z.literal(true), scope: z.literal("offline-sitemap-review"),
  pages: z.array(z.object({
    path, canonicalPath: path.nullable(), status: z.number().int().min(100).max(599).nullable(),
    indexable: z.boolean().nullable(),
  }).strict()).min(1).max(40),
  sitemapPaths: z.array(path).max(80),
}).strict();

export const SitemapReviewOutput = z.object({
  pages: z.array(z.object({
    path, listed: z.boolean(),
    state: z.enum(["eligible", "excluded-status", "excluded-canonical", "excluded-indexability", "incomplete"]),
  }).strict()).min(1).max(40),
  eligibleMissing: z.array(path).max(40),
  knownInvalidListed: z.array(path).max(40),
  undocumentedListed: z.array(path).max(80),
  duplicateListed: z.array(path).max(80),
  humanReviewRequired: z.literal(true),
}).strict();
