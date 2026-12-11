import { describe, expect, it } from "vitest";
import {
  compareSemver,
  WORKSPACEX_CURRENT_VERSION,
  WORKSPACEX_FALLBACK_DOWNLOADS,
  WORKSPACEX_FILES_BASE_URL,
  WORKSPACEX_UPDATE_MANIFEST_URL,
} from "@/lib/desktop-update";

describe("WorkspaceX desktop version & auto-update config", () => {
  it("uses files.workspacex.cn for manifest and macOS/Windows installers", () => {
    expect(WORKSPACEX_FILES_BASE_URL).toBe("https://files.workspacex.cn/workspacex");
    expect(WORKSPACEX_UPDATE_MANIFEST_URL).toBe("https://files.workspacex.cn/workspacex/latest.json");
    expect(WORKSPACEX_FALLBACK_DOWNLOADS.macos.url).toMatch(/^https:\/\/files\.workspacex\.cn\/workspacex\/WorkspaceX-/);
    expect(WORKSPACEX_FALLBACK_DOWNLOADS.windows.url).toMatch(/^https:\/\/files\.workspacex\.cn\/workspacex\/WorkspaceX-/);
    expect(WORKSPACEX_CURRENT_VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("compares semver versions accurately for auto-update checks", () => {
    expect(compareSemver("0.3.14", "0.3.13")).toBe(1);
    expect(compareSemver("v0.4.0", "0.3.13")).toBe(1);
    expect(compareSemver("1.0.0", "0.9.99")).toBe(1);
    expect(compareSemver("0.3.13", "0.3.13")).toBe(0);
    expect(compareSemver("0.3.12", "0.3.13")).toBe(-1);
  });
});
