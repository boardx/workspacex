import { notFound } from "next/navigation";

/**
 * Returns true when internal preview, fixture, and design-system showcase routes
 * are allowed to render.
 *
 * In non-production environments (development / test), preview routes remain
 * enabled so local development and Playwright verification lanes work without
 * extra configuration. In production, they are disabled by default and require
 * an explicit `WORKSPACEX_ALLOW_PREVIEW=1` opt-in.
 */
export function isPreviewEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV !== "production" || env.WORKSPACEX_ALLOW_PREVIEW === "1";
}

/**
 * Blocks access to internal preview, dev fixture, and showcase routes in
 * production unless `WORKSPACEX_ALLOW_PREVIEW=1` is explicitly set.
 *
 * Invoke this from a Server Component layout or page before rendering route
 * content so unauthorized production requests receive a 404 via `notFound()`.
 */
export function assertPreviewEnabled(env: NodeJS.ProcessEnv = process.env): void {
  if (!isPreviewEnabled(env)) {
    notFound();
  }
}
