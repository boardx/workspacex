"use client";

import * as React from "react";
import { personalRealtimeTranscription as C } from "@repo/contracts";
import { WorkflowActionBar, WorkflowActionButton } from "@/components/research-studio/research-workflow-actions";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/provider";
import type { PersonalTermCorrection } from "@/lib/realtime-asr.types";

type Props = {
  draft?: string;
  onApply: (rule: PersonalTermCorrection, replacement?: string, resume?: boolean) => void;
};

export function TermCorrectionDialog(props: Props) {
  const { t } = useI18n();
  return (
    <Dialog>
      <DialogTrigger asChild>
        <WorkflowActionButton>{t("rec.term.title")}</WorkflowActionButton>
      </DialogTrigger>
      <DialogContent className="overflow-y-auto">
        <DialogTitle>{t("rec.term.title")}</DialogTitle>
        <TermFields {...props} />
      </DialogContent>
    </Dialog>
  );
}

function TermFields({ draft, onApply }: Props) {
  const { t } = useI18n();
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [resume, setResume] = React.useState(false);
  const editing = draft !== undefined;
  const { rule, preview } = React.useMemo(() => {
    const rule = C.PersonalTermCorrection.safeParse({ from, to });
    const preview = rule.success && draft !== undefined ? C.applyPersonalTermCorrection(draft, rule.data) : undefined;
    return { rule, preview };
  }, [draft, from, to]);
  const count = preview?.count ?? 0;
  const hintId = React.useId();
  const same = !!from.trim() && from.trim() === to.trim();
  const invalidField = (key: "from" | "to", value: string) => !!value && !rule.success &&
    rule.error.issues.some(issue => issue.path[0] === key);
  const invalidFrom = invalidField("from", from);
  const invalidTo = same || invalidField("to", to);
  const invalid = invalidFrom || invalidTo;
  return (
    <>
      <DialogDescription>{t(editing ? "rec.term.edit" : "rec.term.capture")} {t("rec.term.scope")}</DialogDescription>
      <label className="space-y-1 text-13">{t("rec.term.from")}
        <Input aria-describedby={hintId} aria-invalid={invalidFrom || undefined} autoComplete="off" spellCheck={false} value={from} onChange={event => setFrom(event.target.value)} />
      </label>
      <label className="space-y-1 text-13">{t("rec.term.to")}
        <Input aria-describedby={hintId} aria-invalid={invalidTo || undefined} autoComplete="off" spellCheck={false} value={to} onChange={event => setTo(event.target.value)} />
      </label>
      <p id={hintId} className={invalid ? "text-12 text-destructive" : "text-12 text-muted-foreground"} role={invalid ? "alert" : undefined}>
        {t(same ? "rec.term.same" : "rec.term.format")}
      </p>
      {rule.success && <div className="space-y-1 rounded-md bg-muted/50 px-3 py-2 text-13">
        {(!editing || count > 0) && <p className="break-words font-medium">{rule.data.from} → {rule.data.to}</p>}
        {editing && <p role="status">{t("rec.term.matches", { count })}</p>}
        {editing && !count && <p className="text-12 text-muted-foreground">{t("rec.term.noHit")}</p>}
      </div>}
      {editing && <>
        <Checkbox label={t("rec.term.resume")} checked={resume} onChange={event => setResume(event.target.checked)} />
      </>}
      <WorkflowActionBar placement="footer">
        <DialogClose asChild><WorkflowActionButton>{t("common.cancel")}</WorkflowActionButton></DialogClose>
        <DialogClose asChild>
          <WorkflowActionButton variant="primary" disabled={!rule.success || (editing && !count)}
            onClick={() => { if (rule.success) onApply(rule.data, preview?.text, resume); }}>
            {t(editing ? "rec.term.replace" : "rec.term.enable")}
          </WorkflowActionButton>
        </DialogClose>
      </WorkflowActionBar>
    </>
  );
}
