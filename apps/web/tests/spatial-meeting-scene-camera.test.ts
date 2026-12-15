import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SOURCE_PATH = join(
  process.cwd(),
  "components",
  "workspace-messaging",
  "spatial-meeting-scene.tsx",
);

describe("SpatialMeetingScene HiDPI viewport & OrbitControls invariants", () => {
  const source = readFileSync(SOURCE_PATH, "utf8");

  it("styles renderer.domElement to 100% width/height with touch-none when using setSize(..., false)", () => {
    expect(source).toContain("renderer.setSize(w, h, false)");
    expect(source).toContain('renderer.domElement.style.width = "100%"');
    expect(source).toContain('renderer.domElement.style.height = "100%"');
    expect(source).toContain('renderer.domElement.style.touchAction = "none"');
    expect(source).toContain("touch-none");
  });

  it("explicitly enables OrbitControls rotate/zoom/pan and cancels preset glide on user interaction", () => {
    expect(source).toContain("controls.enableRotate = true");
    expect(source).toContain("controls.enableZoom = true");
    expect(source).toContain("controls.enablePan = true");
    expect(source).toContain('controls.addEventListener("start", cancelTransition)');
    expect(source).toContain('controls.removeEventListener("start", cancelTransition)');
  });

  it("preserves camera pose across theme switches", () => {
    expect(source).toContain("savedPoseRef.current = {");
    expect(source).toContain("const initialPose = savedPoseRef.current ?? CAMERA_PRESETS.overview;");
  });
});
