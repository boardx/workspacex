import { files } from "@repo/contracts";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { discloseDecided, isDisclosed, type Guarded } from "../security/permission-filter";
import { authorize } from "../identity/authorize";
import { FilesDeliveryError, PinnedProjectVersionChangedError, resolveVisibleFile, type DeliveryDeps } from "./deliver-artifact";

const operations = files.operations;
type Principal = { orgId: OrgId; userId: string };
type Scope = z.output<typeof operations.listProjectDeliveryReviews.in> & Principal;
type Request = z.output<typeof operations.requestProjectDeliveryReview.in> & Principal;
type Decision = z.output<typeof operations.decideProjectDeliveryReview.in> & Principal;
type Review = z.output<typeof operations.requestProjectDeliveryReview.out>;
export type ReviewSource = { artifactId: string; versionId: string };

export const DELIVERY_REVIEWS = Symbol("DeliveryReviews");

export interface DeliveryReviewRepository {
  list(scope: Scope): Promise<Array<{ source: ReviewSource; protectedReview: Guarded<Review> }>>;
  findPinSource(scope: Scope & { bindingId: string }): Promise<ReviewSource | null>;
  request(input: Request): Promise<Guarded<Review> | "missing" | "changed">;
  decide(input: Decision): Promise<Guarded<Review> | "missing" | "changed">;
}

function missing(): never {
  throw new FilesDeliveryError("ARTIFACT_NOT_FOUND");
}

async function authorizeProject(deps: DeliveryDeps, scope: Scope, owner = false) {
  const decision = await authorize(deps, {
    userId: scope.userId, orgId: scope.orgId, projectId: scope.projectId,
    object: { kind: "project", id: scope.projectId }, action: owner ? "settings.manage" : "read.published",
  });
  if (!decision.allowed) missing();
}

async function authorizeSource(deps: DeliveryDeps, scope: Scope, source: ReviewSource) {
  const { version, decision } = await resolveVisibleFile(deps, { userId: scope.userId, orgId: scope.orgId, ...source });
  if (version.projectId !== scope.projectId) missing();
  return decision;
}

export async function listProjectDeliveryReviews(deps: DeliveryDeps, repository: DeliveryReviewRepository, scope: Scope) {
  await authorizeProject(deps, scope);
  const rows = await repository.list(scope);
  const reviews = await Promise.all(rows.map(async ({ source, protectedReview }) => {
    try {
      const decision = await authorizeSource(deps, scope, source);
      const result = discloseDecided(protectedReview, decision);
      return isDisclosed(result) ? result.payload : null;
    } catch (error) {
      if (error instanceof FilesDeliveryError && error.reasonCode === "ARTIFACT_NOT_FOUND") return null;
      throw error;
    }
  }));
  return { reviews: reviews.filter((review): review is Review => review !== null) };
}

export async function requestProjectDeliveryReview(deps: DeliveryDeps, repository: DeliveryReviewRepository, input: Request) {
  await authorizeProject(deps, input, true);
  const source = await repository.findPinSource(input);
  if (!source || input.userId === input.reviewerId) return missing();
  const access = await authorizeSource(deps, input, source);
  await authorizeSource(deps, { ...input, userId: input.reviewerId }, source);
  return unwrapReview(await repository.request(input), access);
}

export async function decideProjectDeliveryReview(deps: DeliveryDeps, repository: DeliveryReviewRepository, input: Decision) {
  await authorizeProject(deps, input);
  const source = await repository.findPinSource(input);
  if (!source) return missing();
  const access = await authorizeSource(deps, input, source);
  return unwrapReview(await repository.decide(input), access);
}

function unwrapReview(result: Guarded<Review> | "missing" | "changed", decision: Awaited<ReturnType<typeof authorizeSource>>): Review {
  if (result === "missing") return missing();
  if (result === "changed") throw new PinnedProjectVersionChangedError();
  const disclosed = discloseDecided(result, decision);
  return isDisclosed(disclosed) ? disclosed.payload : missing();
}
