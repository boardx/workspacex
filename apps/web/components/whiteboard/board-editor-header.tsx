'use client';
import {useSyncExternalStore,useState,useEffect,useRef,type ReactNode,type RefObject} from 'react';
import {ChevronDown,MoreHorizontal,ArrowLeft,FileInput,X} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {QuickLanguageToggle} from '@/components/shell/language-switcher';
import {WorkspaceXWordmark} from '@/components/shell/workspacex-logo';
import {useI18n} from '@/lib/i18n/provider';
import { useBoardMenuRef } from "./use-board-menu-avoidance";
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem} from '@/components/ui/dropdown-menu';
import {BoardToolPopover} from './board-tool-popover';
import {BoardHelp} from './board-help';
import {BoardHeaderPresence,type BoardHeaderPresenceProps} from './board-header-presence';
import {BoardShareDialog} from './board-share-dialog';
import {BoardSyncIndicator,type BoardSyncVisualState,type BoardSyncPhase} from './board-sync-indicator';
function mediaStore(query: string) {
 return {
  subscribe(notify: () => void) {
   if (typeof window.matchMedia !== 'function') return () => {};
   const media = window.matchMedia(query);
   media.addEventListener('change', notify);
   return () => media.removeEventListener('change', notify);
  },
  matches: () => typeof window.matchMedia === 'function' && window.matchMedia(query).matches,
 };
}
const compactHeader = mediaStore('(max-width: 1279px)');
const narrowHeader = mediaStore('(max-width: 639px)');
const serverMatches = () => false;
export function BoardEditorHeader({boardId,canManageSharing,title,status,readOnly,syncState,syncPhase,syncDetails,onRetrySync,onBack,backLabel,onImport,onTitleChange,history,presence,following,more,userAvatar,shortcutScope}:{boardId:string;canManageSharing?:boolean;title:string;status:string;readOnly:boolean;syncState?:BoardSyncVisualState;syncPhase?:BoardSyncPhase;syncDetails?:string;onRetrySync?:()=>void;onBack?:()=>void;backLabel?:string;onImport?:()=>void;onTitleChange?:(value:string)=>void;history:ReactNode;presence?:BoardHeaderPresenceProps;following?:{name:string;stop:()=>void};presentation?:ReactNode;more:ReactNode;userAvatar?:ReactNode;shortcutScope?:RefObject<HTMLElement>}){
 const { t } = useI18n();
 const resolvedBackLabel = backLabel ?? t("wb.live.backToBoards");
 const moreButtonRef=useRef<HTMLButtonElement>(null);
 const [draftTitle,setDraftTitle]=useState(title);
 const [renaming,setRenaming]=useState(false);
 const [renameError,setRenameError]=useState(false);
 const renameLock=useRef(false),cancelRename=useRef(false);
 const commitTitle=async()=>{
  if(cancelRename.current){cancelRename.current=false;return;}
  if(renameLock.current||readOnly||!onTitleChange||!draftTitle.trim()||draftTitle.trim()===title)return;
  renameLock.current=true;setRenaming(true);setRenameError(false);
  try{await onTitleChange(draftTitle.trim());}
  catch{setRenameError(true);}
  finally{renameLock.current=false;setRenaming(false);}
 };
 useEffect(()=>setDraftTitle(title),[title]);
 const compact=useSyncExternalStore(compactHeader.subscribe,compactHeader.matches,serverMatches);
 const narrow=useSyncExternalStore(narrowHeader.subscribe,narrowHeader.matches,serverMatches);
 const titleMenuRef = useBoardMenuRef<HTMLDivElement>();
 return <header data-testid="board-editor-header" data-board-chrome="header" style={{height:64,paddingInline:narrow ? 6 : 12,gap:narrow ? 3 : 8}} className="absolute inset-x-0 top-0 z-40 flex items-center border-b border-border-subtle bg-background shadow-sm sm:gap-3 sm:px-5">
  {onBack && <Button type="button" variant="outline" aria-label={resolvedBackLabel} title={resolvedBackLabel} onClick={onBack}
   className="min-h-11 min-w-11 shrink-0 rounded-xl px-2 sm:px-3">
   <ArrowLeft aria-hidden className="size-5 shrink-0"/>
   <span className="hidden sm:inline">{resolvedBackLabel}</span>
  </Button>}
  <WorkspaceXWordmark className="hidden h-10 w-32 shrink-0 object-contain xl:block"/>
  <span className="sr-only" aria-live="polite">{following ? t("wb.header.followingLive", { name: following.name }) : ''}</span>
  {following && <Button variant="outline" data-testid="board-follow-stop" title={t("wb.header.followingStopTitle", { name: following.name })}
   aria-label={t("wb.header.followingStopAria", { name: following.name })} onClick={()=>{following.stop();moreButtonRef.current?.focus();}}
   className="min-h-11 min-w-11 shrink-0 gap-1 rounded-xl px-1.5 sm:max-w-44">
   <span className="hidden min-w-0 text-left leading-tight sm:grid"><span className="text-11 text-muted-foreground">{t("wb.header.followingBadge")}</span><span className="truncate">{following.name}</span></span><X aria-hidden className="h-3.5 w-3.5 shrink-0"/>
  </Button>}
  <span className="hidden h-6 w-px shrink-0 bg-border sm:block"/>
  <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" data-testid="board-title-menu" title={title} className="min-h-11 min-w-6 max-w-56 gap-1 px-1 sm:min-w-11 sm:gap-2 sm:px-2"><span className="truncate font-medium">{title}</span><ChevronDown className="h-4 w-4 shrink-0"/></Button></DropdownMenuTrigger><DropdownMenuContent ref={titleMenuRef} align="start">{onBack?<DropdownMenuItem onSelect={onBack}><ArrowLeft aria-hidden className="h-4 w-4"/>{resolvedBackLabel}</DropdownMenuItem>:null}{onImport?<DropdownMenuItem data-testid="board-import-open" disabled={readOnly} onSelect={onImport}><FileInput className="h-4 w-4"/>{t("wb.header.importMiroMural")}</DropdownMenuItem>:null}{<div className="p-2"><label className="block text-12">{t("wb.library.renameTitle")}<Input aria-label={t("wb.library.boardNameAria")} aria-describedby={readOnly||!onTitleChange?"board-title-guidance":undefined} value={draftTitle} disabled={readOnly||!onTitleChange||renaming} onChange={event=>{cancelRename.current=false;setDraftTitle(event.target.value);}} onBlur={()=>void commitTitle()} onKeyDown={event=>{if(event.nativeEvent.isComposing||event.keyCode===229)return;if(event.key==="Enter")event.currentTarget.blur();if(event.key==="Escape"){cancelRename.current=true;setDraftTitle(title);event.currentTarget.blur();}}}/></label>{renameError?<p role="alert" className="mt-2 text-12 text-destructive">{t("wb.live.renameFailed")}</p>:null}{readOnly||!onTitleChange?<p id="board-title-guidance" className="mt-2 max-w-56 text-12 text-muted-foreground">{readOnly?t("wb.header.readOnlyTitleHint"):t("wb.header.returnToListRenameHint")}</p>:null}</div>}</DropdownMenuContent></DropdownMenu>
  {!narrow && <div className="flex shrink-0 items-center gap-1 border-l border-border pl-2 max-sm:hidden [&_button]:min-h-10 [&_button]:min-w-10 [&_button]:rounded-xl [&_button]:px-2">{history}</div>}
  <BoardSyncIndicator status={status} readOnly={readOnly} syncState={syncState} syncPhase={syncPhase} syncDetails={syncDetails} onRetry={onRetrySync}/>
  <div className="ml-auto flex shrink-0 items-center gap-0 min-[360px]:gap-1 sm:gap-2">
   {presence && <BoardHeaderPresence compact={compact} {...presence} />}
   <BoardShareDialog boardId={boardId} canManage={canManageSharing}/>
   <BoardToolPopover label={t("wb.header.boardActions")} showChevron={false} trigger={
    <Button ref={moreButtonRef} data-board-global-actions variant="ghost" size="icon" aria-label={t("wb.header.moreBoardActions")} title={t("wb.header.moreBoardActions")} className="min-h-11 min-w-11 rounded-xl"><MoreHorizontal style={{width:20,height:20}}/></Button>
   }>
    {narrow && history && <section aria-label={t("wb.header.editHistory")} className="mb-4">
     <h3 className="mb-2 text-13 font-medium">{t("wb.header.editHistory")}</h3>
     <div className="flex gap-1">{history}</div>
    </section>}
    {more}
   </BoardToolPopover>
   <QuickLanguageToggle testId="board-language-toggle" className="min-h-9 min-w-9 rounded-xl px-2 text-11" />
   <BoardHelp shortcutScope={shortcutScope}/>
   {userAvatar && <span data-testid="board-user-avatar" className="hidden shrink-0 sm:inline-flex">{userAvatar}</span>}
  </div>
 </header>;
}
