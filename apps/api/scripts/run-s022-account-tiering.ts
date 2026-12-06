import { readFileSync } from "node:fs";
import { scoreSuppliedTiering } from "../src/application/work-eval/s022-loopback";
import type { TieringInput } from "../src/application/work-eval/s022-tiering-types";

try {
  const input = JSON.parse(readFileSync(0, "utf8")) as TieringInput;
  if (!input || (input.mode !== "book-tiering" && input.mode !== "account-check") || !input.scope) {
    throw new Error("Invalid account tiering input.");
  }
  process.stdout.write(JSON.stringify(scoreSuppliedTiering(input)) + "\n");
} catch {
  process.stderr.write("S022 could not read valid account tiering inputs.\n");
  process.exitCode = 1;
}
