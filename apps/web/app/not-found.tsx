import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-6 text-center text-foreground">
      <div className="max-w-md rounded-2xl border border-border bg-card p-8 shadow-sm">
        <p className="text-sm font-semibold tracking-wider text-primary">404</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">页面不存在或已迁移</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          你访问的地址暂时没有对应页面。可以返回工作台首页，或从左侧导航进入目标模块。
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <Link
            href="/home"
            className="inline-flex h-10 items-center justify-center rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
          >
            返回工作台首页
          </Link>
          <Link
            href="/chat"
            className="inline-flex h-10 items-center justify-center rounded-lg border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted"
          >
            去对话
          </Link>
        </div>
      </div>
    </main>
  );
}
