import type { ReactNode } from "react";
import { assertPreviewEnabled } from "@/lib/preview-guard";

export const dynamic = "force-dynamic";

/**
 * Server-side production guard for all `/preview/*` routes.
 *
 * Returns 404 in production unless `WORKSPACEX_ALLOW_PREVIEW=1` is set, while
 * remaining transparent in development and test runs (including client-component
 * preview pages).
 */
export default function PreviewLayout({ children }: { children: ReactNode }) {
  assertPreviewEnabled();
  return <>{children}</>;
}
