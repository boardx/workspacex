'use client';
import {useSyncExternalStore,useState,useEffect,useRef,type ReactNode} from 'react';
import {ChevronDown,MoreHorizontal,ArrowLeft,FileInput,CircleHelp,X} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {WorkspaceXWordmark} from '@/components/shell/workspacex-logo';
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem} from '@/components/ui/dropdown-menu';
import {BoardToolPopover} from './board-tool-popover';
import {BOARD_TOOL_SHORTCUTS} from './board-shortcuts';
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
const toolNames: Record<(typeof BOARD_TOOL_SHORTCUTS)[keyof typeof BOARD_TOOL_SHORTCUTS], string> = {
 select: '选择', hand: '移动画布', sticky: '便利贴', text: '文字', shape: '形状', pen: '画笔', connector: '连接线', eraser: '橡皮擦',
};

function BoardHelp() {
 return <BoardToolPopover label="白板帮助" trigger={
  <Button data-testid="board-help-open" variant="ghost" size="icon" aria-label="白板帮助" title="白板帮助" className="min-h-11 min-w-11 rounded-full"><CircleHelp className="h-5 w-5"/></Button>
 }>
  <h3 className="mb-2 text-13 font-medium">工具快捷键</h3>
  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-13">
   {Object.entries(BOARD_TOOL_SHORTCUTS).map(([key, tool]) =>
    <div key={key} className="flex items-center justify-between gap-2"><dt>{toolNames[tool]}</dt><dd><kbd className="rounded border px-1.5">{key.toUpperCase()}</kbd></dd></div>
   )}
  </dl>
  <p className="mt-4 text-13 text-muted-foreground">按住空格拖动画布，按 1 适应内容。Shift + N 批量创建便利贴，Tab 创建相邻便利贴。在便利贴旁双击可沿用样式并对齐。编辑文字时工具快捷键不会触发。</p>
 </BoardToolPopover>;
}
export function BoardEditorHeader({boardId,canManageSharing,title,status,readOnly,syncState,syncPhase,syncDetails,onRetrySync,onBack,onImport,onTitleChange,history,peers,following,more,userAvatar}:{boardId:string;canManageSharing?:boolean;title:string;status:string;readOnly:boolean;syncState?:BoardSyncVisualState;syncPhase?:BoardSyncPhase;syncDetails?:string;onRetrySync?:()=>void;onBack?:()=>void;onImport?:()=>void;onTitleChange?:(value:string)=>void;history:ReactNode;peers:ReactNode;following?:{name:string;stop:()=>void};presentation?:ReactNode;more:ReactNode;userAvatar?:ReactNode}){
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
 return <header data-testid="board-editor-header" data-board-chrome="header" style={{height:64,paddingInline:narrow ? 8 : 12,gap:narrow ? 4 : 8}} className="absolute inset-x-0 top-0 z-40 flex items-center border-b border-border-subtle bg-background shadow-sm sm:gap-3 sm:px-5">
  {(!narrow || !following) && <Button variant="ghost" aria-label="返回白板" title="返回白板" disabled={!onBack} onClick={onBack} style={{minHeight:44,minWidth:44,paddingInline:4}} className="shrink-0 rounded-xl"><WorkspaceXWordmark className="hidden h-10 w-32 object-contain xl:block"/><span className="xl:hidden" style={{width:20,height:20}}><ArrowLeft style={{width:20,height:20}}/></span></Button>}
  <span className="sr-only" aria-live="polite">{following ? `正在跟随 ${following.name}` : ''}</span>
  {following && <Button variant="outline" data-testid="board-follow-stop" title={`正在跟随 ${following.name}，点击退出`}
   aria-label={`退出跟随 ${following.name}`} onClick={()=>{following.stop();moreButtonRef.current?.focus();}}
   className="min-h-11 w-[72px] shrink-0 gap-1 rounded-xl px-1.5 sm:w-auto sm:max-w-44">
   <span className="grid min-w-0 text-left leading-tight"><span className="text-11 text-muted-foreground">跟随中</span><span className="truncate">{following.name}</span></span><X aria-hidden className="h-3.5 w-3.5 shrink-0"/>
  </Button>}
  <span className="hidden h-6 w-px shrink-0 bg-border sm:block"/>
  <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" data-testid="board-title-menu" title={title} className="min-h-11 min-w-11 max-w-56 gap-2 px-2"><span className="truncate font-medium">{title}</span><ChevronDown className="h-4 w-4 shrink-0"/></Button></DropdownMenuTrigger><DropdownMenuContent align="start">{onBack?<DropdownMenuItem onSelect={onBack}><ArrowLeft className="h-4 w-4"/>返回白板浏览</DropdownMenuItem>:null}{onImport?<DropdownMenuItem data-testid="board-import-open" disabled={readOnly} onSelect={onImport}><FileInput className="h-4 w-4"/>导入 Miro / Mural</DropdownMenuItem>:null}{<div className="p-2"><label className="block text-12">重命名白板<Input aria-label="白板名称" aria-describedby={readOnly||!onTitleChange?"board-title-guidance":undefined} value={draftTitle} disabled={readOnly||!onTitleChange||renaming} onChange={event=>{cancelRename.current=false;setDraftTitle(event.target.value);}} onBlur={()=>void commitTitle()} onKeyDown={event=>{if(event.nativeEvent.isComposing||event.keyCode===229)return;if(event.key==="Enter")event.currentTarget.blur();if(event.key==="Escape"){cancelRename.current=true;setDraftTitle(title);event.currentTarget.blur();}}}/></label>{renameError?<p role="alert" className="mt-2 text-12 text-destructive">白板重命名失败，请重试。</p>:null}{readOnly||!onTitleChange?<p id="board-title-guidance" className="mt-2 max-w-56 text-12 text-muted-foreground">{readOnly?"当前白板为只读，无法修改名称。":"请返回白板列表，通过更多操作重命名。"}</p>:null}</div>}</DropdownMenuContent></DropdownMenu>
  {!narrow && <div className="flex shrink-0 items-center gap-1 border-l border-border pl-2 max-sm:hidden [&_button]:min-h-10 [&_button]:min-w-10 [&_button]:rounded-xl [&_button]:px-2">{history}</div>}
  <BoardSyncIndicator status={status} readOnly={readOnly} syncState={syncState} syncPhase={syncPhase} syncDetails={syncDetails} onRetry={onRetrySync}/>
  <div className="ml-auto flex shrink-0 items-center gap-0 min-[360px]:gap-1 sm:gap-2">
   {!compact && peers}
   <BoardShareDialog boardId={boardId} canManage={canManageSharing}/>
   <BoardToolPopover label="白板操作" trigger={
    <Button ref={moreButtonRef} data-board-global-actions variant="ghost" size="icon" aria-label="更多白板操作" title="更多白板操作" className="min-h-11 min-w-11 rounded-xl"><MoreHorizontal style={{width:20,height:20}}/></Button>
   }>
    {narrow && history && <section aria-label="编辑历史" className="mb-4">
     <h3 className="mb-2 text-13 font-medium">编辑历史</h3>
     <div className="flex gap-1">{history}</div>
    </section>}
    {compact && <section aria-label="在线成员" className="mb-4 space-y-2"><h3 className="text-13 font-medium">在线成员</h3>{peers}</section>}
    {more}
   </BoardToolPopover>
   <BoardHelp/>
   {userAvatar && <span data-testid="board-user-avatar" className="hidden shrink-0 sm:inline-flex">{userAvatar}</span>}
  </div>
 </header>;
}
