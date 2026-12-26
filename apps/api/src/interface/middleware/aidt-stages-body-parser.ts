import { PayloadTooLargeException } from "@nestjs/common";
import { json, type Express, type Request, type Response, type NextFunction } from "express";
import { project } from "@repo/contracts";
import { AIDT_COVER_MAX_CHARS } from "@repo/contracts/aidt-cover";
import { AIDT_GROUP_BODY_LIMIT_BYTES, operations as groups } from "@repo/contracts/aidt-groups";
import { AIDT_OUTPUT_EDIT_PATH } from "@repo/contracts/aidt-workshop/output-edits";
import { operations, STAGE_REQUEST_BODY_LIMIT_BYTES } from "@repo/contracts/aidt-stages";

function bounded(limit: number, reasonCode: string) {
  const parser = json({ limit });
  return (request: Request, response: Response, next: NextFunction) => {
    parser(request, response, (error?: unknown) => {
      if (typeof error === "object" && error !== null && "type" in error && error.type === "entity.too.large") {
        next(new PayloadTooLargeException({ reasonCode })); return;
      }
      next(error);
    });
  };
}

export function registerAidtStageBodyParser(app: Pick<Express, "put" | "post">): void {
  // Base64 is ASCII. Reserve an additional 16 KiB for project / group metadata.
  app.post([project.operations.createProject.path, groups.create.path], bounded(AIDT_COVER_MAX_CHARS + 16 * 1024, "AIDT_COVER_TOO_LARGE"));
  app.put([operations.save.path, AIDT_OUTPUT_EDIT_PATH], bounded(STAGE_REQUEST_BODY_LIMIT_BYTES, "AIDT_STAGE_TOO_LARGE"));
  app.put(groups.save.path, bounded(AIDT_GROUP_BODY_LIMIT_BYTES, "AIDT_GROUP_TOO_LARGE"));
}
