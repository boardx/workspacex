import { assertD002S003SignedCoordinate, currentD002S003Coordinate } from "../../../../../apps/web/e2e/support/d002-s003-activation-readiness";

const exact = currentD002S003Coordinate();
try {
  assertD002S003SignedCoordinate(exact);
  console.log(JSON.stringify({ signedCoordinate: exact, browserStarted: false, status: "coordinate-ready-pending-isolated-installation" }, null, 2));
} catch (error) {
  console.log(JSON.stringify({ signedCoordinate: exact, browserStarted: false,
    status: error instanceof Error ? error.message : "unavailable" }, null, 2));
  process.exitCode = 1;
}
