import { files } from "@repo/contracts";
import type { z } from "zod";
import { apiRequest } from "./api-client";

const { listProjectDeliveryReviews: list, requestProjectDeliveryReview: request, decideProjectDeliveryReview: decide } = files.operations;
type Scope = z.input<typeof list.in>;
export type DeliveryReview = z.output<typeof request.out>;
export type DeliveryDecision = z.output<typeof files.DeliveryReviewDecision>;

function path(template: string, scope: Scope & { bindingId?: string }) {
  const route = template.replace(":projectId", encodeURIComponent(scope.projectId))
    .replace(":deliveryCode", encodeURIComponent(scope.deliveryCode));
  return scope.bindingId ? route.replace(":bindingId", encodeURIComponent(scope.bindingId)) : route;
}

export async function listDeliveryReviews(scope: Scope, signal: AbortSignal) {
  return list.out.parse(await apiRequest(path(list.path, scope), { signal }));
}

export async function requestDeliveryReview(input: z.input<typeof request.in>) {
  return request.out.parse(await apiRequest(path(request.path, input), { method: request.method, body: input }));
}

export async function decideDeliveryReview(input: z.input<typeof decide.in>) {
  return decide.out.parse(await apiRequest(path(decide.path, input), { method: decide.method, body: input }));
}
