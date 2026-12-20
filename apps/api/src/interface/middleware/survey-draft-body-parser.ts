import { PayloadTooLargeException } from "@nestjs/common";
import { SURVEY_LOGO_MAX_LENGTH } from "@repo/contracts/survey-runtime";
import { json, type Express, type NextFunction, type Request, type Response } from "express";

// Keep Express's existing 100 KiB draft budget, allowing one additional
// bounded raster logo and its metadata on designer write routes only.
const draftBodyLimit = 100 * 1024 + SURVEY_LOGO_MAX_LENGTH + 1024;

export function registerSurveyDraftBodyParser(app: Pick<Express, "post" | "put">) {
  const parser = json({ limit: draftBodyLimit });
  const parse = (req: Request, res: Response, next: NextFunction) => {
    parser(req, res, (error?: unknown) => {
      if (error && typeof error === "object" && "type" in error && error.type === "entity.too.large") {
        next(new PayloadTooLargeException());
        return;
      }
      next(error);
    });
  };
  app.post("/surveys", parse);
  app.put(["/surveys/:id", "/surveys/:id/source"], parse);
}
