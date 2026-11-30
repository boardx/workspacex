import { randomUUID } from "node:crypto";
import {expectBoardSynced} from './support/board-sync-status';
import { expect, request as playwrightRequest, test, type APIRequestContext, type Page } from "@playwright/test";
import { SESSION_TOKEN_STORAGE_KEY } from "../lib/api-client";
import { FULLSTACK_E2E } from "./fullstack-smoke-fixture";
import { createNativeText, observeNativeStickyWrites } from "./support/board-native-sticky-create";
import { verifyEditorConnectorEntry } from "./support/board-editor-connector-entry";

test.describe.configure({ mode: "default", timeout: 420_000 });
test.use({ actionTimeout: 15_000 });

function required(name: string): string {
  const fallback: Record<string, string | undefined> = {
    WHITEBOARD_OWNER_EMAIL: FULLSTACK_E2E.adminEmail,
    WHITEBOARD_OWNER_PASSWORD: FULLSTACK_E2E.adminPassword,
    WHITEBOARD_API_URL: process.env.WORKSPACEX_API_PORT ? `http://127.0.0.1:${process.env.WORKSPACEX_API_PORT}` : undefined,
  };
  const value = process.env[name] ?? fallback[name];
  if (!value) throw new Error(`Missing Board layout E2E fixture: ${name}`);
  return value;
}

async function login(page: Page): Promise<string> {
  await page.goto("/login");
  await page.getByTestId("login-email").fill(required("WHITEBOARD_OWNER_EMAIL"));
  await page.getByTestId("login-password").fill(required("WHITEBOARD_OWNER_PASSWORD"));
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home$/, { timeout: 30_000 });
  return (await page.evaluate((key) => localStorage.getItem(key), SESSION_TOKEN_STORAGE_KEY))!;
}

async function apiRequest(api: APIRequestContext, token: string, method: string, path: string, data?: unknown) {
  const response = await api.fetch(`${required("WHITEBOARD_API_URL").replace(/\/$/, "")}${path}`, { method, headers: { Authorization: `Bearer ${token}` }, data });
  expect(response.ok(), `${method} ${path} returned ${response.status()}`).toBe(true);
  return response;
}

async function geometry(page: Page): Promise<string> {
  return page.getByTestId("board-a11y-mirror").locator("li[data-object-id]").evaluateAll((items) => JSON.stringify(items.map((item, order) => ({
    id: item.getAttribute("data-object-id"), x: Number(item.getAttribute("data-x")), y: Number(item.getAttribute("data-y")),
    width: Number(item.getAttribute("data-width")), height: Number(item.getAttribute("data-height")), rotation: Number(item.getAttribute("data-rotation")),
    kind: item.getAttribute("data-object-kind"), text: item.querySelector("button")?.textContent ?? "", order,
  })).sort((a, b) => String(a.id).localeCompare(String(b.id)))));
}

type Geometry = { id: string | null; x: number; y: number; width: number; height: number; rotation: number; kind: string | null; text: string; order: number };
function parseGeometry(serialized: string): Geometry[] { return JSON.parse(serialized) as Geometry[]; }

function gridSemantics(values: Geometry[], original: Geometry[], preserveOrder: "selection" | "visual"): boolean {
  const epsilon = 1;
  const rows: Geometry[][] = [];
  for (const value of [...values].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.find(candidate => Math.abs(candidate[0]!.y - value.y) <= epsilon);
    if (row) row.push(value); else rows.push([value]);
  }
  rows.forEach(row => row.sort((a, b) => a.x - b.x));
  if (rows.length !== Math.ceil(values.length / 3) || rows.some((row, index) => row.length !== Math.min(3, values.length - index * 3))) return false;
  const columnWidths = [0, 1, 2].map(column => Math.max(...rows.flatMap(row => row[column] ? [row[column]!.width] : [])));
  const rowHeights = rows.map(row => Math.max(...row.map(value => value.height)));
  for (const row of rows) {
    for (let column = 1; column < row.length; column += 1) {
      if (Math.abs(row[column]!.x - row[column - 1]!.x - columnWidths[column - 1]! - 24) > epsilon) return false;
    }
  }
  for (let row = 1; row < rows.length; row += 1) {
    if (Math.abs(rows[row]![0]!.y - rows[row - 1]![0]!.y - rowHeights[row - 1]! - 24) > epsilon) return false;
  }
  const expected = preserveOrder === "visual"
    ? [...original].sort((a, b) => a.y - b.y || a.x - b.x || String(a.id).localeCompare(String(b.id))).map(value => value.id)
    : [...original].sort((a, b) => a.order - b.order).map(value => value.id);
  const actual = rows.flat().map(value => value.id);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) return false;
  return true;
}

function layoutSemantics(kind: string, serialized: string, originalSerialized: string): boolean {
  const values = JSON.parse(serialized) as Geometry[], epsilon = 1;
  const original = parseGeometry(originalSerialized);
  const close = (items: number[]) => Math.max(...items) - Math.min(...items) <= epsilon;
  if (kind === "align-left") return close(values.map(value => value.x));
  if (kind === "align-center") return close(values.map(value => value.x + value.width / 2));
  if (kind === "align-right") return close(values.map(value => value.x + value.width));
  if (kind === "align-top") return close(values.map(value => value.y));
  if (kind === "align-middle") return close(values.map(value => value.y + value.height / 2));
  if (kind === "align-bottom") return close(values.map(value => value.y + value.height));
  if (kind === "equal-width") return close(values.map(value => value.width));
  if (kind === "equal-height") return close(values.map(value => value.height));
  if (kind === "equal-size") return close(values.map(value => value.width)) && close(values.map(value => value.height));
  const horizontal = [...values].sort((a, b) => a.x - b.x), vertical = [...values].sort((a, b) => a.y - b.y);
  if (kind === "distribute-horizontal") return close(horizontal.slice(1).map((value, index) => value.x - (horizontal[index]!.x + horizontal[index]!.width)));
  if (kind === "distribute-vertical") return close(vertical.slice(1).map((value, index) => value.y - (vertical[index]!.y + vertical[index]!.height)));
  if (kind === "row") return close(values.map(value => value.y)) && horizontal.slice(1).every((value, index) => Math.abs(value.x - (horizontal[index]!.x + horizontal[index]!.width) - 24) <= epsilon);
  if (kind === "column") return close(values.map(value => value.x)) && vertical.slice(1).every((value, index) => Math.abs(value.y - (vertical[index]!.y + vertical[index]!.height) - 24) <= epsilon);
  if (kind === "grid") return gridSemantics(values, original, "selection");
  if (kind === "tidy-up") return gridSemantics(values, original, "visual");
  return false;
}

function closeGeometry(left: Geometry, right: Geometry, epsilon = 1): boolean {
  return Math.abs(left.x - right.x) <= epsilon && Math.abs(left.y - right.y) <= epsilon
    && Math.abs(left.width - right.width) <= epsilon && Math.abs(left.height - right.height) <= epsilon
    && Math.abs(left.rotation - right.rotation) <= epsilon;
}

async function marqueeAll(page: Page): Promise<void> {
  const editor = page.getByLabel("对象文字", {exact: true});
  if (await editor.isVisible()) {
    await editor.focus();await expect(editor).toBeFocused();
    await editor.press("Escape");await expect(editor).toBeHidden();
  }
  const selectTool = page.getByTestId("board-tool-select");
  const settleCanvas = () => page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await selectTool.click();await expect(selectTool).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("board-zoom-fit-board").click();await settleCanvas();
  // Fit leaves only 32px at the horizontal extremes. One real zoom-out step
  // creates room for a marquee outside the objects and the 40px auto-pan band.
  await page.getByTestId("board-zoom-menu").click();
  await page.getByTestId("board-zoom-out").click();await settleCanvas();
  // Zoom controls retain pan. Centre the actual projected union with a real
  // hand-tool drag rather than assuming zoom is anchored at the canvas centre.
  await page.getByTestId("board-tool-hand").click();
  const pan = await page.getByTestId("board-fabric-surface").evaluate(host => {
    const canvas = host.querySelector<HTMLCanvasElement>('canvas[data-fabric="top"]');
    if (!canvas) throw new Error('LAYOUT_PAN_CANVAS_MISSING');
    const box=canvas.getBoundingClientRect(), data=(host as HTMLElement).dataset;
    const zoom=Number(data.viewportZoom), panX=Number(data.viewportPanX), panY=Number(data.viewportPanY);
    const scenes=JSON.parse(data.objectScenes??'[]') as Array<{left:number;top:number;width:number;height:number}>;
    if(scenes.length!==7||![zoom,panX,panY].every(Number.isFinite)||zoom<=0||scenes.some(scene=>![scene.left,scene.top,scene.width,scene.height].every(Number.isFinite)))throw new Error('LAYOUT_PAN_GEOMETRY_INVALID');
    const left=box.x+panX+Math.min(...scenes.map(scene=>scene.left))*zoom, right=box.x+panX+Math.max(...scenes.map(scene=>scene.left+scene.width))*zoom;
    const top=box.y+panY+Math.min(...scenes.map(scene=>scene.top))*zoom, bottom=box.y+panY+Math.max(...scenes.map(scene=>scene.top+scene.height))*zoom;
    const dx=box.x+box.width/2-(left+right)/2,dy=box.y+box.height/2-(top+bottom)/2;
    for(const fx of [.5,.35,.65])for(const fy of [.5,.35,.65]){
      const start={x:box.x+box.width*fx,y:box.y+box.height*fy},end={x:box.x+box.width*fx+dx,y:box.y+box.height*fy+dy};
      if(document.elementFromPoint(start.x,start.y)===canvas&&end.x>box.left+40&&end.x<box.right-40&&end.y>box.top+40&&end.y<box.bottom-40)return{start,end};
    }
    throw new Error('LAYOUT_PAN_NO_REAL_CANVAS_POINT');
  });
  await page.mouse.move(pan.start.x,pan.start.y);await page.mouse.down();
  await page.mouse.move(pan.end.x,pan.end.y,{steps:12});await page.mouse.up();
  await selectTool.click();await settleCanvas();
  expect(parseGeometry(await geometry(page))).toHaveLength(7);
  const measure = () => page.getByTestId("board-fabric-surface").evaluate(host => {
    const canvas = host.querySelector<HTMLCanvasElement>('canvas[data-fabric="top"]');
    if (!canvas) throw new Error('LAYOUT_MARQUEE_CANVAS_MISSING');
    const box = canvas.getBoundingClientRect(), data = (host as HTMLElement).dataset;
    const zoom = Number(data.viewportZoom), panX = Number(data.viewportPanX), panY = Number(data.viewportPanY);
    const scenes = JSON.parse(data.objectScenes ?? '[]') as Array<{left:number;top:number;width:number;height:number}>;
    if (scenes.length !== 7 || ![zoom,panX,panY].every(Number.isFinite) || zoom <= 0 || scenes.some(scene => ![scene.left,scene.top,scene.width,scene.height].every(Number.isFinite))) throw new Error('LAYOUT_MARQUEE_GEOMETRY_INVALID');
    const left = box.x + panX + Math.min(...scenes.map(scene => scene.left)) * zoom;
    const top = box.y + panY + Math.min(...scenes.map(scene => scene.top)) * zoom;
    const right = box.x + panX + Math.max(...scenes.map(scene => scene.left + scene.width)) * zoom;
    const bottom = box.y + panY + Math.max(...scenes.map(scene => scene.top + scene.height)) * zoom;
    for (const padding of [32,40,48,24]) {
      const corners = [{x:left-padding,y:top-padding},{x:right+padding,y:top-padding},{x:right+padding,y:bottom+padding},{x:left-padding,y:bottom+padding}];
      for (const index of [0,1]) {
        const start = corners[index]!, end = corners[index+2]!;
        if ([start,end].every(point => point.x >= box.left+40 && point.x <= box.right-40 && point.y >= box.top+40 && point.y <= box.bottom-40 && document.elementFromPoint(point.x,point.y) === canvas)) return {start,end,left,top,right,bottom};
      }
    }
    throw new Error(`LAYOUT_MARQUEE_NO_REAL_CANVAS_CORNERS ${JSON.stringify({zoom,panX,panY,left,top,right,bottom})}`);
  });
  const beforeClear = await measure();
  await page.keyboard.press("Escape");await page.mouse.click(beforeClear.start.x,beforeClear.start.y);
  await expect(page.getByTestId("board-a11y-selection-announcement")).toHaveText("未选择对象");
  await settleCanvas();
  const dragArea = await measure();
  // Both actual-canvas endpoints lie outside all seven projected objects;
  // the real marquee encloses the complete union and avoids edge auto-pan.
  expect(Math.min(dragArea.start.x,dragArea.end.x)).toBeLessThan(dragArea.left);
  expect(Math.min(dragArea.start.y,dragArea.end.y)).toBeLessThan(dragArea.top);
  expect(Math.max(dragArea.start.x,dragArea.end.x)).toBeGreaterThan(dragArea.right);
  expect(Math.max(dragArea.start.y,dragArea.end.y)).toBeGreaterThan(dragArea.bottom);
  const hitSurfaces = await page.evaluate(points => points.map(point => {
    const element = document.elementFromPoint(point.x, point.y) as HTMLElement | null;
    return {fabric:element?.dataset.fabric??null,insideSurface:Boolean(element?.closest('[data-testid="board-fabric-surface"]'))};
  }), [dragArea.start,dragArea.end]);
  expect(hitSurfaces).toEqual([{fabric:"top",insideSurface:true},{fabric:"top",insideSurface:true}]);
  await page.mouse.move(dragArea.start.x,dragArea.start.y);await page.mouse.down();
  await page.mouse.move(dragArea.end.x,dragArea.end.y,{steps:16});await page.mouse.up();
  await expect(page.getByTestId("board-a11y-selection-announcement")).toHaveText("已选择 7 个对象");
  await expect(page.getByTestId("board-selection-layout-toolbar")).toBeVisible();
}

let cleanup: { id: string; token: string } | undefined;
test.afterEach(async () => {
  if (!cleanup) return;
  const target = cleanup; cleanup = undefined;
  const api = await playwrightRequest.newContext();
  try {
    const current = await apiRequest(api, target.token, "GET", `/whiteboards/${target.id}`);
    const board = await current.json() as { archived: boolean; lifecycleRevision: number };
    if (!board.archived) await apiRequest(api, target.token, "PATCH", `/whiteboards/${target.id}`, { archived: true, expectedLifecycleRevision: board.lifecycleRevision });
  } finally { await api.dispose(); }
});

async function setupMixedBoard(page: Page, request: APIRequestContext, browser: import("@playwright/test").Browser, baseURL: string | undefined) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const token = await login(page);
  const created = await apiRequest(request, token, "POST", "/whiteboards", { requestId: randomUUID(), name: `Selection layout ${randomUUID()}` });
  const boardId = (await created.json() as { id: string }).id;
  cleanup = { id: boardId, token };
  const secondContext = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } });
  const second = await secondContext.newPage();
  await page.goto(`/studio/board/${boardId}`);
  await expectBoardSynced(page,30_000);
  await page.getByTestId("board-tool-select").focus();
  await page.keyboard.press("Shift+N");
  await page.getByTestId("board-bulk-text").fill("一\n二\n三\n四\n五\n六");
  await page.getByTestId("board-bulk-apply").click();
  await expect(page.getByTestId("board-a11y-mirror").getByRole("button")).toHaveCount(6);
  // Use an independently hit-tested blank canvas position: the fixed former
  // (100,120) point can be covered by the real Mindmap control.
  const updates = observeNativeStickyWrites(page, boardId);
  await createNativeText(page, "研究标题", {api: request, token, boardId, updates});
  await expect(page.getByTestId("board-a11y-mirror").getByRole("button")).toHaveCount(7);
  await expect(page.getByTestId("board-a11y-mirror").getByRole("button", { name: "图形：研究标题" })).toBeVisible();
  await login(second);
  await second.goto(`/studio/board/${boardId}`);
  await expectBoardSynced(second,30_000);
  await expect(second.getByTestId("board-a11y-mirror").getByRole("button")).toHaveCount(7);
  await expectBoardSynced(page,30_000);
  const original = await geometry(page);
  await expect.poll(() => geometry(second)).toBe(original);
  return { secondContext, second, original, boardId, token };
}

test.describe("organize <=2 actions", () => {
  test.describe("snap guideline zoom", () => {
    test("15 layout commands converge and undo", async ({ page, request, browser, baseURL }) => {
      test.setTimeout(480_000);
      const { secondContext, second, original } = await setupMixedBoard(page, request, browser, baseURL);
      try {
        const operations = ["align-left", "align-center", "align-right", "align-top", "align-middle", "align-bottom", "distribute-horizontal", "distribute-vertical", "equal-width", "equal-height", "equal-size", "grid", "row", "column", "tidy-up"] as const;
        for (const operation of operations) await test.step(operation, async () => {
          await marqueeAll(page);
          await page.getByRole("button", { name: "布局", exact: true }).click();
          await page.getByTestId("board-layout-gap").fill("24");
          await page.getByTestId("board-layout-columns").fill("3");
          await page.getByTestId(["grid", "row", "column", "tidy-up"].includes(operation) ? "board-layout-tab-arrange" : "board-layout-tab-align").click();
          await page.getByTestId(`board-layout-${operation}`).click();
          await page.getByRole("button", { name: "关闭布局", exact: true }).click();
          await expect.poll(async () => (await geometry(page)) !== original).toBe(true);
          const arranged = await geometry(page);
          expect(layoutSemantics(operation, arranged, original), `${operation} must satisfy its geometry semantics`).toBe(true);
          await expect.poll(() => geometry(second)).toBe(arranged);
          await page.getByRole("button", { name: "撤销", exact: true }).click();
          await expect.poll(() => geometry(page)).toBe(original);
          await expect.poll(() => geometry(second)).toBe(original);
        });
      } finally { await secondContext.close(); }
    });

    test("Alt-drag duplicates ActiveSelection, converges and undoes", async ({ page, request, browser, baseURL }) => {
      test.setTimeout(180_000);
      const { secondContext, second, original } = await setupMixedBoard(page, request, browser, baseURL);
      try {
        await marqueeAll(page);
        const beforeGroupDrag = parseGeometry(await geometry(page));
        const fabricSurface = page.getByTestId("board-fabric-surface");
        const canvasBounds = await fabricSurface.locator('canvas[data-fabric="top"]').boundingBox();
        expect(canvasBounds).not.toBeNull();
        const zoom = Number(await fabricSurface.getAttribute("data-viewport-zoom"));
        const panX = Number(await fabricSurface.getAttribute("data-viewport-pan-x"));
        const panY = Number(await fabricSurface.getAttribute("data-viewport-pan-y"));
        const selectionScene = JSON.parse((await fabricSurface.getAttribute("data-selection-scene"))!) as { bounds: { left: number; top: number; width: number; height: number }; hitPoints: Array<{ x: number; y: number }> };
        const toScreen = (point: { x: number; y: number }) => ({ x: canvasBounds!.x + panX + point.x * zoom, y: canvasBounds!.y + panY + point.y * zoom });
        const candidates = [toScreen({ x: selectionScene.bounds.left + selectionScene.bounds.width / 2, y: selectionScene.bounds.top + selectionScene.bounds.height / 2 }), ...selectionScene.hitPoints.map(toScreen)];
        const groupStart = await page.evaluate((points) => points.find((point) => (document.elementFromPoint(point.x, point.y) as HTMLElement | null)?.dataset.fabric === "top") ?? null, candidates);
        expect(groupStart, "at least one selected Fabric object centre must be interactively reachable").not.toBeNull();
        const selectionTopLeft = toScreen({ x: selectionScene.bounds.left, y: selectionScene.bounds.top });
        const selectionBottomRight = toScreen({ x: selectionScene.bounds.left + selectionScene.bounds.width, y: selectionScene.bounds.top + selectionScene.bounds.height });
        expect(groupStart!.x).toBeGreaterThanOrEqual(selectionTopLeft.x); expect(groupStart!.x).toBeLessThanOrEqual(selectionBottomRight.x);
        expect(groupStart!.y).toBeGreaterThanOrEqual(selectionTopLeft.y); expect(groupStart!.y).toBeLessThanOrEqual(selectionBottomRight.y);
        await page.keyboard.down("Alt");
        await page.mouse.move(groupStart!.x, groupStart!.y); await page.mouse.down();
        await page.mouse.move(groupStart!.x + 42, groupStart!.y + 28, { steps: 8 }); await page.mouse.up();
        await page.keyboard.up("Alt");
        await expect.poll(async () => parseGeometry(await geometry(page)).length).toBe(14);
        const afterGroupDrag = parseGeometry(await geometry(page));
        const originalIds = new Set(beforeGroupDrag.map(value => value.id));
        const originalsAfter = afterGroupDrag.filter(value => originalIds.has(value.id));
        const duplicates = afterGroupDrag.filter(value => !originalIds.has(value.id));
        expect(originalsAfter).toHaveLength(7); expect(duplicates).toHaveLength(7);
        for (const before of beforeGroupDrag) {
          const unchanged = originalsAfter.find(value => value.id === before.id);
          expect(unchanged && closeGeometry(unchanged, before), `Alt-drag must not move original ${before.id}`).toBe(true);
        }
        const deltas = beforeGroupDrag.map(before => {
          const matches = duplicates.filter(value => value.kind === before.kind && value.text === before.text);
          expect(matches, `Alt-drag must make one duplicate of ${before.kind}:${before.text}`).toHaveLength(1);
          const duplicate = matches[0]!;
          expect(closeGeometry({ ...duplicate, x: before.x, y: before.y }, before), `duplicate ${duplicate.id} must preserve size and rotation`).toBe(true);
          return { x: duplicate.x - before.x, y: duplicate.y - before.y };
        });
        expect(deltas.every(delta => Math.abs(delta.x - deltas[0]!.x) <= 1 && Math.abs(delta.y - deltas[0]!.y) <= 1 && Math.abs(delta.x) > 1)).toBe(true);
        await expect.poll(() => geometry(second)).toBe(JSON.stringify(afterGroupDrag.sort((a, b) => String(a.id).localeCompare(String(b.id)))));
        await page.getByRole("button", { name: "撤销", exact: true }).click();
        await expect.poll(() => geometry(page)).toBe(original); await expect.poll(() => geometry(second)).toBe(original);
      } finally { await secondContext.close(); }
    });

    test("pointer snap guide converges and undoes", async ({ page, request, browser, baseURL }) => {
      test.setTimeout(120_000);
      const { secondContext, second, original } = await setupMixedBoard(page, request, browser, baseURL);
      try {
        const snapBefore = parseGeometry(original);
        const stickies = snapBefore.filter(value => value.kind === "sticky").sort((a, b) => a.y - b.y || a.x - b.x);
        const source = stickies.at(-1)!, target = stickies[0]!;
        expect(source.y).not.toBe(target.y);
        await page.getByTestId("board-tool-select").click();
        await page.getByTestId("board-zoom-fit-board").click();
        const sourceOutline = page.getByTestId(`board-a11y-object-${source.id}`);
        await sourceOutline.focus({ timeout: 10_000 });
        await sourceOutline.press("Enter", { timeout: 10_000 });
        const sourceEditor = page.getByLabel("对象文字", {exact: true});
        await expect(sourceEditor).toBeFocused();
        await sourceEditor.press("Escape");await expect(sourceEditor).toBeHidden();
        await page.getByTestId("board-tool-select").focus();
        await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        const currentSurface = page.getByTestId("board-fabric-surface"), currentCanvas = currentSurface.locator('canvas[data-fabric="top"]');
        const currentCanvasBounds = await currentCanvas.boundingBox(); expect(currentCanvasBounds).not.toBeNull();
        const currentZoom = Number(await currentSurface.getAttribute("data-viewport-zoom"));
        const currentPanX = Number(await currentSurface.getAttribute("data-viewport-pan-x"));
        const currentPanY = Number(await currentSurface.getAttribute("data-viewport-pan-y"));
        const scenes = JSON.parse((await currentSurface.getAttribute("data-object-scenes"))!) as Array<{ id: string; left: number; top: number; width: number; height: number }>;
        const sourceScene = scenes.find(value => value.id === source.id), targetScene = scenes.find(value => value.id === target.id);
        expect(sourceScene).toBeTruthy(); expect(targetScene).toBeTruthy();
        const sceneToScreen = (point: { x: number; y: number }) => ({ x: currentCanvasBounds!.x + currentPanX + point.x * currentZoom, y: currentCanvasBounds!.y + currentPanY + point.y * currentZoom });
        const sourceCenter = sceneToScreen({ x: sourceScene!.left + sourceScene!.width / 2, y: sourceScene!.top + sourceScene!.height / 2 });
        const sourceTopLeft = sceneToScreen({ x: sourceScene!.left, y: sourceScene!.top }), sourceBottomRight = sceneToScreen({ x: sourceScene!.left + sourceScene!.width, y: sourceScene!.top + sourceScene!.height });
        expect(sourceCenter.x).toBeGreaterThanOrEqual(sourceTopLeft.x); expect(sourceCenter.x).toBeLessThanOrEqual(sourceBottomRight.x);
        expect(sourceCenter.y).toBeGreaterThanOrEqual(sourceTopLeft.y); expect(sourceCenter.y).toBeLessThanOrEqual(sourceBottomRight.y);
        const sourceHit = await page.evaluate((point) => { const element = document.elementFromPoint(point.x, point.y) as HTMLElement | null; return { fabric: element?.dataset.fabric ?? null, insideSurface: Boolean(element?.closest('[data-testid="board-fabric-surface"]')) }; }, sourceCenter);
        expect(sourceHit).toEqual({ fabric: "top", insideSurface: true });
        const destination = sceneToScreen({ x: sourceScene!.left + sourceScene!.width / 2 + 56 / currentZoom, y: targetScene!.top + sourceScene!.height / 2 + 3 / currentZoom });
        await page.mouse.move(sourceCenter.x, sourceCenter.y); await page.mouse.down(); await page.mouse.move(destination.x, destination.y, { steps: 12 });
        await expect(page.getByTestId("board-smart-guides")).toBeVisible({ timeout: 10_000 }); await page.mouse.up();
        await expect.poll(() => geometry(page)).not.toBe(original);
        const snapAfter = parseGeometry(await geometry(page)), snappedSource = snapAfter.find(value => value.id === source.id)!;
        expect(Math.abs(snappedSource.y - target.y)).toBeLessThanOrEqual(1); expect(closeGeometry(snappedSource, source)).toBe(false);
        await expect.poll(() => geometry(second)).toBe(JSON.stringify(snapAfter.sort((a, b) => String(a.id).localeCompare(String(b.id)))));
        await page.getByRole("button", { name: "撤销", exact: true }).click(); await expect.poll(() => geometry(page)).toBe(original); await expect.poll(() => geometry(second)).toBe(original);
      } finally { await secondContext.close(); }
    });

    test("smart preview cancel apply undo CAS and reload", async ({ page, request, browser, baseURL }) => {
      test.setTimeout(180_000);
      const { secondContext, second, original } = await setupMixedBoard(page, request, browser, baseURL);
      try {
        await marqueeAll(page); await page.getByRole("button", { name: "布局", exact: true }).click();
        await page.getByTestId("board-layout-tab-smart").click();
        await page.getByTestId("board-layout-smart-preview").click();
        await expect(page.getByRole("button", { name: "关闭布局", exact: true })).toBeHidden();
        await expect(page.getByTestId("board-layout-preview")).toBeVisible(); await expect.poll(() => geometry(page)).not.toBe(original); await expect.poll(() => geometry(second)).toBe(original);
        await page.getByTestId("board-layout-preview-cancel").click(); await expect.poll(() => geometry(page)).toBe(original);
        await page.getByRole("button", { name: "布局", exact: true }).click();
        await page.getByTestId("board-layout-tab-smart").click();
        await page.getByTestId("board-layout-smart-preview").click();
        await expect(page.getByRole("button", { name: "关闭布局", exact: true })).toBeHidden();
        await expect.poll(() => geometry(page)).not.toBe(original);
        const confirmedPreview = await geometry(page);
        await page.getByTestId("board-layout-preview-apply").click(); await expect(page.getByText("智能布局已应用。", { exact: true })).toBeVisible();
        await expect.poll(() => geometry(page)).toBe(confirmedPreview); await expect.poll(() => geometry(second)).toBe(confirmedPreview);
        await page.getByRole("button", { name: "撤销", exact: true }).click(); await expect.poll(() => geometry(page)).toBe(original); await expect.poll(() => geometry(second)).toBe(original);
        await page.getByRole("button", { name: "布局", exact: true }).click();
        await page.getByTestId("board-layout-tab-smart").click();
        await page.getByTestId("board-layout-smart-preview").click();
        await expect(page.getByRole("button", { name: "关闭布局", exact: true })).toBeHidden();
        const remoteObject = second.getByTestId("board-a11y-mirror").getByRole("button").first(); await remoteObject.focus(); await remoteObject.press("Enter");
        const remoteId = (await remoteObject.getAttribute("data-testid"))!.replace("board-a11y-object-", "");
        const remoteEditor = second.getByLabel("对象文字", { exact: true });
        await expect(remoteEditor).toBeFocused();await remoteEditor.fill("并发修改后的对象");
        await remoteEditor.press("Escape");await expectBoardSynced(second,30_000);
        const afterRemoteEdit = JSON.stringify(parseGeometry(original).map(value => value.id === remoteId ? { ...value, text: "并发修改后的对象" } : value));
        await expect.poll(() => geometry(second)).toBe(afterRemoteEdit);
        await expect(page.getByTestId(`board-a11y-object-${remoteId}`)).toHaveText("并发修改后的对象");
        await page.getByTestId("board-layout-preview-apply").click();
        await expect(page.getByText("应用失败：预览后对象已被其他协作者修改。", { exact: true })).toBeVisible();
        await expect.poll(() => geometry(page)).toBe(afterRemoteEdit);
        await page.reload(); await expectBoardSynced(page,30_000);
        await expect.poll(() => geometry(page)).toBe(afterRemoteEdit);
      } finally { await secondContext.close(); }
    });
  });
});

// These checks are a geometry/interaction guard, not a substitute for reviewing
// the attached screenshots against the visual acceptance rubric.
test("visual acceptance: compact selection in three viewports", async ({ page, request, browser, baseURL }, testInfo) => {
  test.setTimeout(180_000);
  const { secondContext, second, original, boardId, token } = await setupMixedBoard(page, request, browser, baseURL);
  try {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 1024, height: 768 }]) {
      await page.setViewportSize(viewport);
      await page.getByTestId("board-zoom-fit-board").click();
      for (const kind of ["sticky", "text"] as const) {
        await page.getByTestId("board-zoom-fit-board").click();
        const object = parseGeometry(original).find(value => value.kind === kind)!;
        const outline = page.getByTestId(`board-a11y-object-${object.id}`);
        await outline.focus(); await outline.press("Enter");
        await page.getByLabel("对象文字", { exact: true }).press("Escape");
        await page.getByTestId("board-tool-select").focus();
        const toolbar = page.getByTestId("board-context-toolbar");
        await expect(toolbar).toHaveCount(1); await expect(toolbar).toBeVisible();
        await expect(page.getByTestId("board-shared-properties")).not.toBeVisible();
        const bounds = await toolbar.boundingBox(); expect(bounds).not.toBeNull();
        expect(bounds!.x).toBeGreaterThanOrEqual(0); expect(bounds!.y).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width);
        expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height);
        expect(bounds!.height, "selection must not expose a full property form").toBeLessThanOrEqual(64);
        if (kind === "text") {
          const textHit = await page.evaluate((id) => {
            const surface = document.querySelector<HTMLElement>('[data-testid="board-fabric-surface"]')!;
            const canvas = surface.querySelector<HTMLCanvasElement>('canvas[data-fabric="top"]')!;
            const scene = (JSON.parse(surface.dataset.objectScenes!) as Array<{ id: string; left: number; top: number }>).find(value => value.id === id)!;
            const bounds = canvas.getBoundingClientRect(), zoom = Number(surface.dataset.viewportZoom);
            const x = bounds.x + Number(surface.dataset.viewportPanX) + (scene.left + 16) * zoom;
            const y = bounds.y + Number(surface.dataset.viewportPanY) + (scene.top + 12) * zoom;
            const hit = document.elementFromPoint(x, y);
            return { visible: x >= 0 && y >= 0 && x < innerWidth && y < innerHeight, covered: Boolean(hit?.closest('[data-board-chrome], header, [data-testid="board-context-toolbar"]')) };
          }, object.id);
          expect(textHit, "selected text must remain visible beneath global and contextual controls").toEqual({ visible: true, covered: false });
        }
        const uncovered = await page.evaluate(() => {
          const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="board-fabric-surface"] canvas[data-fabric="top"]')!;
          const rect = canvas.getBoundingClientRect(); let free = 0, total = 0;
          for (let y = rect.top + 8; y < rect.bottom; y += 16) for (let x = rect.left + 8; x < rect.right; x += 16) {
            total++; if (document.elementFromPoint(x, y) === canvas) free++;
          }
          return free / total;
        });
        expect(uncovered, "normal selection must leave at least 80% canvas uncovered").toBeGreaterThanOrEqual(.8);
        for (const tool of ["sticky", "shape", "draw"]) {
          const button = page.getByTestId(`board-add-${tool}`);
          await expect(button).toBeVisible(); const target = await button.boundingBox();
          expect(target!.width).toBeGreaterThanOrEqual(44); expect(target!.height).toBeGreaterThanOrEqual(44);
        }
        await expect(page.getByTestId("board-add-frame")).toHaveCount(0); // testid-gate: absent Frame creation stays hidden in the approved core-tool scope
        const screenshotPath = testInfo.outputPath(`${viewport.width}x${viewport.height}-${kind}-selected.png`);
        await page.screenshot({ path: screenshotPath });
        // Inspect 44px ports after fitting the selected object, so screen-space
        // visibility policy does not hide them at the whole-board overview zoom.
        await page.getByTestId("board-zoom-menu").click();
        await page.getByTestId("board-zoom-fit-selection").click();
        const handles = page.locator(`[data-testid^="connector-handle-${object.id}-"]`);
        await expect(handles).toHaveCount(4);
        for (const handle of await handles.all()) {
          await expect(handle).toBeVisible(); const target = await handle.boundingBox();
          expect(target!.width).toBeGreaterThanOrEqual(44); expect(target!.height).toBeGreaterThanOrEqual(44);
        }
        await verifyEditorConnectorEntry(page, boardId, async (method, path, data) => (await apiRequest(request, token, method, path, data)).json(), async () => {
          await page.screenshot({ path: testInfo.outputPath(`${viewport.width}x${viewport.height}-${kind}-connector-picker.png`) });
        });
        await outline.focus(); await outline.press("Enter");
        await page.getByLabel("对象文字", { exact: true }).press("Escape");
        await expect(handles).toHaveCount(4);
        await expect(page.getByTestId("board-add-frame")).toHaveCount(0); // testid-gate: absent Frame creation stays hidden after Connector cancellation
        await expect.poll(() => geometry(second)).toBe(original);
        await testInfo.attach(`${viewport.width}x${viewport.height}-${kind}-selected`, { path: screenshotPath, contentType: "image/png" });
      }
    }
    await expect.poll(() => geometry(page)).toBe(original);
  } finally { await secondContext.close(); }
});
