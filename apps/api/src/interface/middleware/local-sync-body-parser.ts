import { PayloadTooLargeException } from "@nestjs/common";
import { json, type Express, type NextFunction, type Request, type Response } from "express";

// The desktop sends the entire workshop (including inline images) in one claim.
// Bound the whole JSON envelope to the same 32 MiB budget as a whiteboard
// snapshot, another supported claim entry, not a separate allowance per entry.
export const LOCAL_SYNC_CLAIM_BODY_MAX_BYTES = 32 * 1024 * 1024;

export function registerLocalSyncBodyParser(app: Pick<Express, "post">): void {
  const parse = json({ limit: LOCAL_SYNC_CLAIM_BODY_MAX_BYTES });
  app.post("/sync/claim-local-bundle", (req: Request, res: Response, next: NextFunction) => {
    parse(req, res, (error?: unknown) => {
      if (typeof error === "object" && error !== null && "type" in error && error.type === "entity.too.large") {
        next(new PayloadTooLargeException());
        return;
      }
      next(error);
    });
  });
}
