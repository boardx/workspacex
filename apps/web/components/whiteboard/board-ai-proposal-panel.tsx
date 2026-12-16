'use client';
import type { WhiteboardAIProposal } from '@repo/contracts/whiteboard-operation';
import { useI18n } from '@/lib/i18n/provider';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

export function BoardAIProposalPanel({proposal,busy=false,onConfirm,onCancel}:{proposal:WhiteboardAIProposal;busy?:boolean;onConfirm:()=>void;onCancel:()=>void}){
  const { t } = useI18n();
  const count=proposal.action.commands.length,label=proposal.action.type==='cluster'?t("wb.aiProposal.cluster"):proposal.action.type==='arrange'?t("wb.aiProposal.arrange"):proposal.action.type==='connect'?t("wb.aiProposal.connect"):proposal.action.type==='label'?t("wb.aiProposal.label"):t("wb.aiProposal.generate");
  const panels=proposal.action.commands.flatMap(command=>command.type==='create'&&command.object.kind==='frame'?[command.object]:[]);
  const geometry=proposal.action.commands.flatMap(command=>command.type==='geometry'?[{id:command.id,...command.geometry}]:[]);
  const x=Math.min(...panels.map(panel=>panel.geometry.x),...geometry.map(item=>item.x)),y=Math.min(...panels.map(panel=>panel.geometry.y),...geometry.map(item=>item.y));
  const width=Math.max(1,...panels.map(panel=>panel.geometry.x+panel.geometry.width-x)),height=Math.max(1,...panels.map(panel=>panel.geometry.y+panel.geometry.height-y));
  return <Dialog open onOpenChange={open=>{if(!open&&!busy)onCancel();}}><DialogContent hideClose data-testid="board-ai-proposal" className="w-[calc(100vw-2rem)] max-w-lg overflow-y-auto" onEscapeKeyDown={event=>{if(busy)event.preventDefault();}} onPointerDownOutside={event=>event.preventDefault()}>
    <div><DialogTitle>{t("wb.aiProposal.title")}</DialogTitle><DialogDescription className="mt-2">{t("wb.aiProposal.desc")}</DialogDescription></div>
    <div className="grid grid-cols-2 gap-3 text-14"><section data-testid="board-ai-before" className="rounded-xl bg-muted p-3"><strong>{t("wb.aiProposal.stickyCount", { count: proposal.provenance.inputObjectIds.length })}</strong><p className="mt-1 text-12 text-muted-foreground">{t("wb.aiProposal.keepOriginal")}</p></section><section data-testid="board-ai-after" className="rounded-xl bg-primary/10 p-3"><strong>{panels.length ? t("wb.aiProposal.themeCount", { count: panels.length }) : label}</strong><p className="mt-1 text-12 text-muted-foreground">{t("wb.aiProposal.previewNotApplied")}</p></section></div>
    {panels.length?<section aria-label={t("wb.aiProposal.previewRegionAria")} className="mt-3"><svg role="img" aria-label={t("wb.aiProposal.previewSvgAria")} viewBox={`${x} ${y} ${width} ${height}`} className="h-40 w-full rounded-lg border border-border">
      {panels.map(panel=><rect key={panel.id} x={panel.geometry.x} y={panel.geometry.y} width={panel.geometry.width} height={panel.geometry.height} fill="#F4F4F5" stroke="#71717A" strokeWidth={2}/>)}
      {geometry.map(item=><rect key={item.id} x={item.x} y={item.y} width={item.width} height={item.height} fill="#F8D76E" stroke="#A16207"/>)}
    </svg><ul className="mt-2 space-y-1 text-12">{panels.map(panel=><li key={panel.id}>{panel.text} · {t("wb.aiProposal.stickyCount", { count: proposal.action.commands.filter(command=>command.type==='parent'&&command.parentId===panel.id).length })}</li>)}</ul></section>:null}
    <details className="text-12 text-muted-foreground"><summary className="min-h-11 cursor-pointer py-3">{t("wb.aiProposal.techDetails")}</summary><p>revision {proposal.baseRevision.epoch}:{proposal.baseRevision.seq} · {t("wb.aiProposal.commandsCount", { count })}</p><dl className="mt-3 grid grid-cols-[72px_1fr] gap-1 text-11 text-muted-foreground"><dt>{t("wb.aiProposal.model")}</dt><dd>{proposal.provenance.model??t("wb.aiProposal.unrecorded")}</dd><dt>Skill</dt><dd>{proposal.provenance.skill??t("wb.aiProposal.unrecorded")}</dd><dt>{t("wb.aiProposal.inputObjects")}</dt><dd>{proposal.provenance.inputObjectIds.length}</dd></dl></details>
    <div className="mt-4 flex justify-end gap-2"><Button data-testid="board-ai-cancel" variant="outline" className="min-h-11" disabled={busy} onClick={onCancel}>{t("wb.library.cancel")}</Button><Button data-testid="board-ai-confirm" variant="primary" className="min-h-11" disabled={busy} onClick={onConfirm}>{busy?t("wb.aiProposal.applying"):t("wb.aiProposal.confirm")}</Button></div>
  </DialogContent></Dialog>;
}
