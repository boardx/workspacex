"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { adminCatalogOperations as catalog } from "@repo/contracts/billing-pricing";
import type { z } from "zod";
import { apiRequest, ApiError } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { PlatformConfirmation } from "./platform-controls";
import { WelcomeCreditSettings } from "./welcome-credit-settings";
import { Input } from "@/components/ui/input";

type Product = z.infer<typeof catalog.update.out>;
type Catalog = z.infer<typeof catalog.list.out>;

async function loadCatalog(market: Product["market"], signal?: AbortSignal) {
  return catalog.list.out.parse(await apiRequest(`${catalog.list.path}?market=${market}`, { signal }));
}

// Compare the minor-unit values that would be sent, so 29 and 29.00 are the same price.
function editedValues(product: Product, element: HTMLFormElement) {
  const form = new FormData(element);
  const number = (name: string) => Number(form.get(name));
  const values = {
    amountMinor: Math.round(number("price") * 100),
    baseCredits: number("base"), bonusCredits: number("bonus"), enabled: form.has("enabled"),
    teamTerms: product.values.teamTerms ? {
      includedSeats: number("seats"),
      additionalSeatAmountMinor: Math.round(number("seatPrice") * 100),
      additionalSeatMonthlyCredits: number("seatCredits"),
    } : null,
  };
  const previous = product.values;
  const unchanged = values.amountMinor === previous.amountMinor
    && values.baseCredits === previous.baseCredits
    && values.bonusCredits === previous.bonusCredits
    && values.enabled === previous.enabled
    && values.teamTerms?.includedSeats === previous.teamTerms?.includedSeats
    && values.teamTerms?.additionalSeatAmountMinor === previous.teamTerms?.additionalSeatAmountMinor
    && values.teamTerms?.additionalSeatMonthlyCredits === previous.teamTerms?.additionalSeatMonthlyCredits;
  return unchanged ? null : values;
}

export function ProductCatalogSettings({ kind, market }: { kind: Product["kind"]; market: Product["market"] }) {
  const { locale } = useI18n();
  const zh = locale === "zh-CN";
  const [data, setData] = useState<Catalog>();
  const [editing, setEditing] = useState<Product>();
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  const price = useRef<HTMLInputElement>(null);
  const [changed, setChanged] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [message, setMessage] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setData(undefined);
    setMessage("");
    void loadCatalog(market, controller.signal).then(value => {
      if (!controller.signal.aborted) setData(value);
    }).catch(() => {
      if (!controller.signal.aborted) setMessage(zh ? "无法读取市场配置。" : "Market configuration could not be loaded.");
    });
    return () => controller.abort();
  }, [market, refresh, zh]);

  useEffect(() => {
    if (editing) price.current?.focus();
  }, [editing]);

  function requestClose() {
    if (inFlight.current) return;
    if (changed) setDiscarding(true);
    else closeEditor();
  }

  function closeEditor() {
    if (inFlight.current) return;
    setDiscarding(false);
    setEditing(undefined);
    setMessage("");
    setConflict(false);
  }

  async function refreshEditor() {
    if (!editing || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const latest = await loadCatalog(market);
      const item = latest.items.find(row => row.sku === editing.sku && row.kind === kind && row.market === market);
      setData(latest);
      setEditing(latest.writable ? item : undefined);
      setChanged(false);
      setConflict(false);
      setMessage(item ? "" : (zh ? "当前市场已找不到该商品。" : "This product is no longer available in this market."));
    } catch {
      setMessage(zh ? "刷新失败，请重试。" : "Could not refresh. Try again.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || !data?.writable || inFlight.current || conflict || editing.market !== market || editing.kind !== kind) return;
    const values = editedValues(editing, event.currentTarget);
    if (!values) return;
    inFlight.current = true;
    setBusy(true);
    setMessage("");
    try {
      const body = catalog.update.in.parse({
        market: editing.market, sku: editing.sku, expectedRevision: editing.revision,
        values,
      });
      const product = catalog.update.out.parse(await apiRequest(catalog.update.path, { method: "PATCH", body }));
      setData((previous) => previous && {
        ...previous, items: previous.items.map((item) => item.sku === product.sku ? product : item),
      });
      setEditing(undefined);
      setMessage(zh ? "已保存。新报价立即使用更新后的配置。" : "Saved. New quotes use the updated settings.");
    } catch (error) {
      const stale = error instanceof ApiError && error.status === 409;
      setConflict(stale);
      setMessage(stale
        ? (zh ? "配置已被修改，请刷新后重试。" : "Settings have changed. Refresh and try again.")
        : (zh ? "保存失败，请检查输入或重试。" : "Save failed. Check the inputs or try again."));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const fields: ReadonlyArray<readonly [string, string, number, number, boolean?]> = editing ? [
    ["price", `${zh ? "价格" : "Price"} (${editing.currency})`, editing.values.amountMinor / 100, 0.01],
    ["base", zh ? "基础积分" : "Base credits", editing.values.baseCredits, 1, editing.values.teamTerms !== null],
    ["bonus", zh ? "赠送积分" : "Bonus credits", editing.values.bonusCredits, 1, editing.values.teamTerms !== null],
    ...(editing.values.teamTerms ? [
      ["seats", zh ? "包含席位" : "Included seats", editing.values.teamTerms.includedSeats, 1, true],
      ["seatPrice", `${zh ? "额外席位价格" : "Additional seat price"} (${editing.currency})`, editing.values.teamTerms.additionalSeatAmountMinor / 100, 0.01],
      ["seatCredits", zh ? "额外席位每月积分" : "Monthly credits per additional seat", editing.values.teamTerms.additionalSeatMonthlyCredits, 1, true],
    ] as const : []),
  ] as const : [];

  return (
    <section className="space-y-3 rounded-card border border-border bg-card p-4">
      {kind === "credit_topup" && <WelcomeCreditSettings key={market} market={market} />}
      {!data && !message && <p role="status">{zh ? "正在读取配置…" : "Loading settings…"}</p>}
      {data && !data.writable && <p>{zh ? "当前部署尚未配置商品写入连接。" : "The catalog writer is unavailable in this deployment."}</p>}
      {data && (
        <div className="overflow-x-auto rounded-control border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-muted-foreground">
              <tr>
                <th scope="col" className="p-3">{zh ? "配置项" : "Setting"}</th>
                <th scope="col" className="p-3">{zh ? "作用范围" : "Scope"}</th>
                <th scope="col" className="p-3">{zh ? "当前生效值" : "Effective value"}</th>
                <th scope="col" className="p-3"><span className="sr-only">{zh ? "操作" : "Actions"}</span></th>
              </tr>
            </thead>
            <tbody>
              {data.items.filter((item) => item.kind === kind).map((item) => (
                <tr key={item.sku} className="border-t border-border">
                  <th scope="row" className="p-3 font-medium">{item.sku}</th>
                  <td className="p-3">{item.currency}</td>
                  <td className="p-3">
                    {new Intl.NumberFormat(locale, { style: "currency", currency: item.currency }).format(item.values.amountMinor / 100)}
                    {" · "}{item.values.baseCredits + item.values.bonusCredits} {zh ? "积分" : "credits"}
                    {" · "}{item.values.enabled ? (zh ? "已上架" : "Enabled") : (zh ? "已下架" : "Disabled")}
                  </td>
                  <td className="p-3 text-right">
                    <Button size="sm" variant="ghost" disabled={!data.writable || busy} onClick={event => {
                      opener.current = event.currentTarget;
                      setChanged(false);
                      setConflict(false);
                      setMessage("");
                      setEditing(item);
                    }}>
                      {zh ? "编辑" : "Edit"}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <Dialog open onOpenChange={open => { if (!open) requestClose(); }}>
          <DialogContent hideClose={busy} aria-describedby={undefined} aria-busy={busy}
            onCloseAutoFocus={event => { event.preventDefault(); opener.current?.focus(); }}
            className="inset-y-0 left-auto right-0 top-auto h-full max-h-none w-full max-w-md translate-x-0 translate-y-0 overflow-y-auto rounded-none border-y-0 border-r-0 bg-card">
            <form key={editing.sku + editing.revision} onSubmit={save} className="space-y-4"
              onChange={event => {
                setChanged(editedValues(editing, event.currentTarget) !== null);
                if (!conflict) setMessage("");
              }}>
              <DialogTitle className="break-words pr-8 text-lg font-semibold">{zh ? "编辑商品" : "Edit product"} · {editing.sku}</DialogTitle>
              {fields.map(([name, label, value, step, fixed]) => (
                <label key={name} className="grid gap-1 text-sm">
                  {label}
                  <Input ref={name === "price" ? price : undefined} name={name} type="number" step={step} min={name === "bonus" ? 0 : step}
                    defaultValue={value} required readOnly={fixed} disabled={busy} />
                </label>
              ))}
              {editing.values.teamTerms && (
                <p className="text-sm text-muted-foreground">
                  {zh ? "团队席位和积分额度由当前套餐规则固定。" : "Team seats and credits are fixed by the current plan policy."}
                </p>
              )}
              <label className="flex gap-2 text-sm">
                <input name="enabled" type="checkbox" defaultChecked={editing.values.enabled} disabled={busy} />
                {zh ? "上架" : "Enabled"}
              </label>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" disabled={busy} onClick={requestClose}>{zh ? "取消" : "Cancel"}</Button>
                <Button variant="primary" type="submit" disabled={busy || !changed || conflict || !data?.writable}>{zh ? "保存并生效" : "Save and apply"}</Button>
              </div>
              {message && <p role="alert" className="text-13 text-destructive">{message}</p>}
              {conflict && <div className="space-y-2">
                <p className="text-12 text-muted-foreground">{zh ? "刷新将用最新配置替换当前输入。" : "Refreshing will replace your edits with the latest settings."}</p>
                <Button type="button" variant="outline" disabled={busy} onClick={() => void refreshEditor()}>
                  {zh ? "刷新配置" : "Refresh settings"}
                </Button>
              </div>}
            </form>
            {discarding && <PlatformConfirmation
              title={zh ? "放弃商品修改？" : "Discard product changes?"}
              context={editing.sku}
              confirm={zh ? "放弃修改" : "Discard changes"}
              cancel={() => { setDiscarding(false); requestAnimationFrame(() => price.current?.focus()); }}
              submit={closeEditor}>
              {zh ? "尚未保存的价格、积分和上架状态将丢失。" : "Unsaved pricing, credit and availability changes will be lost."}
            </PlatformConfirmation>}
          </DialogContent>
        </Dialog>
      )}
      {!editing && message && <p role="status">{message}</p>}
      {!editing && message && (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setEditing(undefined); setRefresh((value) => value + 1); }}>
          {zh ? "刷新配置" : "Refresh settings"}
        </Button>
      )}
    </section>
  );
}
