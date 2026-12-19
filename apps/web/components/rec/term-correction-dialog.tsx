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
  const invalid = Boolean(from.trim() && to.trim() && !rule.success);
  return (
    <>
      <DialogDescription>{t(editing ? "rec.term.edit" : "rec.term.capture")} {t("rec.term.scope")}</DialogDescription>
      <label className="space-y-1 text-13">{t("rec.term.from")}
        <Input autoComplete="off" spellCheck={false} value={from} onChange={event => setFrom(event.target.value)} />
      </label>
      <label className="space-y-1 text-13">{t("rec.term.to")}
        <Input autoComplete="off" spellCheck={false} value={to} onChange={event => setTo(event.target.value)} />
      </label>
      <p className={invalid ? "text-12 text-destructive" : "text-12 text-muted-foreground"} role={invalid ? "alert" : undefined}>
        {t("rec.term.format")}
      </p>
      {editing && <>
        <p role="status" className="text-13">{t("rec.term.matches", { count })}</p>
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
