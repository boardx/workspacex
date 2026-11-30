import { expect, it } from "vitest";
import { planKpiVerification } from "../../src/application/work-content/plan-kpi-verification";

const context = {
  designVersionId: "design-pinned",
  recomputeVersionId: "recompute-pinned",
  authorizedVersionIds: ["design-pinned", "recompute-pinned"],
};

it("selects two pinned Skills for design and verification, and one for verification of an existing design", () => {
  const design = planKpiVerification(context, "design-and-verify");
  expect(design.steps).toEqual([
    { skill: "S162", versionId: "design-pinned" },
    { skill: "S158", versionId: "recompute-pinned" },
  ]);
  expect(design.designSource).toBe("new-run");
  const verify = planKpiVerification(
    { ...context, authorizedVersionIds: ["recompute-pinned"] }, "verify-existing",
  );
  expect(verify).toEqual({
    steps: [{ skill: "S158", versionId: "recompute-pinned" }],
    designSource: "saved-run", expectedDesignVersionId: "design-pinned",
  });
});

it("rejects missing pins, wrong versions and attempts to supply a version through the intent", () => {
  expect(() => planKpiVerification(
    { ...context, authorizedVersionIds: ["design-latest", "recompute-pinned"] }, "design-and-verify",
  )).toThrow("KPI_PLAN_UNAVAILABLE");
  expect(() => planKpiVerification(
    { ...context, authorizedVersionIds: ["design-pinned", "recompute-latest"] }, "verify-existing",
  )).toThrow("KPI_PLAN_UNAVAILABLE");
  expect(() => planKpiVerification(context, { intent: "verify-existing", versionId: "untrusted" }))
    .toThrow("KPI_PLAN_UNAVAILABLE");
});
