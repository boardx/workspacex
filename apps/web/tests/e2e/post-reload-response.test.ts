/**
 * Regression test for #8291: `reloadAndWaitForResponse` must never capture an
 * in-flight pre-reload response whose body Chromium evicts once the reload
 * commits.
 */
import type { Frame, Request, Response } from "@playwright/test";
import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { reloadAndWaitForResponse, type PostReloadPage } from "../../e2e/post-reload-response";

type FakeResponse = {
  id: string;
  url: () => string;
  request: () => Request;
  json: () => Promise<unknown>;
};

function createFakePage(scenario: (emitters: {
  emitter: EventEmitter;
  mainFrame: Frame;
  subFrame: Frame;
  makeResponse: (id: string, url: string, req: Request, evicted?: boolean) => FakeResponse;
  emitResponse: (res: FakeResponse) => void;
}) => Promise<void>) {
  const emitter = new EventEmitter();
  const mainFrame = { name: () => "" } as unknown as Frame;
  const subFrame = { name: () => "sub" } as unknown as Frame;
  const waiters: Array<{
    predicate: (res: Response) => boolean | Promise<boolean>;
    resolve: (res: Response) => void;
  }> = [];

  const makeResponse = (id: string, url: string, req: Request, evicted = false): FakeResponse => ({
    id,
    url: () => url,
    request: () => req,
    json: async () => {
      if (evicted) {
        throw new Error(
          "response.json: Protocol error (Network.getResponseBody): No resource with given identifier found",
        );
      }
      return { id };
    },
  });

  const emitResponse = (res: FakeResponse) => {
    for (let i = waiters.length - 1; i >= 0; i -= 1) {
      const waiter = waiters[i];
      if (!waiter) continue;
      if (waiter.predicate(res as unknown as Response)) {
        waiters.splice(i, 1);
        waiter.resolve(res as unknown as Response);
      }
    }
  };

  const page: PostReloadPage = {
    mainFrame: () => mainFrame,
    on: ((event: string, listener: (...args: unknown[]) => void) => {
      emitter.on(event, listener);
      return page;
    }) as PostReloadPage["on"],
    off: ((event: string, listener: (...args: unknown[]) => void) => {
      emitter.off(event, listener);
      return page;
    }) as PostReloadPage["off"],
    waitForResponse: ((predicate: (res: Response) => boolean | Promise<boolean>) =>
      new Promise<Response>((resolve) => {
        waiters.push({ predicate, resolve });
      })) as PostReloadPage["waitForResponse"],
    reload: (async () => {
      await scenario({ emitter, mainFrame, subFrame, makeResponse, emitResponse });
      return null;
    }) as PostReloadPage["reload"],
  };

  return { page, emitter };
}

const ACTIVITY_URL = "http://127.0.0.1:25776/identity/me/activity?cursor=&limit=20&displayFormat=structured-v1";

describe("reloadAndWaitForResponse (#8291)", () => {
  it("ignores an in-flight pre-reload response that arrives before reload commits and returns the post-reload response", async () => {
    const staleReq = { url: () => ACTIVITY_URL } as unknown as Request;
    const freshReq = { url: () => ACTIVITY_URL } as unknown as Request;

    const { page, emitter } = createFakePage(async ({ emitter: ev, mainFrame, makeResponse, emitResponse }) => {
      // Stale StrictMode duplicate from the old document responds right before commit.
      emitResponse(makeResponse("stale-pre-reload", ACTIVITY_URL, staleReq, true));
      // Main frame commits the reload; old document responses are now evicted.
      ev.emit("framenavigated", mainFrame);
      // New document mounts and fetches activity.
      ev.emit("request", freshReq);
      emitResponse(makeResponse("fresh-post-reload", ACTIVITY_URL, freshReq, false));
    });

    const response = await reloadAndWaitForResponse(page, (res) => {
      const url = new URL(res.url());
      return url.pathname === "/identity/me/activity" && url.searchParams.get("displayFormat") === "structured-v1";
    });

    await expect(response.json()).resolves.toEqual({ id: "fresh-post-reload" });
    expect(emitter.listenerCount("framenavigated")).toBe(0);
    expect(emitter.listenerCount("request")).toBe(0);
  });

  it("ignores a pre-reload request whose response arrives after reload commits and ignores subframe navigations", async () => {
    const staleReq = { url: () => ACTIVITY_URL } as unknown as Request;
    const subFrameReq = { url: () => ACTIVITY_URL } as unknown as Request;
    const freshReq = { url: () => ACTIVITY_URL } as unknown as Request;

    const { page, emitter } = createFakePage(async ({ emitter: ev, mainFrame, subFrame, makeResponse, emitResponse }) => {
      // A subframe navigation must not mark the main-frame reload as committed.
      ev.emit("framenavigated", subFrame);
      ev.emit("request", subFrameReq);
      emitResponse(makeResponse("subframe-pre-reload", ACTIVITY_URL, subFrameReq, true));

      // Main-frame reload commits.
      ev.emit("framenavigated", mainFrame);
      // Even if a pre-reload request's response event arrives late, it was not initiated post-reload.
      emitResponse(makeResponse("late-stale", ACTIVITY_URL, staleReq, true));

      // Post-reload request succeeds.
      ev.emit("request", freshReq);
      emitResponse(makeResponse("fresh-post-reload", ACTIVITY_URL, freshReq, false));
    });

    const response = await reloadAndWaitForResponse(page, (res) =>
      new URL(res.url()).pathname === "/identity/me/activity",
    );

    await expect(response.json()).resolves.toEqual({ id: "fresh-post-reload" });
    expect(emitter.listenerCount("framenavigated")).toBe(0);
    expect(emitter.listenerCount("request")).toBe(0);
  });

  it("removes event listeners even if page.reload() rejects", async () => {
    const { page, emitter } = createFakePage(async () => {
      throw new Error("reload failed");
    });

    await expect(reloadAndWaitForResponse(page, () => true)).rejects.toThrow("reload failed");
    expect(emitter.listenerCount("framenavigated")).toBe(0);
    expect(emitter.listenerCount("request")).toBe(0);
  });
});
