"use client";

import * as React from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/provider";
import { importSkillStarterPack } from "@/lib/live-skill-starter-import";

type ResultState =
  | { readonly status: "idle" }
  | { readonly status: "submitting" }
  | { readonly status: "success"; readonly count: number; readonly refreshError?: string }
  | { readonly status: "error"; readonly message: string };

export function SkillStarterImportPanel({ onImported }: { onImported(): Promise<boolean> }) {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const [packId, setPackId] = React.useState("");
  const [packVersion, setPackVersion] = React.useState("");
  const [idempotencyKey, setIdempotencyKey] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<ResultState>({ status: "idle" });
  const active = React.useRef(true);
  const requestGeneration = React.useRef(0);

  React.useEffect(() => () => {
    active.current = false;
    requestGeneration.current += 1;
  }, []);

  const changeCoordinate = (
    setter: React.Dispatch<React.SetStateAction<string>>,
    value: string,
  ) => {
    setter(value);
    setIdempotencyKey(null);
    setResult({ status: "idle" });
  };

  const submit = async () => {
    const trimmedPackId = packId.trim();
    const trimmedVersion = packVersion.trim();
    if (!trimmedPackId || !trimmedVersion) return;
    const requestKey = idempotencyKey ?? window.crypto.randomUUID();
    if (!idempotencyKey) setIdempotencyKey(requestKey);
    const request = ++requestGeneration.current;
    setResult({ status: "submitting" });
    let imported;
    try {
      imported = await importSkillStarterPack({
        packId: trimmedPackId,
        packVersion: trimmedVersion,
        idempotencyKey: requestKey,
      });
    } catch (error) {
      if (!active.current || request !== requestGeneration.current) return;
      const message = error instanceof ApiError
        ? error.reasonCode ?? `HTTP ${error.status}`
        : error instanceof Error ? error.message : t("bilingualR13R14.common.unknownError");
      setResult({ status: "error", message });
      return;
    }
    if (!active.current || request !== requestGeneration.current) return;
    setResult({ status: "success", count: imported.skillIds.length });
    try {
      const refreshed = await onImported();
      if (!refreshed) {
        throw new Error(t("bilingualR13R14.starterImport.catalogReadFailed"));
      }
    } catch (error) {
      if (!active.current || request !== requestGeneration.current) return;
      const message = error instanceof ApiError
        ? error.reasonCode ?? `HTTP ${error.status}`
        : error instanceof Error ? error.message : t("bilingualR13R14.common.unknownError");
      setResult({ status: "success", count: imported.skillIds.length, refreshError: message });
    }
  };

  if (!open) {
    return (
      <div className="flex justify-end">
        <Button
          size="sm"
          variant="outline"
          onClick={() => setOpen(true)}
          data-testid="skill-starter-import"
        >
          <Download aria-hidden className="h-3.5 w-3.5" />
          {t("bilingualR13R14.starterImport.openBtn")}
        </Button>
      </div>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("bilingualR13R14.starterImport.title")}</CardTitle>
        <CardDescription>
          {t("bilingualR13R14.starterImport.desc")}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-12">
            <span>Pack ID</span>
            <Input
              value={packId}
              onChange={(event) => changeCoordinate(setPackId, event.target.value)}
              disabled={result.status === "submitting"}
              autoComplete="off"
            />
          </label>
          <label className="flex flex-col gap-1 text-12">
            <span>Pack version</span>
            <Input
              value={packVersion}
              onChange={(event) => changeCoordinate(setPackVersion, event.target.value)}
              disabled={result.status === "submitting"}
              autoComplete="off"
            />
          </label>
        </div>
        <div className="rounded-md border border-warning/30 bg-warning/5 p-3 text-12 text-muted-foreground">
          {t("bilingualR13R14.starterImport.digestNote")}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setOpen(false)}
            disabled={result.status === "submitting"}
          >
            {t("bilingualR13R14.common.cancel")}
          </Button>
          <Button variant="primary"
            size="sm"
            onClick={() => void submit()}
            disabled={!packId.trim() || !packVersion.trim() || result.status === "submitting"}
            data-testid="skill-starter-import-confirm"
          >
            {result.status === "submitting"
              ? t("bilingualR13R14.starterImport.submitting")
              : t("bilingualR13R14.starterImport.confirm")}
          </Button>
        </div>
        {result.status === "success" ? (
          <p data-testid="skill-starter-import-result" className="text-12 text-success">
            {t("bilingualR13R14.starterImport.success", { count: result.count })}
            {result.refreshError ? t("bilingualR13R14.starterImport.refreshFailed", { error: result.refreshError }) : ""}
          </p>
        ) : null}
        {result.status === "error" ? (
          <p data-testid="skill-starter-import-result" className="text-12 text-destructive">
            {t("bilingualR13R14.starterImport.failed", { message: result.message })}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
