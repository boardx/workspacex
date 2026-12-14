import { useEffect, useRef, useState, type ReactNode } from "react";
import { Handle, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Node, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ArrowUpRight, Check, CircleAlert, CircuitBoard, FileStack, Focus, Minus, Plus, RotateCcw, Sparkles, Workflow, History, MousePointer2 } from "lucide-react";
import { people, type Role } from "./model";
import { replay, replayCases } from "./field-replay";
import { complete, readings, scopeLabel } from "./pair-model";
import { stage, type WorkItem } from "./desk-model";

const portraits = {
  advisor:"/avatars/digital-humans/dh-11-design-thinking-expert.webp",business:"/avatars/digital-humans/dh-39-solution-architect.webp",ops:"/avatars/digital-humans/dh-46-customer-support-operations-specialist.webp",
  fde:"/avatars/digital-humans/dh-07-project-operations-manager.webp",it:"/avatars/digital-humans/dh-40-data-analyst.webp"
};
export function Face({role}:{role:Role}) {
  return <span className="wx-face" aria-hidden="true" style={{backgroundImage:"url("+portraits[role]+")"}}/>;
}
export function AgentMark() {
  return <span aria-hidden="true" className="wx-agent-mark"><Sparkles size={17} strokeWidth={2.2}/></span>;
}
export type Detail = "note"|"trace"|"logic"|"owner";
type Props = { item:WorkItem; scope:number[]; open:(part:Detail)=>void; active:Detail|null; join:()=>void };
type Piece=Node<{content:ReactNode; first:boolean;last:boolean},"piece">;
function Card({data}:NodeProps<Piece>){
  return <>{!data.first && <Handle type="target" position={Position.Left} isConnectable={false}/>}
    {data.content}
    {!data.last && <Handle type="source" position={Position.Right} isConnectable={false}/>}</>;
}
const kinds={piece:Card};
const slots:Record<Detail,{x:number;y:number}>={note:{x:0,y:0},trace:{x:0,y:204},logic:{x:295,y:71},owner:{x:634,y:101}};
function Graph({item,scope,open,active,join}:Props){
  const [positions,move]=useState(slots);
  const [history,showHistory]=useState(false);
  const [compact,small]=useState(false);
  useEffect(()=>{
    const query=window.matchMedia("(max-width:1050px)");
    const adjust=()=>small(query.matches);
    adjust();query.addEventListener("change",adjust);
    return ()=>query.removeEventListener("change",adjust);
  },[]);
  const [zoom,setZoom]=useState(100);
  const wrapper=useRef<HTMLDivElement>(null);
  const flow=useReactFlow();
  const source=replayCases[item.incident]!;
  const hypothesis=readings[item.incident]!;
  const tested=!!item.runningVersion;
  const receipt=item.rounds.at(-1);
  const hasGap=tested && !complete(scope);
  const hand=receipt?.phase==="it"?"it":receipt?.phase==="ops"?"ops":receipt?.phase==="recorded"?"business":"fde";
  const v1=replay(item.incident,"v1");
  const fit=()=>void flow.fitView({padding:.075,maxZoom:1.24,minZoom:.42,duration:window.matchMedia("(prefers-reduced-motion:reduce)").matches?0:160});
  useEffect(()=>{
    const host=wrapper.current;
    if(!host||history||compact) return;
    const observer=new ResizeObserver(()=>void flow.fitView({padding:.075,maxZoom:1.24,minZoom:.42}));
    observer.observe(host);
    return ()=>observer.disconnect();
  },[flow,history,compact]);
  function piece(key:Detail,body:ReactNode):Piece {
    return { id:key,type:"piece",position:positions[key],data:{first:key==="note"||key==="trace",last:key==="owner",
      content:<button type="button" data-testid={"node-"+key} onClick={()=>open(key)}
        className={"wx-node wx-node-"+key+(active===key?" chosen":"")} aria-pressed={active===key}>
        {body}
      </button>}};
  }
  const nodes=[
    piece("note",<>
      <span className="wx-n-label"><Face role="fde"/>现场观察<ArrowUpRight size={15}/></span>
      <strong className="wx-quote">{item.observation}</strong>
      <span className="wx-n-foot">沈知远 · FDE 私记</span>
    </>),
    piece("trace",<>
      <span className="wx-n-label"><i className="wx-case-icon"><FileStack size={16}/></i>工单轨迹<ArrowUpRight size={15}/></span>
      <strong>{source.ticket}　{source.label}</strong>
      <span className="wx-trace">{v1.trace[1][1]}<span>→</span>{v1.trace[2][1]}</span>
      <span className={"wx-n-foot "+(v1.status==="符合预期"?"wx-good":"wx-caution")}>{v1.status==="符合预期"?<Check size={13}/>:<CircleAlert size={13}/>}基线 · <span data-testid="version-result-0">{v1.status}</span></span>
    </>),
    piece("logic",<>
      <span className="wx-n-label"><AgentMark/>{tested?"AI 复测":"AI 分析"}<ArrowUpRight size={15}/></span>
      <strong>{tested?(hasGap?"仍有未核实的记录":"本轮复测符合预期"):hypothesis.title}</strong>
      <span className="wx-node-body">{tested?(hasGap?"输出可见，但还缺独立审计。请先补齐记录。":"已按你的范围对照两个版本。下一步要由客户独立复验。"):hypothesis.summary}</span>
      <span className="wx-n-foot"><CircuitBoard size={14}/>{tested?scope.length+" 件已运行":"来自 2 条线索"}<span className="wx-dot-divider"/>仅限模拟</span>
    </>),
    piece("owner",<>
      <span className="wx-n-label"><Face role={hand}/>{people[hand].name}<ArrowUpRight size={15}/></span>
      <strong>{item.pair?.paused?"已暂停":receipt||tested?stage(item):"确认测试范围"}</strong>
      <span className="wx-node-body">{hand==="fde"?(hasGap?"向 IT 补查记录":tested?"检查结果再交接":scope.length+" 个合成案例") :people[hand].duty}</span>
      <span className="wx-n-foot"><span className="wx-dot-divider"/>{hand==="fde"?"由你决定":people[hand].title}</span>
    </>)
  ];
  const edges=["note","trace","logic"].map(id=>({id,source:id,target:id==="logic"?"owner":"logic",animated:id==="logic" && !item.pair?.paused,className:"wx-wire wx-wire-"+id}));
  return <div ref={wrapper} className="wx-network" data-testid="pair-graph">
    {history?<div className="wx-log" data-testid="pair-log">
      <h3>本次协作记录</h3>
      <p>你带入 {source.ticket} · {source.label}</p><p>AI 提出假设 · {hypothesis.title}</p>
      {item.pair?.conversation?.map((e,n)=><p key={n}>你 · {e.text}<br/>AI · {e.answer}</p>)}
      {item.attempts?.map((run,i)=><p key={i}>复测 {i+1} · {scopeLabel(run)} · {complete(run)?"符合预期":"需补证"}</p>)}
      {item.rounds.map(r=><p key={r.revision}>复验单 R{r.revision} · {scopeLabel(r.scope)}<br/>{r.request}
        {r.it&&<><br/>IT · {r.it}</>}{r.ops&&<><br/>运营 · {r.ops}</>}{r.correction&&<><br/>退回 · {r.correction}</>}</p>)}
      <p>当前 · {item.pair?.paused?"已暂停":stage(item)}</p>
    </div>:<>
      {!compact?<div className="wx-flow"><ReactFlow<Piece> nodes={nodes} edges={edges} nodeTypes={kinds}
        minZoom={.42} maxZoom={1.7} fitView fitViewOptions={{padding:.075,maxZoom:1.24}}
        onNodeDrag={(_,node)=>move(prev=>({...prev,[node.id]:node.position}))}
        onMoveEnd={(_,v)=>setZoom(Math.round(v.zoom*100))}
        proOptions={{hideAttribution:true}} nodesConnectable={false} edgesFocusable={false} elementsSelectable={false}
        zoomOnScroll={false} zoomOnDoubleClick={false} preventScrolling={false} deleteKeyCode={null}/>
      </div>:
      <div className="wx-small-graph">{nodes.map(n=><div key={n.id}>{n.data.content}</div>)}</div>}
    </>}
    <div className="wx-graph-tools">
      <div className="wx-tools">
        <button data-testid="graph-switch" onClick={()=>showHistory(false)} aria-pressed={!history}><Workflow/>协作图</button>
        <button data-testid="log-switch" onClick={()=>showHistory(true)} aria-pressed={history}><History/>过程</button>
      </div>
      {compact && <button className="wx-jump" data-testid="jump-ai" onClick={join}>和 AI 协作 ↓</button>}
      {!history && !compact && <div className="wx-tools wx-zoom">
        <MousePointer2 className="wx-pointer"/>
        <button data-testid="zoom-out" aria-label="缩小" onClick={()=>void flow.zoomOut()}><Minus/></button>
        <button data-testid="reset-zoom" title="适应画布" onClick={fit}>{zoom}%</button>
        <button data-testid="zoom-in" aria-label="放大" onClick={()=>void flow.zoomIn()}><Plus/></button>
        <button data-testid="fit" aria-label="适应画布" onClick={fit}><Focus/></button>
        <button data-testid="restore" aria-label="重排节点" onClick={()=>{move(slots);requestAnimationFrame(fit);}}><RotateCcw/></button>
      </div>}
    </div>
  </div>;
}
export function PairGraph(props:Props){
  return <ReactFlowProvider><Graph {...props}/></ReactFlowProvider>;
}
