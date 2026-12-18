'use client';
import {useEffect,useState} from 'react';
import type {Doc} from 'yjs';
import {readStoredObject} from '@repo/whiteboard-core';
import type {WhiteboardAIProposal} from '@repo/contracts/whiteboard-operation';
import {boardOrganizeActors,organizeBoard,undoAIProposal,type BoardAIUndoTarget} from '@/lib/whiteboard-operation-client';
import { Sparkles, SlidersHorizontal, BrainCircuit } from 'lucide-react';
import { useI18n } from '@/lib/i18n/provider';
import { BoardToolPopover } from './board-tool-popover';
import { Button } from '@/components/ui/button';
import { distillModuleInsightsToBrain } from '@/lib/kg-cross-module-distill';

export function BoardOrganizeControls({boardId,selectedIds,doc,readOnly,onProposal,undo,onUndone}:{boardId:string;selectedIds:string[];doc?:Doc;readOnly:boolean;onProposal:(proposal:WhiteboardAIProposal)=>void;undo:BoardAIUndoTarget|null;onUndone:()=>void}){
  const { t, locale } = useI18n();
  const isZh = locale === 'zh-CN';
  const[actors,setActors]=useState<Array<{actorId:string;model:string;skill:string}>>([]),[actor,setActor]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[detailsOpen,setDetailsOpen]=useState(false);
  const [distilling, setDistilling] = useState(false);
  const [distilledCount, setDistilledCount] = useState<number | null>(null);
  const [,setRevision]=useState(0);
  useEffect(()=>{if(!doc)return;const changed=()=>setRevision(value=>value+1);doc.on('update',changed);return()=>{doc.off('update',changed);};},[doc]);
  const validSelection = !doc || selectedIds.every(id => {
    const deleted = doc.getMap('deletedObjects');
    if (deleted.has(id)) return false;
    const object = readStoredObject(doc, id);
    if (object?.kind !== 'sticky' || object.locked) return false;
    const endpoints = [object.connector?.from, object.connector?.to];
    return endpoints.every(endpoint => !endpoint || (doc.getMap('objects').has(endpoint) && !deleted.has(endpoint)));
  });
  useEffect(()=>{let current=true;if(!readOnly)void boardOrganizeActors(boardId).then(values=>{if(current){setActors(values);setActor(values[0]?.actorId??'');}}).catch(()=>{if(current)setNotice(t("wb.organize.unavailable"));});return()=>{current=false;};},[boardId,readOnly,t]);
  const run=async()=>{if(!validSelection||busy||!actor||selectedIds.length<2||selectedIds.length>60)return;setBusy(true);setNotice(t("wb.organize.generating"));try{onProposal(await organizeBoard(boardId,actor,selectedIds));setNotice(t("wb.organize.previewReady"));}catch(error){setDetailsOpen(true);setNotice(error instanceof Error&&error.message==='BOARD_OPERATION_CONFLICT'?t("wb.organize.conflict"):t("wb.organize.failed"));}finally{setBusy(false);}};
  const undoOnce=async()=>{if(!undo)return;setBusy(true);try{await undoAIProposal(undo,undo.expectedRevision);onUndone();setNotice(t("wb.organize.undone"));}catch(error){setNotice(error instanceof Error&&error.message==='BOARD_OPERATION_CONFLICT'?t("wb.organize.undoConflict"):t("wb.organize.undoUnconfirmed"));}finally{setBusy(false);}};
  if(readOnly)return null;
  const organizeLabel = t("wb.organize.label");
  return <aside data-testid="board-organize-controls" aria-label={organizeLabel} className="flex shrink-0 items-center border-l border-border pl-1">
    <button type="button" data-testid="board-ai-organize" aria-label={t("wb.organize.buttonAria")} title={notice || (!validSelection ? t("wb.organize.hintInvalid") : !actor ? t("wb.organize.hintNoActor") : selectedIds.length < 2 || selectedIds.length > 60 ? t("wb.organize.hintCount") : t("wb.organize.hintReady"))} disabled={busy||!actor||!validSelection||selectedIds.length<2||selectedIds.length>60} onClick={()=>void run()} className="flex min-h-12 min-w-14 flex-col items-center justify-center rounded-xl px-2 text-11 transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:text-disabled-foreground"><Sparkles className="h-5 w-5"/><span className="sr-only">{busy?t("wb.organize.busy"):organizeLabel}</span></button>
    <BoardToolPopover label={organizeLabel} icon={Sparkles} open={detailsOpen} onOpenChange={setDetailsOpen} trigger={<button type="button" aria-label={t("wb.organize.optionsAria")} className="min-h-12 min-w-11 rounded-xl transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"><SlidersHorizontal className="mx-auto h-5 w-5"/></button>}><p className={notice?"text-13 text-muted-foreground":"sr-only"}>{notice||t("wb.organize.selectedCount", { count: selectedIds.length })}</p>
    {actors.length>1?<select className="min-h-11 rounded-lg border border-border bg-background px-3" aria-label={t("wb.organize.agentAria")} value={actor} onChange={event=>setActor(event.target.value)}>{actors.map((value,index)=><option key={value.actorId} value={value.actorId}>{t("wb.organize.assistantName", { index: index+1 })}</option>)}</select>:null}
    {!actors.length?<p>{t("wb.organize.noAssistant")}</p>:null}
    {undo?<Button data-testid="board-ai-undo" className="min-h-11" disabled={busy} onClick={()=>void undoOnce()}>{t("wb.organize.undoBtn")}</Button>:null}
    {doc ? (
      <Button
        type="button"
        variant="outline"
        data-testid="board-distill-to-brain"
        className="mt-2 min-h-10 w-full gap-1.5 text-12"
        disabled={distilling || busy}
        onClick={() => {
          const deleted = doc.getMap('deletedObjects');
          const objects = doc.getMap('objects');
          const lines: string[] = [];
          objects.forEach((_val, id) => {
            if (deleted.has(id)) return;
            const stored = readStoredObject(doc, id);
            if (stored && 'text' in stored && typeof stored.text === 'string' && stored.text.trim().length > 0) {
              lines.push(stored.text.trim());
            }
          });
          if (lines.length === 0) {
            setNotice(isZh ? '当前画布暂无可沉淀的文字便签。' : 'No text stickies on this board to save.');
            return;
          }
          setDistilling(true);
          void distillModuleInsightsToBrain({
            sourceKind: 'whiteboard',
            sourceRef: boardId,
            sourceTitle: `Whiteboard ${boardId}`,
            text: lines.join('\n'),
          })
            .then((res) => {
              if (res.ok) {
                setDistilledCount(res.claimsWritten);
                setNotice(isZh ? `已沉淀 ${res.claimsWritten} 条白板结论至知识大脑` : `Saved ${res.claimsWritten} board claims to Brain`);
              }
            })
            .finally(() => setDistilling(false));
        }}
      >
        <BrainCircuit aria-hidden className="h-3.5 w-3.5" />
        {distilling
          ? (isZh ? '沉淀中…' : 'Saving…')
          : distilledCount !== null
            ? (isZh ? `已入脑 (${distilledCount})` : `Saved (${distilledCount})`)
            : (isZh ? '沉淀白板便签至知识大脑' : 'Save Stickies to Brain')}
      </Button>
    ) : null}
    </BoardToolPopover><p role="status" className="sr-only">{notice}</p>
  </aside>;
}
