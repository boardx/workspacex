import { z } from "zod";

const id = z.string().min(1).max(100);
const topic = z.enum(["business-line", "headquarters", "operating-region"]);
const date = z.string().date();
const statement = z.string().trim().min(1).max(200);
const observation = z.object({
  sourceId: id, subjectRef: id, topic, statement, independentGroup: id,
  readLevel: z.enum(["full-text", "snippet-only"]), publishedAt: date.nullable(), retrievedAt: date,
}).strict();

export const CustomerFactsCandidateInput = z.object({
  syntheticOnly: z.literal(true),
  subjectRef: id,
  topics: z.array(topic).min(1).max(3),
  observations: z.array(observation).max(40),
}).strict();

export const CustomerFactsCandidateOutput = z.object({
  summary: z.string().min(1).max(180),
  subjectRef: id,
  coverage: z.array(z.object({
    topic,
    status: z.enum(["fact-present", "conflicting", "no-full-text"]),
    fact: statement.nullable(),
    evidence: z.array(observation).max(40),
    independentGroups: z.array(id).max(40),
    excludedSnippetIds: z.array(id).max(40),
  }).strict()).min(1).max(3),
  assumptions: z.tuple([z.literal("synthetic-identity-and-observations-only")]),
  validation: z.literal("checked-subject-scope-and-full-text-coverage"),
  riskFlags: z.tuple([z.literal("human-source-review-required")]),
  recommendation: z.literal("review-conflicts-and-uncovered-topics"),
  humanReviewRequired: z.literal(true),
}).strict();
