import React,{useState} from 'react';
import{createRoot}from'react-dom/client';
import{createWhiteboardDocument}from'@repo/whiteboard-core';
import{CollaborativeThinkingEditor}from'../../components/whiteboard/collaborative-thinking-editor';
import{BoardImportPanel}from'../../components/whiteboard/board-import-panel';
import'../../app/globals.css';
const doc=createWhiteboardDocument(),boardId='22222222-2222-4222-8222-222222222222';
const peers=[{actorId:'peer-1',displayName:'Grace',principalKind:'user' as const,avatarUrl:null,contributorColor:'#2563EB',cursor:null,selected:[],editingObjectId:null,viewport:{centerX:30,centerY:40,zoom:1,revision:1},presenting:false,followingActorId:null,expiresAt:'2099-01-01T00:00:00.000Z'}];
function Shell(){const[open,setOpen]=useState(false),[title,setTitle]=useState('Import shell');return <div style={{width:'100vw',height:'100vh','--font-sans':'system-ui'}as React.CSSProperties}><CollaborativeThinkingEditor doc={doc}boardId={boardId}peers={peers}clientId="audit-import"role="owner"readOnly={false}title={title}onTitleChange={setTitle}status="Import controls audit"onImport={()=>setOpen(true)}/>{open&&<div className="fixed inset-0 z-[70] pointer-events-none [&>aside]:pointer-events-auto"><BoardImportPanel boardId={boardId}expectedEpoch={1}onClose={()=>setOpen(false)}/></div>}</div>}
createRoot(document.getElementById('root')!).render(<Shell/>);
