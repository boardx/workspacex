import { lagOne, normalTail } from "./s161-statistics";

export type Point = { period: number; at: string; value: number };
type CI = [number, number];
export const mean = (data: number[]) => data.reduce((sum, value) => sum + value, 0) / data.length;
const medianSorted = (data: number[]) => (data[Math.floor((data.length-1)/2)]! + data[Math.floor(data.length/2)]!)/2;
const variance = (data: number[]) => {
  const center = mean(data);
  return mean(data.map(value => (value-center)**2));
};

function sortedRanks(values:number[]) {
  const counts = new Map<number,number>();
  for (const value of values) counts.set(value,(counts.get(value) ?? 0)+1);
  const ranks = new Map([...counts.keys()].sort((a,b)=>a-b).map((value,index)=>[value,index+1]));
  const ties = [...counts.values()].reduce((sum,count)=>sum+count*(count-1)*(2*count+5),0);
  return { values:values.map(value=>ranks.get(value)!), ties, cardinality:counts.size };
}

// Count ordered pairs with a Fenwick tree so bootstrap repetitions do not
// require recomputing all pair slopes.
function kendallS(ranks:number[], cardinality:number) {
  const counts = new Int32Array(cardinality+1);
  const prefix = (index:number) => {
    let sum=0;
    while (index>0) {
      sum+=counts[index]!;
      index-=index & -index;
    }
    return sum;
  };
  let statistic = 0;
  for (const [seen,rank] of ranks.entries()) {
    statistic += prefix(rank-1) - (seen-prefix(rank));
    for (let index=rank;index<=cardinality;index+=index & -index) counts[index]!++;
  }
  return statistic;
}

export function senSlope(points:Point[]) {
  if (points.length<2) return null;
  const slopes:number[]=[];
  for (const [i,start] of points.entries()) for (let j=i+1;j<points.length;j++) {
    const end=points[j]!;
    slopes.push((end.value-start.value)/(end.period-start.period));
  }
  slopes.sort((a,b)=>a-b);
  const n=points.length;
  const {ties}=sortedRanks(points.map(point=>point.value));
  const radius=1.959963984540054*Math.sqrt(Math.max(0,(n*(n-1)*(2*n+5)-ties)/18));
  const low=Math.max(0,Math.round((slopes.length-radius)/2)-1);
  const high=Math.min(slopes.length-1,Math.round((slopes.length+radius)/2));
  const slope=medianSorted(slopes);
  const ci95:CI=[Math.min(slope,slopes[low]!),Math.max(slope,slopes[high]!)];
  return {slope,ci95};
}

function bootstrapPValue(residuals:number[], statistic:number, cycle:number) {
  const {values,cardinality}=sortedRanks(residuals);
  const n=values.length;
  const block=Math.min(Math.floor(n/2),Math.max(cycle,Math.ceil(Math.sqrt(n))));
  const replicates=399;
  let state=168;
  let extreme=0;
  for (let replicate=0;replicate<replicates;replicate++) {
    const sample:number[]=[];
    while (sample.length<n) {
      state=(Math.imul(state,1664525)+1013904223)>>>0;
      const start=Math.floor(state/4294967296*n);
      for (let step=0;step<block && sample.length<n;step++) sample.push(values[(start+step)%n]!);
    }
    if (Math.abs(kendallS(sample,cardinality))>=Math.abs(statistic)) extreme++;
  }
  return (extreme+1)/(replicates+1);
}

export function mannKendall(points:Point[], slope:number, cycle:number, allowCorrection:boolean) {
  const n=points.length;
  const values=points.map(point=>point.value);
  const ranked=sortedRanks(values);
  const statisticS=kendallS(ranked.values,ranked.cardinality);
  const varianceS=Math.max(0,(n*(n-1)*(2*n+5)-ranked.ties)/18);
  const z=varianceS && statisticS ? (statisticS-Math.sign(statisticS))/Math.sqrt(varianceS) : 0;
  const residuals=points.map(point=>point.value-slope*(point.period-points[0]!.period));
  const spread=Math.max(...residuals)-Math.min(...residuals);
  const reference=Math.max(...values.map(Math.abs),1);
  const autocorrelationAdjusted=allowCorrection && spread>Number.EPSILON*reference*32 && (lagOne(residuals) ?? 0)>.3;
  return {method:"mann-kendall" as const,statisticS,autocorrelationAdjusted,
    pValue:autocorrelationAdjusted ? bootstrapPValue(residuals,statisticS,cycle) : Math.min(1,2*normalTail(Math.abs(z))),
    pValueMethod:autocorrelationAdjusted ? "block-bootstrap" as const : "normal-approx" as const};
}

export function deseason(points:Point[], cycle:number, enabled:boolean) {
  if (!enabled || cycle<2 || points.length<cycle*2 || points.some((point,index)=>index>0 && point.period!==points[index-1]!.period+1)) {
    return {points,method:"none" as const,share:0};
  }
  const half=Math.floor(cycle/2);
  const phases=Array.from({length:cycle},()=>[] as number[]);
  for (let i=half;i<points.length-half;i++) {
    const segment=points.slice(i-half,i+half+1).map(point=>point.value);
    const center=cycle%2 ? mean(segment) :
      (segment.slice(1,-1).reduce((sum,value)=>sum+value,0)+(segment[0]!+segment.at(-1)!)/2)/cycle;
    const point=points[i]!;
    phases[point.period%cycle]!.push(point.value-center);
  }
  if (phases.some(phase=>!phase.length)) return {points,method:"none" as const,share:0};
  const component=phases.map(mean);
  const componentMean=mean(component);
  const levelVariance=variance(points.map(point=>point.value));
  const share=levelVariance ? Math.min(1,variance(component)/levelVariance) : 0;
  if (share<.1) return {points,method:"none" as const,share};
  return {points:points.map(point=>({...point,value:point.value-component[point.period%cycle]!+componentMean})),
    method:"classical-ma" as const,share};
}

function line(points:Point[]) {
  const origin=points[0]!.period;
  const x=mean(points.map(point=>point.period-origin));
  const y=mean(points.map(point=>point.value));
  const xx=points.reduce((sum,point)=>sum+(point.period-origin-x)**2,0);
  const xy=points.reduce((sum,point)=>sum+(point.period-origin-x)*(point.value-y),0);
  const slope=xx ? xy/xx : 0;
  const predict=(period:number)=>y+slope*(period-origin-x);
  const residuals=points.map(point=>point.value-predict(point.period));
  return {slope,predict,residuals,error:residuals.reduce((sum,residual)=>sum+residual**2,0)};
}

export function changeCandidates(points:Point[], minSegment:number) {
  const output:{index:number;direction:"level-shift"|"up"|"down"}[]=[];
  function split(start:number,end:number) {
    if (end-start<minSegment*2) return;
    const sample=points.slice(start,end);
    const fit=line(sample);
    const center=Math.max(...sample.map(point=>Math.abs(point.value)),1);
    if (fit.error<Number.EPSILON*center**2) return;
    let cumulative=fit.residuals.slice(0,minSegment-1).reduce((sum,value)=>sum+value,0);
    let best:{index:number;score:number;direction:"level-shift"|"up"|"down"}|undefined;
    for (let index=minSegment;index<=sample.length-minSegment;index++) {
      cumulative+=fit.residuals[index-1]!;
      const before=line(sample.slice(0,index));
      const after=line(sample.slice(index));
      const combined=before.error+after.error;
      const improvement=(fit.error-combined)/fit.error;
      if (improvement<.72) continue;
      const error=Math.sqrt(combined/sample.length);
      const junction=sample[index]!.period;
      const jump=Math.abs(after.predict(junction)-before.predict(junction));
      const reversal=before.slope*after.slope<0
        && Math.abs(before.slope)*index>3*error && Math.abs(after.slope)*(sample.length-index)>3*error;
      if (!reversal && jump<=Math.max(4*error,Number.EPSILON*center*32)) continue;
      const cusum=Math.abs(cumulative)/Math.sqrt(fit.error*sample.length);
      const score=improvement+cusum/20;
      if (!best || best.score<score) {
        best={index:start+index,score,direction:reversal ? after.slope>0 ? "up" : "down" : "level-shift"};
      }
    }
    if (!best) return;
    output.push({index:best.index,direction:best.direction});
    split(start,best.index);
    split(best.index,end);
  }
  split(0,points.length);
  return output.sort((a,b)=>a.index-b.index);
}
