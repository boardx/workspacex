import React, {useState,useCallback} from 'react';
import {createRoot} from 'react-dom/client';
import {createWhiteboardDocument,executeCommands,readObjects,createContentObjectEnvelope,type CanonicalContentObject,type WhiteboardObject,type WhiteboardCommand} from '@repo/whiteboard-core';
import {CollaborativeThinkingEditor} from '../../components/whiteboard/collaborative-thinking-editor';
import {BoardOrganizeControls} from '../../components/whiteboard/board-organize-controls';
import '../../app/globals.css';
const boardId='22222222-2222-4222-8222-222222222222';
const params=new URLSearchParams(location.search),kind=params.get('kind')??'sticky',edge=params.get('edge')??'center';
const width=edge==='fill'?innerWidth*1.7:180,height=edge==='fill'?innerHeight*1.5:140,x=edge==='short-gap'?50:edge==='left'?20:edge==='right'?innerWidth-width-20:(innerWidth-width)/2,y=edge==='short-gap'?296:edge==='left'?115:edge==='right'?innerHeight-height-190:(innerHeight-height)/2;
const geometry={x,y,width,height,rotation:0};const doc=createWhiteboardDocument();
const make=(id:string,objectKind:WhiteboardObject['kind'],g=geometry):WhiteboardObject=>({id,schemaVersion:1,kind:objectKind,text:id,geometry:g,style:{fill:'#FFE99A',stroke:'#18181B'},parentId:null,orderKey:id});
const content=(value:CanonicalContentObject)=>createContentObjectEnvelope({boardId,clientId:'audit',gestureId:'seed',id:'target',geometry,content:value}).commands;
let commands:readonly WhiteboardCommand[]=[];
if(kind==='sticky'||kind==='text'||kind==='multi')commands=[{type:'create',object:make('target',kind==='text'?'text':'sticky')}];
else if(kind==='shape')commands=content({version:1,type:'shape',variant:'rectangle',fill:'#BFE7CB',borderColor:'#18181B',borderWidth:2,borderStyle:'solid',radius:20,opacity:1,textColor:'#18181B',horizontalAlign:'center',verticalAlign:'middle'});
else if(kind==='drawing')commands=content({version:1,type:'drawing',strokes:[{id:'ink',tool:'pen',points:[{x:0,y:70,pressure:.5},{x:180,y:70,pressure:.5}],color:'#18181B',width:4,opacity:1}]});
else if (kind === 'appearance-mixed-drawing') commands = content({version:1,type:'drawing',strokes:[
  {id:'light-ink',tool:'pen',points:[{x:15,y:45,pressure:.5},{x:165,y:45,pressure:.5}],color:'#18181B',width:8,opacity:.25},
  {id:'strong-ink',tool:'pen',points:[{x:15,y:85,pressure:.5},{x:165,y:85,pressure:.5}],color:'#2563EB',width:8,opacity:.85},
  {id:'mask',tool:'eraser',points:[{x:95,y:75,pressure:.5},{x:95,y:95,pressure:.5}],color:'#18181B',width:12,opacity:1,erases:['strong-ink']},
]});
else if(kind==='image')commands=content({version:1,type:'image',status:'failed',assetId:null,sourceUrl:null,mimeType:'image/png',intrinsicWidth:0,intrinsicHeight:0,crop:{x:0,y:0,width:1,height:1},opacity:1,borderColor:'#18181B',borderWidth:0,cornerRadius:0,fileName:params.get('fileName')??'audit.png',replacementOf:null,failureCode:'AUDIT_PLACEHOLDER'});
else if(kind==='connector')commands=[{type:'create',object:{...make('target','connector'),text:'',style:{stroke:'#18181B'},connector:{fromPoint:{x,y:y+30},toPoint:{x:x+180,y:y+100},type:'straight',label:'',lineStyle:'solid',startStyle:'none',endStyle:'arrow',strokeWidth:2}}}];
else if(kind==='frame')commands=[{type:'create',object:{...make('target','frame'),extensionData:{spatial:{version:1,mode:'freeform',autoExpand:false,clipContent:false,padding:24,gap:24,columns:2,flowDirection:'vertical',shape:'rectangle',template:'blank'}}}}];
if(kind==='multi')commands=[...commands,{type:'create',object:make('second','sticky',{...geometry,x:x+12,y:y+160,width:160,height:120})}];
if (kind === 'editing-link' || kind === 'editing-layout') {
  const left = make('left-note', 'sticky', { ...geometry, x: x - 240, y: y - 100, width: 120, height: 96 });
  const center = { ...make('middle-note', 'sticky', { ...geometry, x: x - 40, y: y + 20, width: 136, height: 100 }), ...(params.has('mixedLock') ? { locked: true } : {}) };
  const right = make('right-note', 'sticky', { ...geometry, x: x + 230, y: y - 20, width: 112, height: 90 });
  commands = kind === 'editing-layout'
    ? [left, center, right].map(object => ({ type: 'create', object }))
    : [
      { type: 'create', object: left },
      { type: 'create', object: right },
      { type: 'create', object: {
        ...make('target', 'connector'), text: '', style: { stroke: '#18181B' },
        connector: {
          from: left.id, to: right.id, fromAnchor: 'right', toAnchor: 'left',
          type: 'straight', label: 'Depends on', semanticRelation: 'blocks', lineStyle: 'dashed',
          startStyle: 'none', endStyle: 'arrow', strokeWidth: 2,
        },
      } },
    ];
}
if (kind === 'stacking-overlap') {
  const items: WhiteboardObject[] = [
    { ...make('a-blue', 'sticky', { ...geometry, x: x + 64 }), text: '', style: { fill: '#96C5FF' }, orderKey: 'z' },
    { ...make('z-yellow', 'sticky'), text: '', style: { fill: '#FFE99A' }, orderKey: 'a' },
  ];
  commands = items.map(object => ({ type: 'create', object }));
}
if (kind === 'arrange-layer' || kind === 'arrange-ungroup') {
  const itemWidth = Math.min(150, Math.floor(innerWidth * .27));
  const itemGeometry = { ...geometry, width: itemWidth, height: 90 };
  const leftX = Math.max(16, x - 160);
  const rightX = Math.min(innerWidth - itemWidth - 16, x + 112);
  const groupId = kind === 'arrange-ungroup' ? 'target' : null;
  const left = { ...make('left-item', 'sticky', { ...itemGeometry, x: leftX }), zIndex: 0, parentId: groupId };
  const right = { ...make('right-item', 'sticky', { ...itemGeometry, x: rightX, y: groupId ? y + 120 : y }), zIndex: 1, parentId: groupId };
  const middle = leftX + itemWidth * .75;
  const spectator = {
    ...make('spectator', 'sticky', { ...itemGeometry, x: middle, width: rightX + itemWidth * .25 - middle, y: groupId ? y - 180 : y }),
    zIndex: 2,
  };
  const group = make('target', 'group', { ...geometry, x: leftX, width: rightX + itemWidth - leftX, height: 210 });
  commands = [...(groupId ? [group] : []), left, right, spectator].map(object => ({ type: 'create', object }));
}
if (kind === 'arrange-label') {
  const left = make('left-note', 'sticky', { ...geometry, x: Math.max(12, x - 200), width: 96, height: 96 });
  const right = make('right-note', 'sticky', { ...geometry, x: Math.min(innerWidth - 110, x + 212), y: y + 35, width: 96, height: 96 });
  const connector: WhiteboardObject = {
    ...make('target', 'connector'), text: '', style: { stroke: '#18181B' },
    connector: {
      from: left.id, to: right.id, fromAnchor: 'right', toAnchor: 'left',
      type: 'elbow', label: 'Review', semanticRelation: 'requires', lineStyle: 'dashed',
      startStyle: 'none', endStyle: 'arrow', strokeWidth: 2, labelPosition: { t: .25, normalOffset: 24 },
    },
  };
  commands = [left, right, connector].map(object => ({ type: 'create', object }));
}
if (kind === 'performance-selection') {
  const count = 1600;
  commands = Array.from({ length: count }, (_, index) => ({
    type: 'create',
    object: {
      ...make(`object-${index}`, 'sticky', {
        x: 40 + (index % 40) * 190, y: 80 + Math.floor(index / 40) * 140,
        width: 120, height: 80, rotation: 0,
      }),
      locked: index % 24 === 0, hidden: index % 32 === 0,
    },
  }));
}
for (let start = 0; start < commands.length; start += 500) {
  executeCommands(doc, commands.slice(start, start + 500), `audit-seed-${start}`);
}
Object.assign(window,{feedbackSnapshot:()=>structuredClone(readObjects(doc))});
function Audit(){const[selectedIds,setSelectedIds]=useState<string[]>([]),[title,setTitle]=useState('全菜单验收');const selected=useCallback((ids:string[])=>setSelectedIds(ids),[]);return <div style={{position:'fixed',left:params.has('offset')?40:0,top:params.has('offset')?70:0,width:params.has('offset')?'calc(100vw - 50px)':'100vw',height:params.has('offset')?'calc(100vh - 80px)':'100vh','--font-sans':'system-ui'} as React.CSSProperties}><CollaborativeThinkingEditor boardId={boardId} clientId="audit-browser" doc={doc} readOnly={false} role="owner" title={title} status="组件菜单验收" onTitleChange={setTitle} onSelectionChange={selected} dockExtension={<BoardOrganizeControls boardId={boardId} doc={doc} selectedIds={selectedIds} readOnly={false} onProposal={()=>{}} undo={null} onUndone={()=>{}}/>}/></div>}
createRoot(document.getElementById('root')!).render(<Audit/>);
