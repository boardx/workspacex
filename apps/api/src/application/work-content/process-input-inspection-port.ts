import type { z } from "zod";
import type { ProcessInspectionResult } from "@repo/contracts/process-input-inspection";

export const PROCESS_INPUT_INSPECTOR = Symbol("PROCESS_INPUT_INSPECTOR");

export interface ProcessInputInspector {
  inspect(orgId: string, userId: string, input: unknown, projectId: string): Promise<z.infer<typeof ProcessInspectionResult>>;
}
