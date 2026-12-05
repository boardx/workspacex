import { z } from "zod";
import type { Point } from "./s168-statistics";

export type Frequency = "D"|"W"|"M"|"Q"|"Y";
export const days = 86400000;
export const minimums:Record<Frequency,number> = {D:730,W:104,M:24,Q:12,Y:6};
export const cycles:Record<Frequency,number> = {D:7,W:52,M:12,Q:4,Y:1};
const date = z.string().date();
const offsetDateTime = z.string().datetime({offset:true});
const isoDay = (time:number) => new Date(time).toISOString().slice(0,10);

export function utcTime(value:unknown) {
  if (typeof value!=="string" || !(date.safeParse(value).success || offsetDateTime.safeParse(value).success)) return NaN;
  return Date.parse(value);
}

export function formatter(timezone:string) {
  return new Intl.DateTimeFormat("en-US",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit"});
}
export function localDay(time:number, format:Intl.DateTimeFormat) {
  const parts = format.formatToParts(time);
  return ["year","month","day"].map(key=>parts.find(part=>part.type===key)?.value).join("-");
}

export function bucket(day:string, frequency:Frequency):Omit<Point,"value"> {
  const instant=Date.parse(day);
  const utc=new Date(instant);
  const year=utc.getUTCFullYear();
  const month=utc.getUTCMonth();
  switch(frequency) {
    case "D": return {period:Math.floor(instant/days),at:isoDay(instant)};
    case "W": {
      const weekStart=instant-((utc.getUTCDay()+6)%7)*days;
      return {period:Math.floor((weekStart+3*days)/(days*7)),at:isoDay(weekStart)};
    }
    case "M": return {period:year*12+month,at:isoDay(Date.UTC(year,month,1))};
    case "Q": return {period:year*4+Math.floor(month/3),at:isoDay(Date.UTC(year,Math.floor(month/3)*3,1))};
    case "Y": return {period:year,at:isoDay(Date.UTC(year,0,1))};
  }
}

export function alignSpringFestival(points:Point[], dates:string[], frequency:Frequency, additive:boolean, boundaries:string[]) {
  if (frequency!=="M") return {points,count:0};
  const selected = new Set(dates.filter(value=>date.safeParse(value).success && /-(01|02)-/u.test(value)).map(value=>value.slice(0,4)));
  const byPeriod = new Map(points.map(point=>[point.period,point]));
  const replaced=new Map<number,number>();
  let count=0;
  for (const year of selected) {
    const january=byPeriod.get(Number(year)*12);
    const february=byPeriod.get(Number(year)*12+1);
    if (!january || !february || boundaries.some(at=>at>january.at && at<=february.at)) continue;
    count+=2;
    if (additive) {
      const average=(january.value+february.value)/2;
      replaced.set(january.period,average);
      replaced.set(february.period,average);
    }
  }
  return {count,points:points.map(point=>replaced.has(point.period) ? {...point,value:replaced.get(point.period)!} : point)};
}

export function dstTransitions(instants:number[], timezone:string) {
  const format = formatter(timezone);
  const clock = new Intl.DateTimeFormat("en-US",{timeZone:timezone,timeZoneName:"longOffset"});
  const affected = new Set<string>();
  let previousOffset:string|undefined;
  let previousTime:number|undefined;
  for (const time of [...instants].sort((a,b)=>a-b)) {
    const offset=clock.formatToParts(time).find(part=>part.type==="timeZoneName")?.value;
    if (previousTime!==undefined && time-previousTime===3600000 && offset!==previousOffset) affected.add(localDay(time,format));
    previousOffset=offset;
    previousTime=time;
  }
  return affected.size;
}
