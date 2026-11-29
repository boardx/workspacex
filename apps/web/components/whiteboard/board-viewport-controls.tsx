'use client';
import {useLayoutEffect,useState,type CSSProperties} from 'react';
import type {ReactNode} from 'react';
import {BoardSubmenuChevron,type BoardSubmenuDirection} from './board-submenu-chevron';
import {Map,Maximize2,Minus,Plus,Scan} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {useI18n} from '@/lib/i18n/provider';
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuItem} from '@/components/ui/dropdown-menu';
export function BoardViewportControls({zoom,onZoom,onFitBoard,onFitSelection,hasSelection,editing=false,minimap}:{zoom:number;onZoom:(zoom:number)=>void;onFitBoard:()=>void;onFitSelection:()=>void;hasSelection:boolean;editing?:boolean;minimap?:ReactNode}){
 const {t}=useI18n();
 const fitBoardLabel=t("englishCleanup.boardMenuFitBoard");
 const [mapOpen,setMapOpen]=useState(false),[zoomOpen,setZoomOpen]=useState(false);
 const [zoomContent,setZoomContent]=useState<HTMLDivElement|null>(null);
 const [zoomDirection,setZoomDirection]=useState<BoardSubmenuDirection>('above');
 useLayoutEffect(()=>{
  if(!zoomContent)return;
  // Radix owns collision placement. Observe the actual portalled content,
  // including flips after resize; retaining the last side keeps the closed cue stable.
  const update=()=>{const side=zoomContent.getAttribute('data-side');
   if(side==='top')setZoomDirection('above');else if(side==='bottom')setZoomDirection('below');
   else if(side==='left'||side==='right')setZoomDirection(side);
  };
  update();const observer=new MutationObserver(update);
  observer.observe(zoomContent,{attributes:true,attributeFilter:['data-side']});
  return()=>observer.disconnect();
 },[zoomContent]);
 // Keep the 4px spacing rhythm stable when text alone grows to 400%.
 return <div style={{"--board-navigation-space":"4px"} as CSSProperties} className={`absolute bottom-[96px] right-[16px] z-30 flex max-w-[calc(100%_-_32px)] items-end gap-[calc(var(--board-navigation-space)*3)] max-sm:bottom-auto max-sm:top-[80px] xl:bottom-[20px] ${editing ? "max-sm:hidden" : ""}`}>
 {mapOpen&&minimap&&<div data-board-chrome="minimap" className="absolute bottom-full right-0 mb-3 max-w-full rounded-xl bg-card shadow-lg max-sm:bottom-auto max-sm:top-full max-sm:mb-0 max-sm:mt-3">{minimap}</div>}
 <div data-board-chrome="zoom" data-testid="board-navigation-controls" role="toolbar" aria-label="画布视图" className="grid min-w-0 max-w-full grid-cols-[44px_minmax(0,1fr)_auto] items-center rounded-xl border border-border-subtle bg-card p-[var(--board-navigation-space)] shadow-sm">
 <Button data-testid="board-overview-fit" variant="ghost" size="icon" className="h-[44px] min-h-[44px] w-[44px] min-w-[44px]" title="画布概览" aria-label="切换白板缩略图" aria-expanded={mapOpen} onClick={()=>setMapOpen(value=>!value)}><Map className="h-[16px] w-[16px] shrink-0"/></Button>
 <DropdownMenu open={zoomOpen} onOpenChange={setZoomOpen}><DropdownMenuTrigger asChild><Button data-testid="board-zoom-menu" variant="ghost" className="h-auto min-h-[44px] min-w-0 gap-[calc(var(--board-navigation-space)*2)] whitespace-normal px-[calc(var(--board-navigation-space)*2)]" aria-label="缩放菜单"><span data-testid="board-zoom-value" className="min-w-0 whitespace-normal break-all">{Math.round(zoom*100)}%</span><BoardSubmenuChevron open={zoomOpen} direction={zoomDirection} testId="board-zoom-submenu-chevron"/></Button></DropdownMenuTrigger><DropdownMenuContent ref={setZoomContent} data-testid="board-zoom-content" align="end" side="top"><DropdownMenuItem data-testid="board-zoom-in" onSelect={()=>onZoom(zoom+.1)}><Plus className="h-[16px] w-[16px] shrink-0"/>放大</DropdownMenuItem><DropdownMenuItem data-testid="board-zoom-out" onSelect={()=>onZoom(zoom-.1)}><Minus className="h-[16px] w-[16px] shrink-0"/>缩小</DropdownMenuItem><DropdownMenuItem onSelect={()=>onZoom(1)}>实际大小 100%</DropdownMenuItem><DropdownMenuItem data-testid="board-zoom-fit-selection" disabled={!hasSelection} onSelect={onFitSelection}><Scan className="h-[16px] w-[16px] shrink-0"/>适应选择</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
 <Button variant="ghost" title={`${fitBoardLabel} (1)`} aria-label={fitBoardLabel} data-testid="board-zoom-fit-board" className="h-11 min-h-11 min-w-11 gap-1.5 px-0 xl:px-2.5" onClick={onFitBoard}><Maximize2 className="h-4 w-4 shrink-0"/><span className="hidden text-12 xl:inline">{fitBoardLabel}</span></Button></div></div>;
}
