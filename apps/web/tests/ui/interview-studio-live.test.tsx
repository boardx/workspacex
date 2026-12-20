import * as React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LiveStudio } from "@/components/itv/studio/live";
import {
  projectStudy,
  readStudy,
  reviseStudy,
  toggleConsent,
  type Study,
} from "@/components/itv/studio/live-data";
import type { StudioData, StudioProps } from "@/components/itv/studio/studio-types";

vi.mock("@/components/itv/interview-workbench-header", () => ({ InterviewWorkbenchHeader: () => null }));
vi.mock("@/components/itv/studio/catalog", () => ({ Portrait: () => null }));
const db = vi.hoisted(() => ({ saveAudio: vi.fn(), readAudio: vi.fn() }));
vi.mock("@/components/itv/studio/audio-store", () => db);

beforeEach(() => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const byId = (id: string) => screen.getByTestId(id);
const click = (id: string) => fireEvent.click(byId(id));
const fill = (id: string, value: string) => fireEvent.change(byId(id), { target: { value } });
const initial: StudioData = {
  title: "采购审批复盘",
  brief: "谁决定审批流程？",
  mode: "real",
  tags: [],
  stage: "real-people",
  payload: {},
  summary: { people: 0, total: 0, done: 0, recordings: 0, roster: "" },
};

function setup() {
  let data = initial;
  function Workspace() {
    const [view, next] = React.useState(data.stage);
    const [busy, setBusy] = React.useState(false);
    const props: StudioProps = {
      data,
      interviewId: "itv-1",
      scopeKey: "owner-1",
      view,
      setBusy,
      busy,
      pop: vi.fn(),
      flush: async () => 0,
      next(stage) {
        data = { ...data, stage };
        next(stage);
      },
      save(payload, summary) {
        data = JSON.parse(JSON.stringify({ ...data, payload, summary }));
      },
    };
    return <LiveStudio {...props} />;
  }
  const page = render(<Workspace />);
  for (const role of ["采购经理", "审批人"]) {
    click("add-person");
    fill("role", role);
    fill("focus", role + "提交流程");
    click("save-person");
  }
  click("gen-real");
  expect(byId("total").textContent).toContain("12 条");
  click("confirm-guide");
  click("switch-0");
  return {
    page,
    read: () => data,
    reload: () => {
      page.unmount();
      return render(<Workspace />);
    },
  };
}

it("restores two participants and compiles only authorized, verified common and personal answers", () => {
  const session = setup();
  for (const id of [0, 1]) {
    click("switch-" + id);
    click("consent");
    fill("answer-0", "共用回答" + id);
    click("jump-4");
    fill("answer-4", "单独回答" + id);
    click("finish-record");
    click("approve-all");
    click("back-rec");
  }
  expect(session.read().summary).toMatchObject({ people: 2, done: 4, total: 12 });
  session.reload();
  expect((byId("answer-4") as HTMLTextAreaElement).value).toBe("单独回答1");
  fill("answer-4", "待确认修改");
  click("finish-record");
  click("make-real-report");
  expect(byId("comparable").textContent).toContain("1 / 4");
  expect(byId("individual-num").textContent).toContain("1 / 4");
  expect(byId("pending-total").textContent).toContain("1 条");
  click("compile");
  const report = byId("generated").textContent;
  expect(report).toContain("共用回答0");
  expect(report).toContain("共用回答1");
  expect(report).toContain("单独回答0");
  expect(report).not.toContain("待确认修改");
  const study = readStudy(session.read())!;
  expect(study.generated).toBe(true);
  const changed = study.items.map((q) => (q.id === "p0-0" ? { ...q, text: "改了问题" } : q));
  const revision = reviseStudy(study, changed);
  expect(revision.members[0]?.rows["p0-0"]).toBeUndefined();
  expect(revision.members[1]?.rows["p1-0"]?.text).toBe("待确认修改");
  expect(revision.members[0]?.rows.c0?.confirmed).toBe(true);
  expect(revision.generated).toBe(false);
  expect(revision.past[0]?.answers["0|p0-0"]?.a).toBe("单独回答0");
  const revoked = toggleConsent({ ...revision, locked: true }, revision.members[0]!);
  expect(revoked.past[0]?.answers["0|p0-0"]).toBeUndefined();
  expect(projectStudy(revoked).clips.map((c) => c.txt)).toEqual(["共用回答1"]);
  expect(projectStudy(revoked).canGenerate).toBe(false);
});

it("locks participant switching while recording, keeps blob URLs out of snapshots and disables revoked playback", async () => {
  const stopped = vi.fn();
  const track = { stop: stopped, enabled: true };
  const revoked = vi.fn();
  const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [track], getAudioTracks: () => [track] });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL() {
        return "blob:local";
      }
      static revokeObjectURL = revoked;
    },
  );
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  class FakeRecorder {
    state = "inactive";
    ondataavailable?: (e: { data: Blob }) => void;
    onstop?: () => void;
    start() {
      this.state = "recording";
    }
    stop() {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob(["audio"], { type: "audio/webm" }) });
      this.onstop?.();
    }
    pause() {
      this.state = "paused";
    }
    resume() {
      this.state = "recording";
    }
  }
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  db.saveAudio.mockResolvedValue(undefined);
  db.readAudio.mockResolvedValue(new Blob(["audio"], { type: "audio/webm" }));
  const session = setup();
  click("rec-start");
  expect(getUserMedia).not.toHaveBeenCalled();
  click("consent");
  click("rec-start");
  await screen.findByTestId("rec-pause");
  expect((byId("switch-1") as HTMLButtonElement).disabled).toBe(true);
  click("jump-1");
  click("rec-pause");
  click("stamp-1");
  click("rec-resume");
  click("rec-stop");
  await screen.findByTestId("rec-player");
  expect(stopped).toHaveBeenCalled();
  expect(db.saveAudio).toHaveBeenCalledWith("owner-1", "itv-1", 0, expect.any(String), expect.any(Blob));
  expect(JSON.stringify(session.read())).not.toContain("blob:");
  expect((session.read().payload as Study).members[0]?.rows.c1?.time).toBe("00:00");
  click("switch-1");
  expect(screen.queryByTestId("rec-player")).toBeNull();
  click("switch-0");
  session.reload();
  await screen.findByTestId("rec-download");
  expect(db.readAudio).toHaveBeenCalledWith("owner-1", "itv-1", 0, expect.any(String));
  click("consent");
  expect(screen.queryByTestId("rec-player")).toBeNull();
  expect(screen.queryByTestId("rec-download")).toBeNull();
  expect(session.read().summary.recordings).toBe(0);
  expect(revoked).toHaveBeenCalledTimes(2);
  click("consent");
  await screen.findByTestId("rec-download");
});

it("releases the microphone after a permission request was cancelled, even on a late grant", async () => {
  const stopped = vi.fn();
  let grant!: (stream: unknown) => void;
  const pending = new Promise((resolve) => {
    grant = resolve;
  });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => pending } });
  vi.stubGlobal("MediaRecorder", class {});
  setup();
  click("consent");
  click("rec-start");
  click("rec-cancel");
  await act(async () => grant({ getTracks: () => [{ stop: stopped }] }));
  await waitFor(() => expect(stopped).toHaveBeenCalledOnce());
  expect(db.saveAudio).not.toHaveBeenCalled();
});
