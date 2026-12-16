"use client";
import * as React from "react";
import { auth } from "@repo/contracts";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/provider";

export function CreateOrganizationDialog({
  open,
  onOpenChange,
  create,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  create: (name: string, requestId: string) => Promise<{ orgId: string; orgName: string }>;
  onSelect: (orgId: string) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [errorKind, setErrorKind] = React.useState<"invalidName" | "failed" | null>(null);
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
    request.current ??= { name: input.data.orgName, id: input.data.requestId };
    submitting.current = true;
    setBusy(true);
    setErrorKind(null);
    try {
      setCreated(await create(request.current.name, request.current.id));
    } catch {
      setErrorKind("failed");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const errorMessage =
    errorKind === "invalidName"
      ? t("shell.createOrg.errorInvalidName")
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
              <p id="organization-create-error" role="alert" className="text-13 text-destructive">
                {errorMessage}
              </p>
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
