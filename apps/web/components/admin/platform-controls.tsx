"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { TabsTrigger } from "@/components/ui/tabs";
import { useI18n } from "@/lib/i18n/provider";

export function PlatformLink({ href, children }: { href: string; children: ReactNode }) {
  return <Button variant="outline" asChild><Link href={href} prefetch={false}>{children}</Link></Button>;
}

export function PlatformTab({ value, children }: { value: string; children: ReactNode }) {
  return <TabsTrigger value={value}
    className="shrink-0 px-1 py-3 text-13 data-[state=active]:border-brand-ink data-[state=active]:text-brand-ink">
    {children}
  </TabsTrigger>;
}

export function PlatformConfirmation({ title, context, confirm, cancel, children, submit }: {
  title: string; context: string; confirm: string; cancel: () => void; submit: () => void; children: ReactNode;
}) {
  const { t } = useI18n();
  return <Dialog open onOpenChange={(open) => { if (!open) cancel(); }}>
    <DialogContent className="overflow-y-auto [overflow-wrap:anywhere]">
      <DialogTitle className="pr-7">{title}</DialogTitle>
      <DialogDescription>{context}</DialogDescription>
      <div className="space-y-3 text-13">{children}</div>
      <DialogFooter>
        <Button variant="outline" onClick={cancel}>{t("adminCommon.cancel")}</Button>
        <Button variant="primary" onClick={submit} data-testid="platform-change-confirm">{confirm}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
