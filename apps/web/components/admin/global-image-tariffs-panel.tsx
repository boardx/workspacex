"use client";

import * as React from "react";
import {
  GLOBAL_IMAGE_CUSTOMER_FEN,
  GlobalImageModelId,
  globalImageTariffOperations as tariffs,
  nativeTariffOperations,
} from "@repo/contracts/billing-consumption";
import { useOptionalSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiRequest, ApiError } from "@/lib/api-client";
import type { MessageKey } from "@/lib/i18n/messages";
import { useI18n } from "@/lib/i18n/provider";
import { OperatorSessionBoundary } from "./operator-session-boundary";
import { PlatformConfirmation } from "./platform-controls";

const basis = nativeTariffOperations.getImagePricingBasis;
type Schedule = ReturnType<typeof tariffs.list.out.parse>;

// The service validates the CN catalog and computes the credit amounts during activation.
function readQuote(raw: unknown) {
  const catalog = basis.out.parse(raw);
  const [pack, next] = catalog.products
    .filter((product) => product.kind === "credit_topup")
    .sort((a, b) => a.amountMinor - b.amountMinor);
  if (catalog.market !== "cn" || !pack || pack.amountMinor === next?.amountMinor) {
    throw new Error("image_cny_quote_unavailable");
  }
  return { version: catalog.version, pack };
}

type Quote = ReturnType<typeof readQuote>;
type State =
  | { kind: "loading" | "publishing" | "denied" }
  | { kind: "failed"; message: MessageKey }
  | { kind: "active"; schedule: Schedule }
  | { kind: "draft"; schedule: Schedule; quote: Quote };

function decimal(hundredths: string | number) {
  const digits = String(hundredths).padStart(3, "0");
  return digits.slice(0, -2) + "." + digits.slice(-2);
}

function Prices({ schedule, quote }: { schedule: Schedule; quote?: Quote }) {
  const { t } = useI18n();
  return <>
    <Table aria-label={t("platformOps.images.title")}>
      <TableHeader>
        <TableRow>
          <TableHead>{t("platformOps.images.model")}</TableHead>
          <TableHead className="text-right">{t("platformOps.images.price")}</TableHead>
          {!quote && <TableHead className="text-right">{t("platformOps.images.credits")}</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {GlobalImageModelId.options.map((id) => {
          const row = schedule.items.find((item) => item.modelId === id);
          return <TableRow key={id}>
            <TableCell>{id}</TableCell>
            <TableCell className="text-right tabular-nums">
              {decimal(row?.customerAmountMinor ?? GLOBAL_IMAGE_CUSTOMER_FEN[id])}
            </TableCell>
            {row && <TableCell className="text-right tabular-nums">{decimal(row.hundredthsPerQuantum)}</TableCell>}
          </TableRow>;
        })}
      </TableBody>
    </Table>
    <div className="space-y-1 text-12 text-muted-foreground [overflow-wrap:anywhere]">
      {quote && <p>{t("platformOps.images.basis", {
        sku: quote.pack.sku, amount: decimal(quote.pack.amountMinor), credits: quote.pack.credits,
      })}</p>}
      <p>{t("platformOps.images.catalog", { version: quote?.version ?? schedule.items[0]!.catalogVersion })}</p>
      {schedule.revision && <p>{t("platformOps.images.revision", { revision: schedule.revision })}</p>}
    </div>
  </>;
}

export function GlobalImageTariffsPanel({ market }: { market?: "cn" | "us" }) {
  const auth = useOptionalSession();
  const { t } = useI18n();
  if (auth?.status !== "authenticated" || !auth.session?.currentOrgId || !auth.session.sessionToken) return null;
  if (market === "us") return <p className="text-13 text-muted-foreground">{t("platformOps.images.market")}</p>;
  return <OperatorSessionBoundary>
    <ImagePricing orgId={auth.session.currentOrgId} sessionToken={auth.session.sessionToken} />
  </OperatorSessionBoundary>;
}

function ImagePricing({ orgId, sessionToken }: { orgId: string; sessionToken: string }) {
  const { t } = useI18n();
  const [state, setState] = React.useState<State>({ kind: "loading" });
  const [review, setReview] = React.useState(false);
  const pending = React.useRef<AbortController | null>(null);

  const sync = React.useCallback(async (draft?: Extract<State, { kind: "draft" }>) => {
    if (pending.current) return;
    setReview(false);
    const controller = new AbortController();
    pending.current = controller;
    const options = { signal: controller.signal, sessionToken };
    setState({ kind: draft ? "publishing" : "loading" });
    let message: MessageKey = "platformOps.images.readFailed";
    try {
      let saved: Schedule | undefined;
      if (draft) {
        message = "platformOps.images.publishFailed";
        const body = tariffs.activate.in.parse({
          expectedRevision: draft.schedule.revision,
          expectedCatalogVersion: draft.quote.version,
        });
        const result = await apiRequest(tariffs.activate.path, { ...options, method: tariffs.activate.method, body });
        if (controller.signal.aborted) return;
        message = "platformOps.images.mismatch";
        saved = tariffs.activate.out.parse(result);
      }
      const schedule = tariffs.list.out.parse(await apiRequest(tariffs.list.path, options));
      if (controller.signal.aborted) return;
      if (saved && (schedule.revision === null || saved.revision !== schedule.revision ||
        schedule.items.some((row) => row.catalogVersion !== draft?.quote.version ||
          JSON.stringify(row) !== JSON.stringify(saved.items.find((item) => item.modelId === row.modelId))))) {
        setState({ kind: "failed", message });
      } else if (schedule.revision !== null) {
        setState({ kind: "active", schedule });
      } else {
        message = "platformOps.images.basisFailed";
        const query = basis.in.parse({ orgId });
        const quote = readQuote(await apiRequest(basis.path, { ...options, query }));
        if (!controller.signal.aborted) setState({ kind: "draft", schedule, quote });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && [401, 403].includes(error.status)) {
        setState({ kind: "denied" });
      } else {
        if (error instanceof ApiError && error.status === 409) message = "platformOps.images.conflict";
        setState({ kind: "failed", message });
      }
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }, [orgId, sessionToken]);

  React.useEffect(() => {
    void sync();
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [sync]);

  if (state.kind === "denied") return null;
  return <section aria-label={t("platformOps.images.title")} className="space-y-3 border-t border-border pt-3 text-13">
    <h3 className="text-14 font-semibold">{t("platformOps.images.title")}</h3>
    {state.kind === "loading" && <p role="status">{t("platformOps.images.loading")}</p>}
    {state.kind === "publishing" && <p role="status">{t("platformOps.images.publishing")}</p>}
    {state.kind === "failed" && <p role="alert">{t(state.message)}</p>}
    {state.kind === "active" && <>
      <p role="status">{t("platformOps.images.active")}</p>
      <Prices schedule={state.schedule} />
    </>}
    {state.kind === "draft" && <>
      <p role="status">{t("platformOps.images.inactive")}</p>
      <Prices schedule={state.schedule} quote={state.quote} />
      <Button variant="primary" onClick={() => setReview(true)}>{t("platformOps.images.review")}</Button>
      {review && <PlatformConfirmation title={t("platformOps.images.confirmTitle")} context={t("platformOps.images.scope")}
        confirm={t("platformOps.images.confirm")} cancel={() => setReview(false)} submit={() => void sync(state)}>
        <Prices schedule={state.schedule} quote={state.quote} />
      </PlatformConfirmation>}
    </>}
    {(state.kind === "failed" || state.kind === "active") &&
      <Button variant="outline" onClick={() => void sync()}>{t("platformOps.images.refresh")}</Button>}
  </section>;
}
