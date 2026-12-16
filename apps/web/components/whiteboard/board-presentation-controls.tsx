'use client';
import type { WhiteboardPresentationState } from '@repo/contracts/whiteboard-operation';
import {Play,Square,LogOut,Users} from 'lucide-react';
import { useI18n } from '@/lib/i18n/provider';
import { Button } from '@/components/ui/button';

export function BoardPresentationControls({inline=false,state,actorId,canPresent,handoffTargetActorId,onClaim,onRelease,onFollow,onLeave,onHandoff}:{inline?:boolean;state:WhiteboardPresentationState;actorId:string;canPresent:boolean;handoffTargetActorId?:string;onClaim:()=>void;onRelease:()=>void;onFollow:()=>void;onLeave:()=>void;onHandoff:(actorId:string)=>void}){
  const { t } = useI18n();
  const presenting=state.presenterId===actorId,following=state.followers.includes(actorId);
  return <div data-testid="board-presentation-controls" className={inline?"flex items-center gap-1":"absolute right-4 top-36 sm:top-20 z-30 flex items-center gap-2 rounded-container border border-border bg-card p-2 shadow-md"}>
    {presenting?<>{!inline?<span className="text-12">{t("wb.present.youArePresenting")}</span>:null}{handoffTargetActorId?<Button size="sm" variant="outline" onClick={()=>onHandoff(handoffTargetActorId)}>{t("wb.present.handoffRoom")}</Button>:null}<Button size="sm" onClick={onRelease} aria-label={t("wb.present.stop")} title={t("wb.present.stop")} className="min-h-11 min-w-11">{inline?<Square className="h-5 w-5"/>:t("wb.present.stop")}</Button></>:following?<>{!inline?<span className="text-12">{t("wb.present.followingPresenter", { id: state.presenterId ?? "" })}</span>:null}<Button size="sm" variant="outline" onClick={onLeave} aria-label={t("wb.present.freeBrowse")} title={t("wb.present.freeBrowse")} className="min-h-11 min-w-11">{inline?<LogOut className="h-5 w-5"/>:t("wb.present.freeBrowse")}</Button></>:state.presenterId?<Button size="sm" onClick={onFollow} aria-label={t("wb.present.followPresenter")} title={t("wb.present.followPresenter")} className="min-h-11 min-w-11">{inline?<Users className="h-5 w-5"/>:t("wb.present.followPresenter")}</Button>:canPresent?<Button size="sm" onClick={onClaim} aria-label={t("wb.present.start")} title={t("wb.present.start")} className="min-h-11 min-w-11">{inline?<Play className="h-5 w-5"/>:t("wb.present.start")}</Button>:inline?null:<span className="text-12 text-muted-foreground">{t("wb.present.none")}</span>}
  </div>;
}
