import { useState } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SURVEY_LOGO_MAX_LENGTH, SurveyAppearanceSchema, type SurveyAppearance } from "@repo/contracts/survey-runtime";
import { createSurveyQuestion } from "@repo/contracts/survey-question-types";
import { AppearanceDialog } from "@/components/survey/live/appearance-dialog";
import { AppearanceEditor } from "@/components/survey/live/appearance-editor";
import { readSurveyLogo } from "@/components/survey/live/survey-logo";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==";
const file = new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" });
const existing: SurveyAppearance = {
  theme: "team", plain: false, logo: { src: png, height: 40, position: "right", backing: true },
};

function decoder() {
  const release = vi.fn();
  const decode = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = () => "blob:local-mark";
    static revokeObjectURL = release;
  });
  vi.stubGlobal("Image", class {
    naturalWidth = 2400;
    naturalHeight = 300;
    decode = decode;
  });
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
  const encode = vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(png);
  return { release, decode, drawImage, encode };
}

function editLogo() {
  fireEvent.change(screen.getByLabelText("品牌 Logo", { selector: "input" }), { target: { files: [file] } });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("survey brand images", () => {
  it("reverts theme, plain mode and logo independently from clearing preview answers", () => {
    const apply = vi.fn();
    const question = { ...createSurveyQuestion("short", "q1", 1), title: "部门" };
    render(<AppearanceDialog title="满意度" appearance={existing} questions={[question]} disabled={false} onApply={apply} />);
    const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    click("问卷外观");
    const preview = within(screen.getByRole("region", { name: "填写效果预览" }));
    fireEvent.change(preview.getByLabelText("部门"), { target: { value: "研发" } });
    click("移除");
    const plain = screen.getByRole("checkbox", { name: "纯色背景" });
    fireEvent.click(plain);
    click("主题库");
    fireEvent.click(screen.getByRole("button", { name: /满意度.*消费调研/ }));
    expect(plain).toBeChecked();
    expect(preview.queryByRole("img", { name: "企业 Logo" })).toBeNull();
    click("恢复原样");
    expect(plain).not.toBeChecked();
    expect(preview.getByRole("img", { name: "企业 Logo" })).toHaveAttribute("src", png);
    expect(preview.getByLabelText("部门")).toHaveValue("研发");
    expect(screen.queryByRole("button", { name: "恢复原样" })).toBeNull();
    click("清空预览答案");
    expect(preview.getByLabelText("部门")).toHaveValue("");
    expect(apply).not.toHaveBeenCalled();
    click("应用外观");
    expect(apply).toHaveBeenCalledWith(existing);
  });

  it("rasterizes SVG within the contract size limit and releases the local URL", async () => {
    const { encode, drawImage, release } = decoder();
    encode.mockReturnValueOnce("data:image/png;base64," + "A".repeat(SURVEY_LOGO_MAX_LENGTH));
    const image = await readSurveyLogo(file);
    expect(image).toEqual({ src: png });
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 768, 96);
    expect(release).toHaveBeenCalledWith("blob:local-mark");
    expect(SurveyAppearanceSchema.safeParse({ ...existing, logo: { ...existing.logo, ...image } }).success).toBe(true);
  });

  it("rejects unsupported, oversized and invalid images without replacing the current logo", async () => {
    const { decode, release } = decoder();
    expect(await readSurveyLogo(new File(["X"], "logo.gif", { type: "image/gif" }))).toEqual({ error: "logoType" });
    expect(await readSurveyLogo(new File([new Uint8Array(3 * 1024 * 1024 + 1)], "large.jpg", { type: "image/jpeg" }))).toEqual({ error: "logoSize" });
    expect(decode).not.toHaveBeenCalled();
    decode.mockRejectedValueOnce(new Error("Cannot decode"));
    const change = vi.fn();
    render(<AppearanceEditor value={existing} onChange={change} />);
    editLogo();
    expect(await screen.findByRole("alert")).toHaveTextContent("无法读取");
    expect(change).not.toHaveBeenCalled();
    expect(screen.getByRole("img")).toHaveAttribute("src", png);
    expect(release).toHaveBeenCalledOnce();
  });

  it("retains theme edits during a drop and keeps logo settings across theme changes", async () => {
    decoder();
    const busy = vi.fn();
    const change = vi.fn();
    function Editor() {
      const [value, setValue] = useState<SurveyAppearance>({ theme: "brand", plain: true });
      return <AppearanceEditor value={value} onBusyChange={busy} onChange={next => { setValue(next); change(next); }} />;
    }
    render(<Editor />);
    const themes = within(screen.getByRole("group", { name: "问卷主题" }));
    expect(themes.getAllByRole("button")).toHaveLength(12);
    fireEvent.drop(screen.getByRole("button", { name: "点击或拖入 Logo" }), { dataTransfer: { files: [file] } });
    expect(busy).toHaveBeenCalledWith(true);
    fireEvent.click(themes.getByRole("button", { name: "消费调研" }));
    await waitFor(() => expect(busy).toHaveBeenLastCalledWith(false));
    expect(screen.getByRole("checkbox", { name: "纯色背景" })).toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "纯色背景" }));
    expect(themes.getByRole("button", { name: "消费调研" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "居右" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "添加白色衬底" }));
    fireEvent.change(screen.getByRole("slider", { name: "高度" }), { target: { value: "40" } });
    fireEvent.click(themes.getByRole("button", { name: "团队与成长" }));
    expect(change).toHaveBeenLastCalledWith(existing);
  });

  it("cannot resurrect a removed logo when a replacement finishes decoding", async () => {
    decoder();
    const change = vi.fn();
    render(<AppearanceEditor value={existing} onChange={change} />);
    editLogo();
    fireEvent.click(screen.getByRole("button", { name: "移除" }));
    await act(async () => {});
    expect(change).toHaveBeenCalledTimes(1);
    expect(change).toHaveBeenCalledWith({ ...existing, logo: undefined });
  });
});
