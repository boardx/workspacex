"use client";
import * as React from "react";
import Link from "next/link";
import { auth } from "@repo/contracts";
import { ApiError } from "@/lib/api-client";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/provider";

export function CreateOrganizationDialog({
  open,
  onOpenChange,
  create,
  onSelect,
  requireSignIn = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  create: (name: string, requestId: string) => Promise<{ orgId: string; orgName: string }>;
  onSelect: (orgId: string) => void;
  requireSignIn?: boolean;
}) {
  const { t, locale } = useI18n();
  const [name, setName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [errorKind, setErrorKind] = React.useState<
    "invalidName" | "authRequired" | "emailNotVerified" | "failed" | null
  >(null);
  const [created, setCreated] = React.useState<{ orgId: string; orgName: string } | null>(null);
  const request = React.useRef<{ name: string; id: string } | null>(null);
  const submitting = React.useRef(false);

  const close = (next: boolean) => {
    if (submitting.current) return;
    // Keep an uncertain request across cancel/reopen so retry cannot create a duplicate.
    if (!next && (created || !request.current)) {
      request.current = null;
      setName("");
      setCreated(null);
      setErrorKind(null);
    }
    onOpenChange(next);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting.current) return;
    const input = auth.operations.createOrganization.in.safeParse({
      orgName: name,
      requestId: request.current?.id ?? crypto.randomUUID(),
    });
    if (!input.success) {
      setErrorKind("invalidName");
      return;
    }
    if (requireSignIn) {
      setErrorKind("authRequired");
      return;
    }
    request.current ??= { name: input.data.orgName, id: input.data.requestId };
    submitting.current = true;
    setBusy(true);
    setErrorKind(null);
    try {
      setCreated(await create(request.current.name, request.current.id));
    } catch (err) {
      // The organization endpoint also returns HTTP 401 for an unverified email.
      if (err instanceof ApiError && err.reasonCode === "EMAIL_NOT_VERIFIED") {
        request.current = null;
        setErrorKind("emailNotVerified");
      } else if (err instanceof ApiError && (err.status === 401 || err.reasonCode === "SESSION_REVOKED")) {
        request.current = null;
        setErrorKind("authRequired");
      } else {
        setErrorKind("failed");
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const errorMessage =
    errorKind === "invalidName"
      ? t("shell.createOrg.errorInvalidName")
      : errorKind === "authRequired"
        ? !requireSignIn
          ? t("projects.sessionExpired")
          : locale === "en"
            ? "Creating an organization requires a WorkspaceX cloud account. Please sign in or register first."
            : "新建组织需要登录 WorkspaceX 云端账号，当前处于本机免登录模式。请先登录或免费注册后再创建。"
        : errorKind === "emailNotVerified"
          ? locale === "en"
            ? "Please verify your email address before creating an organization."
            : "当前账号邮箱尚未验证，请先完成邮箱验证后再创建组织。"
          : errorKind === "failed"
            ? t("shell.createOrg.errorFailed")
            : null;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent hideClose={busy} data-testid="create-organization-dialog">
        <DialogTitle>
          {created ? t("shell.createOrg.titleCreated") : t("shell.createOrg.titleNew")}
        </DialogTitle>
        <DialogDescription>
          {created
            ? t("shell.createOrg.descCreated", { name: created.orgName })
            : t("shell.createOrg.descNew")}
        </DialogDescription>
        {created ? (
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => close(false)}>
              {t("shell.createOrg.done")}
            </Button>
            <Button
              onClick={() => {
                const id = created.orgId;
                close(false);
                onSelect(id);
              }}
            >
              {t("shell.createOrg.switchToNew")}
            </Button>
          </div>
        ) : (
          <form
            onSubmit={(event) => {
              void submit(event);
            }}
            className="space-y-4"
          >
            <label className="block space-y-2 text-13" htmlFor="new-organization-name">
              <span>{t("shell.createOrg.nameLabel")}</span>
              <Input
                id="new-organization-name"
                data-testid="new-organization-name"
                value={name}
                maxLength={100}
                disabled={busy || request.current !== null}
                autoFocus
                onChange={(event) => setName(event.target.value)}
                aria-describedby={errorMessage ? "organization-create-error" : undefined}
              />
            </label>
            {errorMessage && (
              <div id="organization-create-error" role="alert" className="space-y-2 text-13 text-destructive">
                <p>{errorMessage}</p>
                {errorKind === "authRequired" ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href="/login"
                      onClick={() => close(false)}
                      className="inline-flex items-center rounded-control bg-primary px-3 py-1 text-12 font-medium text-primary-foreground transition-colors duration-fast hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {locale === "en" ? "Sign In" : "立即登录"}
                    </Link>
                    <Link
                      href="/register"
                      onClick={() => close(false)}
                      className="inline-flex items-center rounded-control border border-border bg-card px-3 py-1 text-12 font-medium text-foreground transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {locale === "en" ? "Register Free" : "免费注册"}
                    </Link>
                  </div>
                ) : null}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={busy} onClick={() => close(false)}>
                {t("shell.createOrg.cancel")}
              </Button>
              <Button
                variant="primary"
                type="submit"
                disabled={busy}
                data-testid="create-organization-submit"
              >
                {busy
                  ? t("shell.createOrg.creating")
                  : errorMessage && request.current
                    ? t("shell.createOrg.retry")
                    : t("shell.createOrg.submit")}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
