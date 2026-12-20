import { describe, expect, it } from "vitest";
import {
  SurveyAppearanceSchema, SurveyRuntimeSchema, archiveSurveyBatchReport, currentSurveyReport, surveyBatchResponses,
  SURVEY_LOGO_MAX_LENGTH,
} from "./survey-runtime";

const publication = {
  token: "collection-token", status: "closed", version: 2,
  expiresAt: "2026-10-01T00:00:00.000Z", questions: [],
};

const legacyRuntime = {
  id: "survey-1", title: "客户调研", tags: [], questions: [], template: { id: "report", title: "报告", sections: [] },
  version: 2, status: "closed", anonymity: "anonymous", answerRevision: 0,
  updatedAt: "2026-09-29T00:00:00.000Z", responses: [], publication, report: null,
  reportBasisVersion: null, reportGeneratedAt: null,
};

describe("survey branding", () => {
  const logo = {
    src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    height: 20, position: "left", backing: true,
  };
  const appearance = { theme: "brand", plain: false, logo };

  it("accepts each predefined theme with optional raster branding", () => {
    expect(SurveyAppearanceSchema.shape.theme.options).toHaveLength(12);
    for (const theme of SurveyAppearanceSchema.shape.theme.options) {
      expect(SurveyAppearanceSchema.parse({ theme, plain: true })).toEqual({ theme, plain: true });
    }
    expect(SurveyAppearanceSchema.parse(appearance)).toEqual(appearance);
    const webp = { src: "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA", height: 72, position: "right", backing: false };
    expect(SurveyAppearanceSchema.parse({ ...appearance, logo: webp }).logo).toEqual(webp);
  });

  it("rejects unrecognized themes, out-of-range layout, remote, vector, spoofed and oversized images", () => {
    expect(SurveyAppearanceSchema.safeParse({ ...appearance, theme: "unknown" }).success).toBe(false);
    for (const change of [
      { height: 19 }, { height: 73 }, { height: 30.1 }, { position: "fixed" }, { style: "display:none" },
      { src: "https://example.org/logo.png" }, { src: "data:image/svg+xml;base64,PHN2Zy8+" },
      { src: logo.src.replace("png", "webp") }, { src: logo.src + "!" }, { src: logo.src.slice(0, -1) },
      { src: logo.src.slice(0, -1) + "A".repeat(SURVEY_LOGO_MAX_LENGTH) },
    ]) {
      expect(SurveyAppearanceSchema.safeParse({ ...appearance, logo: { ...logo, ...change } }).success).toBe(false);
    }
  });
});

describe("survey collection batch runtime contract", () => {
  it("parses immutable batches and attributes responses to their batch", () => {
    const parsed = SurveyRuntimeSchema.parse({
      ...legacyRuntime,
      collectionBatches: [
        { ...publication, id: "batch-1", createdAt: "2026-09-20T00:00:00.000Z", closedAt: "2026-09-25T00:00:00.000Z" },
        { ...publication, token: "fresh-token", status: "collecting", id: "batch-2", createdAt: "2026-09-29T00:00:00.000Z", closedAt: null },
      ],
      activeCollectionBatchId: "batch-2",
      responses: [{ id: "answer-1", role: "未填写", companySize: "未填写", submittedAt: "2026-09-20T01:00:00.000Z", answers: [], durationSeconds: 0, quality: "normal", analysis: "included", collectionBatchId: "batch-1" }],
    });

    expect(parsed.activeCollectionBatchId).toBe("batch-2");
    expect(parsed.collectionBatches).toHaveLength(2);
    expect(parsed.responses[0]?.collectionBatchId).toBe("batch-1");
    parsed.responses.push({ ...parsed.responses[0]!, id: "unassigned", collectionBatchId: undefined });
    expect(surveyBatchResponses(parsed)).toEqual([]);
    expect(surveyBatchResponses(parsed, "batch-1").map(row => row.id)).toEqual(["answer-1"]);
    parsed.report = { id: "old", title: "历史报告", sections: [], issues: [] };
    expect(currentSurveyReport(parsed)).toBeNull();
    expect(archiveSurveyBatchReport(parsed).some(batch => batch.reportSnapshot)).toBe(false);
    parsed.reportCollectionBatchId = "batch-2";
    expect(currentSurveyReport(parsed)).toBe(parsed.report);
    expect(archiveSurveyBatchReport(parsed)[1]?.reportSnapshot?.report).toEqual(parsed.report);
  });

  it("continues to parse a legacy runtime that only has publication", () => {
    expect(SurveyRuntimeSchema.parse(legacyRuntime).publication).toMatchObject(publication);
  });
});
