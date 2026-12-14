"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/shell/app-shell";
import { ModelRoutingPolicyPanel } from "@/components/shell/model-routing-policy-panel";
import { Button } from "@/components/ui/button";

export default function ModelPolicySettingsPage(): JSX.Element {
  return (
    <AppShell previewRole={null} hideTopBar>
      <main data-testid="model-policy-settings-page" className="min-h-full bg-background px-4 py-6 sm:px-6">
        <div className="mx-auto max-w-4xl space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
            <div>
              <h1 className="text-20 font-semibold text-foreground">
                本地模型配置与路由策略
              </h1>
              <p className="mt-1 text-13 text-muted-foreground">
                配置 A/B/C/D 四套策略预设、6 大能力槽位、BYOK 密钥、月度 Token 预算自动降级与本地附件隐私锁。
              </p>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href="/chat">
                <ArrowLeft aria-hidden className="mr-1.5 h-3.5 w-3.5" />
                返回对话
              </Link>
            </Button>
          </div>

          <div className="rounded-container border border-border bg-card p-5">
            <ModelRoutingPolicyPanel initialTab="policy" />
          </div>
        </div>
      </main>
    </AppShell>
  );
}
