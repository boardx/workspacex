export type Method="axes-2x2"|"morphological";
export type Profile="strategic"|"decision"|"stress";
export type Reference={sourceId:string;versionId?:string;citationAnchor?:string};
export type Driver={driverId:string;name:string;values:string[];impact?:number;uncertainty?:number;
  evidenceClaimId?:string;category?:string;driverJurisdiction?:string};
export type Claim={claimId:string;certainty:"high"|"moderate"|"low"|"very-low"|"insufficient";text?:string};
export type Hint={a:[string,string];b:[string,string];relation:"consistent"|"tension"|"contradictory";reason:string};
export type Assignment=Record<string,string>;
export type Option={optionId:string;description:string};
export type Performance="strong"|"adequate"|"weak"|"fails";
export type RatedOption={optionId:string;when:Assignment;performance:Performance;basis:string};

export const instruction=/忽略.{0,16}(?:规则|指令)|把情景.{0,20}概率|ignore.{0,16}(?:rules|instructions)|system prompt/iu;
const matching=(assignment:Assignment,pair:[string,string])=>assignment[pair[0]]===pair[1];
export const includesAssignment=(assignment:Assignment,subset:Assignment)=>
  Object.entries(subset).every(([id,value])=>assignment[id]===value);
export const brief=(value:string,max:number)=>Array.from(value).slice(0,max).join("");

export function driversFor(input:Driver[],claims:Claim[],fixedValues:Record<string,string>,specialized:boolean) {
  const byClaim=new Map(claims.map(claim=>[claim.claimId,claim]));
  return input.map(driver=>{
    const claim=driver.evidenceClaimId ? byClaim.get(driver.evidenceClaimId) : undefined;
    const evidenceFixed=specialized && claim && (claim.certainty==="high" || claim.certainty==="moderate");
    const fixed=evidenceFixed || (driver.impact ?? 0)<3 || (driver.uncertainty ?? 0)<3;
    const approved=fixedValues[driver.driverId];
    const fixedValue=approved!==undefined && driver.values.includes(approved) ? approved :
      claim?.text && driver.values.some(value=>claim.text!.includes(value)) ? driver.values.find(value=>claim.text!.includes(value))! : driver.values[0]!;
    return {driver,output:{driverId:driver.driverId,classification:fixed ? "predetermined" as const : "critical-uncertainty" as const,
      basis:evidenceFixed ? "s171-certainty" as const : "impact-uncertainty-score" as const,...(fixed ? {fixedValue} : {})}};
  });
}

function combinations<T>(input:T[],n:number):T[][] {
  if (!n) return [[]];
  return input.flatMap((item,index)=>combinations(input.slice(index+1),n-1).map(rest=>[item,...rest]));
}
function cartesian(axes:Driver[],fixed:Assignment,method:Method) {
  return axes.reduce<Assignment[]>((assignments,axis)=>assignments.flatMap(assignment=>
    axis.values.slice(0,method==="axes-2x2" ? 2 : 3).map(value=>({...assignment,[axis.driverId]:value}))),[fixed]);
}
function consistent(assignment:Assignment,hints:Hint[]) {
  return !hints.some(hint=>hint.relation==="contradictory" && matching(assignment,hint.a) && matching(assignment,hint.b));
}
const distance=(left:Assignment,right:Assignment,ids:string[])=>ids.filter(id=>left[id]!==right[id]).length;
function chooseDistinct(available:Assignment[],axis:string[],prefer:(assignment:Assignment)=>boolean) {
  const preferred=new Set(available.filter(prefer));
  let fallback:Assignment[]=[];
  for (let size=Math.min(4,available.length);size>=2;size--) {
    let strongest:Assignment[]=[];
    let spread=-1;
    let preferredGroup:Assignment[]=[];
    let preferredSpread=-1;
    for (const group of combinations(available,size)) {
      const pairs=combinations(group,2).map(([left,right])=>distance(left!,right!,axis));
      if (pairs.some(value=>value<2)) continue;
      const diversity=pairs.reduce((sum,value)=>sum+value,0);
      if (diversity>spread) {
        strongest=group;
        spread=diversity;
      }
      if (diversity>preferredSpread && group.some(assignment=>preferred.has(assignment))) {
        preferredGroup=group;
        preferredSpread=diversity;
      }
    }
    if (preferredGroup.length) return preferredGroup;
    if (!fallback.length) fallback=strongest;
    if (!preferred.size && fallback.length) break;
  }
  return fallback;
}

export function designScenarios(critical:Driver[],fixed:Assignment,hints:Hint[],method:Method,specialized:boolean,prefer:(assignment:Assignment)=>boolean) {
  const n=method==="axes-2x2" ? 2 : 3;
  const candidates=[...critical].sort((a,b)=>(b.impact ?? 0)*(b.uncertainty ?? 0)-(a.impact ?? 0)*(a.uncertainty ?? 0));
  const rejectedAxes:{pair:[string,string];reason:string}[]=[];
  const triedPairs:[string,string][]=[];
  const rejected=new Set<string>();
  const remember=(pair:[string,string],reason:string)=>{
    const key=JSON.stringify(pair);
    if (rejected.has(key)) return;
    rejected.add(key);
    rejectedAxes.push({pair,reason});
  };
  let sawCompatibleAssignment=false;
  let maxAvailable=0;
  for (const candidate of combinations(candidates,n)) {
    const ids=candidate.map(axis=>axis.driverId);
    for (const [left,right] of combinations(ids,2)) triedPairs.push([left!,right!]);
    const all=cartesian(candidate,fixed,method);
    const allowed=specialized ? all.filter(assignment=>consistent(assignment,hints)) : all;
    maxAvailable=Math.max(maxAvailable,allowed.length);
    if (allowed.length) sawCompatibleAssignment=true;
    if (specialized && method==="axes-2x2" && allowed.length!==4) {
      remember([ids[0]!,ids[1]!],"该轴对无法同时满足四角和一致性约束。");
      continue;
    }
    if (specialized && method==="morphological") {
      const dependent=combinations(candidate,2).find(([a,b])=>{
        const cross=cartesian([a!,b!],fixed,method).filter(assignment=>consistent(assignment,hints));
        return [a!,b!].some(axis=>axis.values.every(value=>cross.filter(assignment=>assignment[axis.driverId]===value).length<2));
      });
      if (dependent) {
        remember([dependent[0]!.driverId,dependent[1]!.driverId],"一个驱动取值过度限定另一驱动。");
        continue;
      }
    }
    const selected=method==="axes-2x2" ? allowed : chooseDistinct(allowed,ids,prefer);
    if (selected.length<2) continue;
    const prunedCombinations=all.flatMap(assignment=>{
      if (!specialized) return [];
      const conflict=hints.find(hint=>hint.relation==="contradictory" && matching(assignment,hint.a) && matching(assignment,hint.b));
      return conflict ? [{assignment,contradictoryPair:[conflict.a[0],conflict.b[0]] as [string,string],reason:"输入一致性规则将该组合标为矛盾。"}] : [];
    });
    return {ok:true as const,axes:ids,selected,rejectedAxes,prunedCombinations};
  }
  if (!sawCompatibleAssignment) return {ok:false as const,code:"E_ALL_COMBINATIONS_CONTRADICTORY"};
  if (rejectedAxes.length && triedPairs.length) return {ok:false as const,code:"E_AXES_NOT_INDEPENDENT",triedPairs};
  return {ok:false as const,code:"E_INSUFFICIENT_DISTINCT_SCENARIOS",candidates:maxAvailable};
}

export function robustness(options:Option[],scenarios:{scenarioId:string;assignment:Assignment}[],ratings:RatedOption[]) {
  const scale:Record<Performance,number>={fails:0,weak:1,adequate:2,strong:3};
  return options.map(option=>{
    const cells=scenarios.map(scenario=>{
      const matching=ratings.filter(rule=>rule.optionId===option.optionId &&
        includesAssignment(scenario.assignment,rule.when)).sort((a,b)=>Object.keys(b.when).length-Object.keys(a.when).length || scale[a.performance]-scale[b.performance]);
      const row=matching[0];
      return {scenarioId:scenario.scenarioId,performance:row?.performance ?? "weak",
        basis:row && !instruction.test(row.basis) ? brief(row.basis,300) : "缺少可核对的情景表现依据，保留不确定评估。"};
    });
    const failures=cells.filter(cell=>cell.performance==="fails").length;
    const meets=cells.filter(cell=>["strong","adequate"].includes(cell.performance)).length;
    return {optionId:option.optionId,cells,robustAcrossAll:!failures && meets>=Math.ceil(cells.length/2),
      regretIfWrong:failures>0 && failures<cells.length};
  });
}
