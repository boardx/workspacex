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
  const dirty = (Object.keys(original) as Field[]).some(field => values[field] !== original[field]);
  React.useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  const [reading, setReading] = React.useState(false);
  const [fileName, setFileName] = React.useState("");
  const [importError, setImportError] = React.useState<"format" | "size" | null>(null);
  const [attempted, setAttempted] = React.useState(false);
  const prefix = React.useId();
  const agent = kind === "agent";
  const limit = agent ? AgentWrite.shape.instructions.maxLength! : SkillWrite.shape.content.maxLength!;
  const modelLimit = AgentWrite.shape.modelId.unwrap().maxLength!;
  const disabled = busy || reading;
  const problems: Partial<Record<Field, string>> = {};
  if (!name.trim()) problems.name = t("aiCatalog.nameRequired");
  if (!agent && !stable.trim()) problems.stable = t("aiCatalog.stableRequired");
  if (!agent && !body.trim()) problems.body = t("aiCatalog.bodyRequired");
  if (body.length > limit) problems.body = t("aiCatalog.bodyLimit", { count: limit });
  if (model.trim().length > modelLimit) problems.model = t("aiCatalog.modelLimit", { count: modelLimit });

  function fieldProps(field: Field) {
    return {
      id: prefix + "-" + field,
      disabled,
      value: values[field],
      "aria-invalid": attempted && !!problems[field],
      "aria-describedby": attempted && problems[field] ? prefix + "-" + field + "-error" : undefined,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        setValues({ ...values, [field]: event.target.value });
      },
    };
  }
  function validation(field: Field) {
    return attempted && problems[field] && (
      <p role="alert" id={prefix + "-" + field + "-error"} className="text-12 text-destructive">{problems[field]}</p>
    );
  }
  async function readFile(file: File) {
    setImportError(null);
    setFileName("");
    if (file.size > FILE_BYTE_LIMIT) {
      setImportError("size");
      return;
    }
    setReading(true);
    try {
      const { parseCatalogFile } = await import("@/lib/catalog-file-import");
      const draft = parseCatalogFile(kind, await file.text());
      setValues(fields(draft));
      setAttempted(false);
      setFileName(file.name);
    } catch {
      setImportError("format");
    } finally {
      setReading(false);
    }
  }

  return (
    <form noValidate className="space-y-4" aria-busy={disabled}
      onSubmit={event => {
        event.preventDefault();
        if (disabled || (initial && !dirty)) return;
        setAttempted(true);
        const invalid = Object.keys(problems)[0];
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
        <Input type="file" id={prefix + "-import"} accept={agent ? ".json" : ".md"} disabled={disabled}
          onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void readFile(file);
          }} />
        <p className="text-12 text-muted-foreground">{t(agent ? "aiCatalog.jsonHint" : "aiCatalog.mdHint")}</p>
        {reading && <p role="status">{t("aiCatalog.readingFile")}</p>}
        {fileName && <p role="status" className="break-all text-13 text-success">{t("aiCatalog.importReady", { file: fileName })}</p>}
        {importError && <p role="alert" className="text-13 text-destructive">
          {importError === "size" ? t("aiCatalog.fileTooLarge", { count: FILE_BYTE_LIMIT }) : t(agent ? "aiCatalog.agentImportError" : "aiCatalog.importError")}
        </p>}
      </div>}
      <div className="space-y-1">
        <Label htmlFor={prefix + "-name"}>{t("aiCatalog.name")}</Label>
        <Input {...fieldProps("name")} maxLength={AgentWrite.shape.name.maxLength!} required />
        {validation("name")}
      </div>
      <div className="space-y-1">
        <Label htmlFor={prefix + "-description"}>{t("aiCatalog.description")}</Label>
        <Textarea {...fieldProps("description")} maxLength={AgentWrite.shape.description.maxLength!} />
      </div>
      {agent ? (
        <div className="space-y-1">
          <Label htmlFor={prefix + "-model"}>{t("aiCatalog.model")}</Label>
          <Input {...fieldProps("model")} />
          {validation("model")}
        </div>
      ) : (
        <div className="space-y-1">
          <Label htmlFor={prefix + "-stable"}>{t("aiCatalog.stableName")}</Label>
          <Input {...fieldProps("stable")} required maxLength={SkillWrite.shape.stableName.maxLength!} />
          {validation("stable")}
        </div>
      )}
      <div className="space-y-1">
        <div className="flex flex-wrap justify-between gap-2">
          <Label htmlFor={prefix + "-body"}>{t(agent ? "aiCatalog.instructions" : "aiCatalog.content")}</Label>
          <span className={body.length > limit ? "text-12 text-destructive" : "text-12 tabular-nums text-muted-foreground"}>{body.length} / {limit}</span>
        </div>
        <Textarea {...fieldProps("body")} className="min-h-52 font-mono" required={!agent} />
        {validation("body")}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" type="submit" disabled={disabled || (!!initial && !dirty)}>
          {t(busy ? "aiCatalog.saving" : "aiCatalog.save")}
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
          {t("aiCatalog.cancel")}
        </Button>
      </div>
    </form>
  );
}
