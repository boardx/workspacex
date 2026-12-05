'use client';
import { useI18n } from "@/lib/i18n/provider";
import {useEffect,useRef,useState} from 'react';
import {Check,Type,RotateCcw,AlignCenter,Minus,ArrowLeftRight} from 'lucide-react';
import {WHITEBOARD_CONNECTOR_LIMITS,WhiteboardConnector} from '@repo/contracts/whiteboard-document';
import type {ConnectorLineStyle,ConnectorRelationship,ConnectorTip} from '@repo/whiteboard-core';
import {Button} from '@/components/ui/button';
import {BoardToolPopover} from './board-tool-popover';
import {BoardColorSwatches} from './board-appearance-controls';
import {BoardConnectorPicker} from './board-connector-picker';
import {ConnectorToolPreview} from './board-connector-preview';

export interface BoardConnectorToolbarProps{
 relationship:ConnectorRelationship;
 color:string;
 disabled:boolean;
 onRelationshipChange:(patch:Partial<ConnectorRelationship>)=>boolean|void;
 onColorChange:(color:string)=>void;
}
const tips:readonly ConnectorTip[]=['none','arrow','circle','diamond'];
const tipLabels:Record<ConnectorTip,string>={none:'无',arrow:'箭头',circle:'圆点',diamond:'菱形'};
const linePreview=(lineStyle:ConnectorLineStyle,color:string)=><span aria-hidden="true" data-connector-line-preview={lineStyle} className="block w-7 shrink-0" style={{borderTopWidth:2,borderTopStyle:lineStyle==='solid'?'solid':lineStyle==='dashed'?'dashed':'dotted',borderTopColor:color}}/>;

export function BoardConnectorToolbar({relationship,color,disabled,onRelationshipChange,onColorChange}:BoardConnectorToolbarProps){
  const { t } = useI18n();
 const [label,setLabel]=useState(relationship.label);
 const [labelBase,setLabelBase]=useState(relationship.label);
 const [labelError,setLabelError]=useState<string|null>(null);
 const composing=useRef(false);
 const labelTrigger = useRef<HTMLButtonElement>(null);
 const labelConflict=labelBase!==relationship.label&&label!==relationship.label;

 useEffect(()=>{if(label===labelBase){setLabel(relationship.label);setLabelBase(relationship.label);}else if(label===relationship.label)setLabelBase(relationship.label);},[label,labelBase,relationship.label]);
 const strokeWidth=relationship.strokeWidth??WHITEBOARD_CONNECTOR_LIMITS.defaultStrokeWidth;
 const quickRouteType = relationship.type === 'straight' ? 'elbow' : 'straight';
 const quickRouteLabel = quickRouteType === 'elbow'
  ? t('englishCleanup.boardMenuUseElbow')
  : t('englishCleanup.boardMenuUseStraight');
 const canSwitchQuickRoute = !relationship.route && (relationship.type === 'elbow' || relationship.type === 'straight');
 const changeRouteType = (type: ConnectorRelationship['type']) => {
  if (type !== relationship.type) onRelationshipChange({ type, route: undefined });
 };
 const labelPosition = relationship.labelPosition;
 const showQuickCenter = relationship.label.trim() && labelPosition && (labelPosition.t !== .5 || labelPosition.normalOffset !== 0);
 const centerLabel = () => onRelationshipChange({ labelPosition: { t: .5, normalOffset: 0 } });
 const commitLabel=()=>{
  if(disabled||composing.current)return;
  if(labelConflict){setLabelError('标签已被其他用户修改，您的草稿已保留。');return;}
  if(!WhiteboardConnector.safeParse({...relationship,label}).success){setLabelError('标签内容超出允许长度，草稿已保留。');return;}
  if(label!==relationship.label&&onRelationshipChange({label})===false){setLabelError('标签保存未被接受，草稿已保留。');return;}
  setLabelError(null);
 };
 return <div data-testid="board-connector-toolbar" role="toolbar" aria-label="连接线样式" className="flex w-max min-w-0 flex-nowrap items-center gap-0.5 [&>button]:relative [&>button]:shrink-0">
  <BoardToolPopover compact placement="above" hideTitle label="连接线路径" trigger={<Button data-testid="board-connector-path-open" aria-label="连接线路径" title="连接线路径" size="icon" variant="ghost" className="h-11 w-11" disabled={disabled}><ConnectorToolPreview type={relationship.type} color={color}/></Button>}>
   <BoardConnectorPicker value={relationship.type} disabled={disabled} onChange={changeRouteType}/>
   <Button data-testid="board-connector-route-reset" aria-label="重置连接线路径" title="重置连接线路径" size="icon" variant="ghost" disabled={disabled||!relationship.route} onClick={()=>onRelationshipChange({route:undefined})}><RotateCcw className="h-4 w-4"/></Button>
  </BoardToolPopover>
  {canSwitchQuickRoute && <Button type="button" size="icon" variant="ghost"
   className="hidden h-11 w-11 lg:inline-flex" data-testid={`board-connector-quick-${quickRouteType}`}
   aria-label={quickRouteLabel} title={quickRouteLabel} disabled={disabled}
   onClick={() => changeRouteType(quickRouteType)}>
   <ConnectorToolPreview type={quickRouteType} color={color}/>
  </Button>}
  <BoardToolPopover placement="above" hideTitle label="连接线颜色" trigger={<Button data-testid="board-connector-color-open" aria-label="连接线颜色" title="连接线颜色" size="icon" variant="ghost" className="h-11 w-11" disabled={disabled}><span aria-hidden="true" className="h-5 w-5 rounded-full border border-border" style={{backgroundColor:color}}/></Button>}>
   <BoardColorSwatches label="连接线颜色" value={color} disabled={disabled} onChange={onColorChange}/>
  </BoardToolPopover>
  <BoardToolPopover hideTitle placement="above" label="连接线粗细" trigger={<Button data-testid="board-connector-width-open" aria-label="连接线粗细" title="连接线粗细" size="icon" variant="ghost" className="h-11 w-11" disabled={disabled}><Minus aria-hidden="true" className="h-5 w-5" strokeWidth={Math.min(6,strokeWidth)}/></Button>}>
   <div role="group" aria-label="连接线粗细预设" className="flex flex-nowrap gap-1">{[WHITEBOARD_CONNECTOR_LIMITS.strokeWidthMin,2,4,8,12,WHITEBOARD_CONNECTOR_LIMITS.strokeWidthMax].map(value=><Button key={value} data-testid={`board-connector-width-${value}`} aria-label={`${value} px`} title={`${value} px`} aria-pressed={strokeWidth===value} variant={strokeWidth===value?'secondary':'ghost'} disabled={disabled} className="h-11 min-w-0 flex-1 px-1" onClick={()=>{if(value!==strokeWidth)onRelationshipChange({strokeWidth:value});}}><span aria-hidden="true" className="w-7 rounded-full" style={{height:value,backgroundColor:color}}/></Button>)}</div>
  </BoardToolPopover>
  <span aria-hidden="true" className="mx-1 h-5 shrink-0 border-l border-border"/>
  <BoardToolPopover compact placement="above" hideTitle label="连接线型" trigger={<Button data-testid="board-connector-pattern-open" aria-label="连接线型" title="连接线型" size="icon" variant="ghost" className="h-11 w-11" disabled={disabled}>{linePreview(relationship.lineStyle,color)}</Button>}>
   <div role="group" aria-label="连接线型预设" className="grid grid-cols-3 gap-1">{(['solid','dashed','dotted'] as const).map((lineStyle:ConnectorLineStyle)=><Button key={lineStyle} data-testid={`board-connector-pattern-${lineStyle}`} aria-label={({solid:'实线',dashed:'虚线',dotted:'点线'})[lineStyle]} title={({solid:'实线',dashed:'虚线',dotted:'点线'})[lineStyle]} aria-pressed={relationship.lineStyle===lineStyle} variant={relationship.lineStyle===lineStyle?'secondary':'ghost'} disabled={disabled} onClick={()=>onRelationshipChange({lineStyle})}>{linePreview(lineStyle,color)}</Button>)}</div>
  </BoardToolPopover>
  <BoardToolPopover placement="above" icon={ArrowLeftRight} label="端点样式" trigger={<Button data-testid="board-connector-endpoints-open" aria-label="端点样式" title="端点样式" size="icon" variant="ghost" className="h-11 w-11" disabled={disabled}><ArrowLeftRight className="h-5 w-5"/></Button>}>
   <div className="space-y-3">{(['start','end'] as const).map(end=><section key={end} role="group" aria-label={end==='start'?'连接起点':'连接终点'}><h3 className="sr-only">{end==='start'?'起点':'终点'}</h3><div className="grid grid-cols-4 gap-1">{tips.map(tip=><Button key={tip} data-testid={`board-connector-${end}-${tip}`} aria-label={tipLabels[tip]} title={tipLabels[tip]} aria-pressed={(end==='start'?relationship.startStyle:relationship.endStyle)===tip} variant={(end==='start'?relationship.startStyle:relationship.endStyle)===tip?'secondary':'ghost'} disabled={disabled} onClick={()=>onRelationshipChange(end==='start'?{startStyle:tip}:{endStyle:tip})}><ConnectorToolPreview type="straight" color={color} startStyle={end==='start'?tip:'none'} endStyle={end==='end'?tip:'none'}/></Button>)}</div></section>)}</div>
   <Button type="button" variant="ghost" data-testid="board-connector-swap-tips" size="icon" aria-label={t("englishCleanup.boardMenuSwapTips")} title={t("englishCleanup.boardMenuSwapTips")}
    disabled={disabled || relationship.startStyle === relationship.endStyle}
    onClick={() => onRelationshipChange({startStyle: relationship.endStyle, endStyle: relationship.startStyle})}>
    <ArrowLeftRight className="size-5" aria-hidden/>
   </Button>
  </BoardToolPopover>
  <span aria-hidden="true" className="mx-1 h-5 shrink-0 border-l border-border"/>
  {showQuickCenter && <Button type="button" size="icon" variant="ghost"
    data-testid="board-connector-label-quick-center" className="hidden h-11 w-11 lg:inline-flex"
    aria-label={t("englishCleanup.boardMenuCenterConnectorLabel")} title={t("englishCleanup.boardMenuCenterConnectorLabel")}
    disabled={disabled} onClick={() => {
      if (centerLabel() !== false) labelTrigger.current?.focus({ preventScroll: true });
    }}>
    <AlignCenter aria-hidden className="h-4 w-4"/>
  </Button>}
  <BoardToolPopover placement="above" icon={Type} label="连接标签" onEscapeKeyDown={event=>{if(event.isComposing||composing.current)event.preventDefault();}} trigger={<Button ref={labelTrigger} data-testid="board-connector-label-open" aria-label="连接标签" title="连接标签" size="icon" variant="ghost" className="h-11 w-11" disabled={disabled}><Type className="h-4 w-4"/></Button>}>
   <form onSubmit={event=>{event.preventDefault();commitLabel();}} className="space-y-2"><textarea data-testid="board-connector-label" aria-label="连接标签" value={label} disabled={disabled} onChange={event=>{setLabel(event.target.value);setLabelError(null);}} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}} onKeyDown={event=>{if(event.nativeEvent.isComposing||composing.current){if(event.key==='Escape')event.stopPropagation();return;}
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey) {
      event.preventDefault();
      if (!event.repeat && !disabled) event.currentTarget.form?.requestSubmit();
      return;
    }
    if(event.key==='Escape'){event.stopPropagation();setLabel(relationship.label);setLabelBase(relationship.label);setLabelError(null);}}} className="min-h-24 w-full resize-y rounded-lg border border-input bg-card p-2 text-13"/>{labelConflict||labelError?<p role="alert" className="text-12 text-destructive">{labelError??'标签已被其他用户修改，您的草稿已保留。'}</p>:null}<div className="flex gap-1"><Button variant="primary" type="submit" data-testid="board-connector-label-save" aria-label={t("englishCleanup.boardMenuSaveLabel")} title={t("englishCleanup.boardMenuSaveLabelKeys")} aria-keyshortcuts="Control+Enter Meta+Enter" size="icon" disabled={disabled||label===relationship.label}><Check className="h-4 w-4"/></Button>{labelConflict?<Button type="button" data-testid="board-connector-label-reload" aria-label="放弃草稿并载入最新标签" title="放弃草稿并载入最新标签" size="icon" variant="ghost" disabled={disabled} onClick={()=>{setLabel(relationship.label);setLabelBase(relationship.label);setLabelError(null);}}><RotateCcw className="h-4 w-4"/></Button>:null}<Button type="button" data-testid="board-connector-label-center" aria-label="标签沿路径居中" title="标签沿路径居中" size="icon" variant="ghost" disabled={disabled||!relationship.label.trim()} onClick={centerLabel}><AlignCenter className="h-4 w-4"/></Button></div></form>
  </BoardToolPopover>
 </div>;
}
