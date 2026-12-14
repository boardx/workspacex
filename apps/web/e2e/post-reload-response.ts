import type { Frame, Page, Request, Response } from "@playwright/test";

export type PostReloadPage = Pick<Page, "mainFrame" | "on" | "off" | "reload" | "waitForResponse">;

/**
 * Reloads `page` and resolves with the first matching response whose request
 * was initiated *after* the main frame committed the reload navigation.
 *
 * Why (#8291): `Promise.all([page.waitForResponse(pred), page.reload()])` can
 * match an in-flight response belonging to the *pre-reload* document (e.g. a
 * React StrictMode duplicate fetch whose headers arrive milliseconds before
 * `page.reload()` commits). Once the reload commits, Chromium unloads the old
 * document and evicts its response bodies, causing `response.json()` to throw:
 *   `Protocol error (Network.getResponseBody): No resource with given identifier found`
 */
export async function reloadAndWaitForResponse(
  page: PostReloadPage,
  predicate: (response: Response) => boolean | Promise<boolean>,
): Promise<Response> {
  let reloadCommitted = false;
  const postReloadRequests = new WeakSet<Request>();
  const mainFrame = page.mainFrame();

  const onFrameNavigated = (frame: Frame) => {
    if (frame === mainFrame) {
      reloadCommitted = true;
    }
  };
  const onRequest = (request: Request) => {
    if (reloadCommitted) {
      postReloadRequests.add(request);
    }
  };

  page.on("framenavigated", onFrameNavigated);
  page.on("request", onRequest);
  try {
    const [response] = await Promise.all([
      page.waitForResponse((res) => {
        if (!postReloadRequests.has(res.request())) return false;
        return predicate(res);
      }),
      page.reload(),
    ]);
    return response;
  } finally {
    page.off("framenavigated", onFrameNavigated);
    page.off("request", onRequest);
  }
}
