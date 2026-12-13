import type { ReactNode } from "react";
import { assertPreviewEnabled } from "@/lib/preview-guard";

export const dynamic = "force-dynamic";

/**
 * Server-side production guard for all `/dev/*` development fixture routes.
 *
 * Returns 404 in production unless `WORKSPACEX_ALLOW_PREVIEW=1` is set.
 * Individual fixtures may still enforce stricter opt-in flags.
 */
export default function DevLayout({ children }: { children: ReactNode }) {
  assertPreviewEnabled();
  return <>{children}</>;
}
