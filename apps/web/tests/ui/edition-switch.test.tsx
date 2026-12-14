/**
 * 2026-09-22 / Phase 22 F05 (#8104) —— 「切到在线正式系统」的反证：
 *   ① 四条代价逐字来自契约（尤其「数据不会跟着走」）；
 *   ② 纯浏览器部署配了地址 ⇒ 保留新标签页链接（`target="_blank"`）；
 *   ③ 桌面外壳内配了地址 ⇒ 同窗切换按钮（无 `target="_blank"`、无「在浏览器里打开在线系统」外跳），
 *      在线不可达时保留本机工作区入口并给出明确降级提示；
 *   ④ 没配地址 ⇒ 不画按钮，如实说状况（本仓不许出现点了没反应的控件）。
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CLOUD_SWITCH_NOTES, capabilitiesMissingIn, parseCloudUrl } from "@repo/contracts/deployment";
import { EditionProvider } from "@/lib/edition";
import { EditionSwitch } from "@/components/shell/edition-switch";

afterEach(() => {
  vi.unstubAllGlobals();
});

function open(cloudUrl: string | null): void {
  render(
    <EditionProvider edition="local" cloudUrl={cloudUrl}>
      <EditionSwitch />
    </EditionProvider>,
  );
  fireEvent.click(screen.getByTestId("edition-switch-open"));
}

it("states every cost the contract declares before letting anyone leave", () => {
  open("https://app.example.com/");
  const notes = screen.getByTestId("edition-switch-notes");
  expect(notes.children.length).toBe(CLOUD_SWITCH_NOTES.length);
  for (const note of CLOUD_SWITCH_NOTES) {
    expect(within(notes).getByTestId(`edition-switch-note-${note.id}`).textContent).toBe(note.statement);
  }
  // 这一条不可省
  expect(notes.textContent).toContain("不会跟着走");
});

it("lists the capabilities the online system adds, from the contract's matrix", () => {
  open("https://app.example.com/");
  const gains = screen.getByTestId("edition-switch-gains");
  expect(gains.children.length).toBe(capabilitiesMissingIn("local").length);
});

it("keeps external new-tab navigation in browser-only deployments without desktop shell", () => {
  const url = "https://app.example.com/";
  open(url);
  const link = screen.getByTestId("edition-switch-confirm").querySelector("a") ?? screen.getByTestId("edition-switch-confirm");
  expect(link.getAttribute("href")).toBe(parseCloudUrl(url));
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toContain("noopener");
  expect(screen.queryByTestId("edition-switch-unconfigured")).toBeNull();
});

it("switches in-window inside the desktop shell without target=_blank or external browser escape", async () => {
  const switchToOnlineWorkspace = vi.fn().mockResolvedValue({ ok: true, mode: "online" });
  vi.stubGlobal("workspaceXDesktop", { switchToOnlineWorkspace });
  const url = "https://app.example.com/";
  open(url);

  const dialog = screen.getByTestId("edition-switch-dialog");
  expect(dialog.textContent).not.toContain("在浏览器里打开在线系统");
  expect(dialog.querySelector('a[target="_blank"]')).toBeNull();

  const confirm = screen.getByTestId("edition-switch-confirm");
  expect(confirm.tagName).toBe("BUTTON");
  expect(confirm.getAttribute("target")).toBeNull();

  fireEvent.click(confirm);
  await waitFor(() => expect(switchToOnlineWorkspace).toHaveBeenCalledWith(parseCloudUrl(url)));
  await waitFor(() => expect(screen.queryByTestId("edition-switch-dialog")).toBeNull());
});

it("preserves local availability with an inline fallback when online workspace is unreachable in desktop shell", async () => {
  const switchToOnlineWorkspace = vi.fn().mockResolvedValue({
    ok: false,
    mode: "local",
    error: "ERR_CONNECTION_REFUSED",
  });
  vi.stubGlobal("workspaceXDesktop", { switchToOnlineWorkspace });
  open("https://app.example.com/");

  fireEvent.click(screen.getByTestId("edition-switch-confirm"));
  const errorNotice = await screen.findByTestId("edition-switch-error");
  expect(errorNotice.textContent).toContain("保留在本机工作区");
  expect(errorNotice.textContent).toContain("ERR_CONNECTION_REFUSED");
  expect(screen.getByTestId("edition-switch-cancel")).toBeTruthy();

  fireEvent.click(screen.getByTestId("edition-switch-cancel"));
  await waitFor(() => expect(screen.queryByTestId("edition-switch-dialog")).toBeNull());
});

it("says so honestly when this build has no online address, instead of a dead button", () => {
  open(null);
  expect(screen.queryByTestId("edition-switch-confirm")).toBeNull();
  const said = screen.getByTestId("edition-switch-unconfigured").textContent ?? "";
  expect(said).toContain("还没配");
  // 还留一条**真的可行**的路，不是只说「不行」，也不是指一条还没实现的通道
  // （R6：这里原本写的是「导出到正式组织」，而那一屏是演示态）
  expect(said).toContain("下载");
  expect(said).toContain("上传");
  expect(said).not.toContain("联系管理员");
});

it("refuses an unsafe or malformed address at the contract level", () => {
  for (const raw of ["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "https://u:p@h/", "not a url", ""]) {
    expect(parseCloudUrl(raw)).toBeNull();
  }
  expect(parseCloudUrl(" https://app.example.com ")).toBe("https://app.example.com/");
});
