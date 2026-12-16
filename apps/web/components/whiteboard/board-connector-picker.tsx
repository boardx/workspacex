'use client';
import type {ConnectorType} from '@repo/whiteboard-core';
import {Waypoints} from 'lucide-react';
import {useI18n} from '@/lib/i18n/provider';
import {Button} from '@/components/ui/button';
import {ConnectorToolPreview} from './board-connector-preview';
export function BoardConnectorPicker({value,disabled,onChange}:{value:ConnectorType;disabled:boolean;onChange:(value:ConnectorType)=>void}){
 const { t } = useI18n();
 return <div data-testid="board-connector-picker" role="group" aria-label={t("wb.connector.groupAria")} className="grid w-full min-w-0 grid-cols-4 gap-1">
  {([{value:'straight',label:t("wb.connector.straight")},{value:'elbow',label:t("wb.connector.elbow")},{value:'curve',label:t("wb.connector.curve")},{value:'free',label:t("wb.connector.free")}] as const).map(item=><Button key={item.value} data-testid={`board-connector-${item.value}`} aria-label={item.label} title={item.label} aria-pressed={value===item.value} disabled={disabled} variant={value===item.value?'secondary':'ghost'} className="min-h-11 min-w-11" onClick={()=>onChange(item.value)}><>{item.value==='free'?<Waypoints aria-hidden="true" className="h-5 w-5"/>:<ConnectorToolPreview type={item.value}/>}</></Button>)}
 </div>;
}
