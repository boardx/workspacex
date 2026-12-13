import { beforeEach, describe, expect, it, vi } from "vitest";

const notFoundMock = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});

vi.mock("next/navigation", () => ({
  notFound: () => notFoundMock(),
}));

import { assertPreviewEnabled, isPreviewEnabled } from "@/lib/preview-guard";

describe("preview-guard", () => {
  beforeEach(() => {
    notFoundMock.mockClear();
  });

  it("blocks preview routes in production by default", () => {
    const env = { NODE_ENV: "production" } as NodeJS.ProcessEnv;
    expect(isPreviewEnabled(env)).toBe(false);
    expect(() => assertPreviewEnabled(env)).toThrow("NEXT_NOT_FOUND");
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });

  it("blocks preview routes in production when WORKSPACEX_ALLOW_PREVIEW is not '1'", () => {
    const env = { NODE_ENV: "production", WORKSPACEX_ALLOW_PREVIEW: "true" } as NodeJS.ProcessEnv;
    expect(isPreviewEnabled(env)).toBe(false);
    expect(() => assertPreviewEnabled(env)).toThrow("NEXT_NOT_FOUND");
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });

  it("allows preview routes in production when WORKSPACEX_ALLOW_PREVIEW=1", () => {
    const env = { NODE_ENV: "production", WORKSPACEX_ALLOW_PREVIEW: "1" } as NodeJS.ProcessEnv;
    expect(isPreviewEnabled(env)).toBe(true);
    expect(() => assertPreviewEnabled(env)).not.toThrow();
    expect(notFoundMock).not.toHaveBeenCalled();
  });

  it("allows preview routes in development and test without explicit opt-in", () => {
    for (const nodeEnv of ["development", "test"] as const) {
      const env = { NODE_ENV: nodeEnv } as NodeJS.ProcessEnv;
      expect(isPreviewEnabled(env)).toBe(true);
      expect(() => assertPreviewEnabled(env)).not.toThrow();
    }
    expect(notFoundMock).not.toHaveBeenCalled();
  });
});
