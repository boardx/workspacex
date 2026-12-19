"use client";
import * as React from "react";
import { AgentWrite, SkillWrite, Write } from "@repo/contracts/ai-catalog-admin";
import type { AiCatalogKind, AiCatalogWrite } from "@/lib/ai-catalog-admin";
import { useI18n } from "@/lib/i18n/provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const FILE_BYTE_LIMIT = 4_100_000;
function fields(definition?: AiCatalogWrite) {
  return {
    name: definition?.input.name ?? "",
    description: definition?.input.description ?? "",
    body: definition?.kind === "agent" ? definition.input.instructions : definition?.input.content ?? "",
    model: definition?.kind === "agent" ? definition.input.modelId ?? "" : "",
    stable: definition?.kind === "skill" ? definition.input.stableName : "",
  };
}
type Field = keyof ReturnType<typeof fields>;

export function AiCatalogDefinitionForm({
  kind, initial, importing = false, busy, onSave, onCancel, onDirtyChange,
}: {
  kind: AiCatalogKind;
  importing?: boolean;
  initial?: AiCatalogWrite;
  busy: boolean;
  onSave: (definition: AiCatalogWrite) => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { t } = useI18n();
  const [original] = React.useState(() => fields(initial));
  const [values, setValues] = React.useState(original);
  const { name, description, body, model, stable } = values;
  const [baseline, setBaseline] = React.useState(original);
  const [replacement, setReplacement] = React.useState<{ file: string; draft: typeof original } | null>(null);
  const importInput = React.useRef<HTMLInputElement>(null);
  const restoring = React.useRef(false);
  React.useEffect(() => {
    if (replacement) restoring.current = true;
    else if (restoring.current) {
      restoring.current = false;
      importInput.current?.focus();
    }
  }, [replacement]);
  const dirty = (Object.keys(original) as Field[]).some(field => values[field] !== original[field]);
  React.useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  const [reading, setReading] = React.useState(false);
  const [fileName, setFileName] = React.useState("");
  const [importError, setImportError] = React.useState<"format" | "size" | null>(null);
  const [attempted, setAttempted] = React.useState(false);
  const [touched, setTouched] = React.useState<Partial<Record<Field, boolean>>>({});
  const prefix = React.useId();
  const agent = kind === "agent";
  const schema = agent ? AgentWrite.shape : SkillWrite.shape;
  const limits: Record<Field, number> = {
    name: schema.name.maxLength!,
    description: schema.description.maxLength!,
    model: AgentWrite.shape.modelId.unwrap().maxLength!,
    stable: SkillWrite.shape.stableName.maxLength!,
    body: agent ? AgentWrite.shape.instructions.maxLength! : SkillWrite.shape.content.maxLength!,
  };
  const disabled = busy || reading || !!replacement;
  const order: Field[] = ["name", "description", agent ? "model" : "stable", "body"];
  const problems: Partial<Record<Field, string>> = {};
  function lengthOf(field: Field) {
    return field === "name" || field === "model" || field === "stable"
      ? values[field].trim().length : values[field].length;
  }
  if (!name.trim()) problems.name = t("aiCatalog.nameRequired");
  if (!agent && !stable.trim()) problems.stable = t("aiCatalog.stableRequired");
  if (!agent && !body.trim()) problems.body = t("aiCatalog.bodyRequired");
  for (const field of order) {
    if (lengthOf(field) > limits[field]) {
      const key = field === "body" ? "aiCatalog.bodyLimit" : field === "model" ? "aiCatalog.modelLimit" : "aiCatalog.fieldLimit";
      problems[field] = t(key, { count: limits[field] });
    }
  }
  function showError(field: Field) {
    return !!problems[field] && (attempted || touched[field] || lengthOf(field) > limits[field]);
  }
  function fieldHeader(field: Field, text: string, required = false) {
    return <div className="flex flex-wrap items-baseline gap-2">
      <Label htmlFor={prefix + "-" + field}>{text}</Label>
      {required && <span aria-hidden className="text-11 text-muted-foreground">{t("aiCatalog.requiredField")}</span>}
      <span id={prefix + "-" + field + "-count"} className="ml-auto text-12 tabular-nums text-muted-foreground">{lengthOf(field)} / {limits[field]}</span>
    </div>;
  }

  function fieldProps(field: Field) {
    return {
      id: prefix + "-" + field,
      disabled,
      value: values[field],
      "aria-invalid": showError(field),
      "aria-describedby": [
        showError(field) && prefix + "-" + field + "-error",
        field === "stable" && prefix + "-stable-hint",
        prefix + "-" + field + "-count",
      ].filter(Boolean).join(" "),
      onBlur: () => setTouched(previous => previous[field] ? previous : { ...previous, [field]: true }),
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        setValues({ ...values, [field]: event.target.value });
      },
    };
  }
  function validation(field: Field) {
    return showError(field) && (
      <p role="alert" id={prefix + "-" + field + "-error"} className="text-12 text-destructive">{problems[field]}</p>
    );
  }
  function acceptFile(file: string, draft: typeof original) {
    setBaseline(draft);
    setValues(draft);
    setAttempted(false);
    setTouched({});
    setFileName(file);
    setReplacement(null);
  }
  async function readFile(file: File) {
    setImportError(null);
    if (file.size > FILE_BYTE_LIMIT) {
      setImportError("size");
      return;
    }
    setReading(true);
    try {
      const { parseCatalogFile } = await import("@/lib/catalog-file-import");
      const draft = fields(parseCatalogFile(kind, await file.text()));
      if (order.some(field => values[field] !== baseline[field])) {
        setReplacement({ file: file.name, draft });
      } else {
        acceptFile(file.name, draft);
      }
    } catch {
      setImportError("format");
    } finally {
      setReading(false);
    }
  }

  return (
    <form noValidate className="space-y-4" aria-busy={disabled}
      onKeyDown={event => {
        if (event.defaultPrevented || event.altKey || event.shiftKey || !(event.metaKey || event.ctrlKey) ||
          event.key.toLowerCase() !== "s" || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        event.preventDefault();
        if (!event.repeat && !disabled) event.currentTarget.requestSubmit();
      }}
      onSubmit={event => {
        event.preventDefault();
        if (disabled || (initial && !dirty)) return;
        setAttempted(true);
        const invalid = order.find(field => problems[field]);
        if (invalid) {
          document.getElementById(prefix + "-" + invalid)?.focus();
          return;
        }
        const parsed = Write.safeParse(agent
          ? { kind, input: { name, description, instructions: body, modelId: model.trim() || null } }
          : { kind, input: { name, description, stableName: stable, content: body } });
        if (parsed.success) onSave(parsed.data);
      }}
    >
      {!initial && importing && <div className="space-y-1">
        <Label htmlFor={prefix + "-import"}>{t(agent ? "aiCatalog.importAgent" : "aiCatalog.importSkill")}</Label>
        <Input ref={importInput} type="file" aria-describedby={prefix + "-import-hint"} id={prefix + "-import"} accept={agent ? ".json" : ".md"} disabled={disabled}
          onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void readFile(file);
          }} />
        <p id={prefix + "-import-hint"} className="text-12 text-muted-foreground">
          {t(agent ? "aiCatalog.jsonHint" : "aiCatalog.mdHint")} {t("aiCatalog.importLimit", { size: FILE_BYTE_LIMIT / 1_000_000 })}
        </p>
        {replacement && <div className="space-y-2 rounded-lg border border-border bg-panel p-3">
          <p role="alert" className="break-all text-13">{t("aiCatalog.replacePrompt", { file: replacement.file })}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" autoFocus onClick={() => setReplacement(null)}>{t("aiCatalog.keepDraft")}</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => acceptFile(replacement.file, replacement.draft)}>
              {t("aiCatalog.replaceDraft")}
            </Button>
          </div>
        </div>}
        {reading && <p role="status">{t("aiCatalog.readingFile")}</p>}
        {fileName && !reading && !replacement && <p role="status" className={importError ? "break-all text-13" : "break-all text-13 text-success"}>
          {t(importError ? "aiCatalog.importRetained" : "aiCatalog.importReady", { file: fileName })}
        </p>}
        {importError && <p role="alert" className="text-13 text-destructive">
          {importError === "size" ? t("aiCatalog.fileTooLarge", { count: FILE_BYTE_LIMIT }) : t(agent ? "aiCatalog.agentImportError" : "aiCatalog.importError")}
        </p>}
      </div>}
      <div className="space-y-1">
        {fieldHeader("name", t("aiCatalog.name"), true)}
        <Input {...fieldProps("name")} required />
        {validation("name")}
      </div>
      <div className="space-y-1">
        {fieldHeader("description", t("aiCatalog.description"))}
        <Textarea {...fieldProps("description")} />
        {validation("description")}
      </div>
      {agent ? (
        <div className="space-y-1">
          {fieldHeader("model", t("aiCatalog.model"))}
          <Input {...fieldProps("model")} />
          {validation("model")}
        </div>
      ) : (
        <div className="space-y-1">
          {fieldHeader("stable", t("aiCatalog.stableName"), true)}
          <Input {...fieldProps("stable")} required />
          <p id={prefix + "-stable-hint"} className="text-12 text-muted-foreground">{t("aiCatalog.stableHint")}</p>
          {validation("stable")}
        </div>
      )}
      <div className="space-y-1">
        {fieldHeader("body", t(agent ? "aiCatalog.instructions" : "aiCatalog.content"), !agent)}
        <Textarea {...fieldProps("body")} className="min-h-52 font-mono" required={!agent} />
        {validation("body")}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" type="submit" aria-keyshortcuts="Control+S Meta+S" disabled={disabled || (!!initial && !dirty)}>
          {t(busy ? "aiCatalog.saving" : "aiCatalog.save")}
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
          {t("aiCatalog.cancel")}
        </Button>
      </div>
    </form>
  );
}
