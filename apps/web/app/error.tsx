"use client";
import { useI18n } from "@/lib/i18n/provider";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { reportClientError } from "@/lib/report-client-error";

/**
 * Next.js App Router 的路由级错误边界——渲染期抛出的异常（React 组件树内）
 * 在这里被接住，而不是让整个页面白屏且什么都不上报。
 *
 * ⚠ `useEffect` 里上报，不在渲染体里：上报是一次副作用，且只在这个错误
 *   第一次被这个边界接住时发生一次，不随重渲染重复触发。
 * ⚠ `reportClientError` 本身不抛出、不阻塞（见该文件头）——这层不需要,
 *   也不应该等它。
 */
export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { t } = useI18n();
  React.useEffect(() => {
    reportClientError(error);
  }, [error]);

  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-14 font-medium">{t("shell.errorBoundary.title")}</p>
      <p className="max-w-md text-12 text-muted-foreground">
        {t("shell.errorBoundary.description")}
      </p>
      <Button
        size="sm"
        variant="outline"
        onClick={() => reset()}
        className="mt-1"
        data-testid="app-error-boundary-retry"
      >
        {t("shell.errorBoundary.retry")}
      </Button>
    </div>
  );
}
