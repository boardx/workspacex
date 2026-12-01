import { assertD002S003SignedCoordinate, currentD002S003Coordinate, D002_S003_DIGEST } from "../../../../../apps/web/e2e/support/d002-s003-activation-readiness";

const exact = currentD002S003Coordinate();
let status: string;
try {
  assertD002S003SignedCoordinate(exact);
  status = "coordinate-ready-pending-isolated-installation";
} catch (error) {
  status = error instanceof Error ? error.message : "unavailable";
  process.exitCode = 1;
}
console.log(JSON.stringify({
  signedCoordinate: exact,
  expectedCoordinate: { stableId: "S003", stableName: "enterprise-search", contentDigest: D002_S003_DIGEST },
  browserStarted: false,
  status,
}, null, 2));
