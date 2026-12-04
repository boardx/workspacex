import { createHash } from "node:crypto";
import type { ExplorationFixture, ExplorationRow, FixtureToolbox } from "./fixture-tools";
import { LoopbackRefusal } from "./eval-runner";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";
import { columnProfile, dateValue, distributionTraps, grainOf, isNumber, isPresent, makeTrap, mean,
  sensitive, timeCoverage, type Trap } from "./s157-profile";

type DatasetRef = {kind:"file"; fileId:string} | {kind:"query-snapshot"; snapshotId:string} |
  {kind:"table"; connectorCategory:"warehouse.read"; tableName:string};
type RequestedDataset = {datasetRef:DatasetRef; declaredGrain?:string[]; role?:string; sheet?:string; jsonPath?:string};
type Experiment = {unitKey:string; armColumn:string; designedAllocation:Record<string, number>; startAt:string; endAt:string; blindedMetrics:string[]};
type Input = {mode:"profile"|"question-scan"|"experiment-precheck"; datasets:RequestedDataset[]; domainProfile?:string;
  fullScanRowLimit?:number; minCellSize?:number; maxCandidates?:number; timeColumn?:string; expectedCadence?:string; targetColumn?:string;
  experiment?:Experiment};
type Candidate = {findingId:string; statement:string; numerator?:number; denominator?:number; columns:string[]; status:"exploratory";
  confirmVia:{skill:"S158"|"S160"|"S161";intent:string}[]};
const codes = new Set(["DATASET_NOT_AUTHORIZED","UNSUPPORTED_FORMAT","DATASET_TOO_LARGE","EXPERIMENT_SPEC_INVALID",
  "COLUMN_NOT_FOUND","SANDBOX_RESOURCE_EXHAUSTED","CAPABILITY_UNAVAILABLE"]);
const policy = "s157-dataset-exploration-fixtures-v1";
const sha = (value:string) => createHash("sha256").update(value).digest("hex");
const refusal = (code:string):never => { throw new LoopbackRefusal(code); };
const sourceId = (ref:DatasetRef) => ref.kind === "file" ? ref.fileId : ref.kind === "query-snapshot" ? ref.snapshotId : ref.tableName;

function expand(source: ExplorationFixture): ExplorationRow[] {
  return source.rows.flatMap((entry): ExplorationRow[] => {
    if ("values" in entry && typeof entry.values === "object" && entry.values !== null && typeof entry.repeat === "number") {
      const block = entry as {values:ExplorationRow;repeat:number;sequence?:string;sequenceStart?:number};
      return Array.from({length:block.repeat}, (_, i) => block.sequence ? {...block.values,[block.sequence]:i+(block.sequenceStart ?? 1)} : block.values);
    }
    return [entry as ExplorationRow];
  });
}
function selectRows(source: ExplorationFixture, scanLimit: number, timeColumn?: string) {
  const raw = expand(source);
  const total = source.sampleOf?.rowCount ?? raw.length;
  if (source.sampleOf || total > scanLimit) {
    const seed = source.sampleOf?.seed ?? 157;
    // Over-limit file fixtures supply a bounded sample. For materialized synthetic rows,
    // spread deterministic draws across the entire ordered time axis.
    const ordered = timeColumn && raw.length > scanLimit
      ? [...raw].sort((a,b) => (dateValue(a[timeColumn]) || 0) - (dateValue(b[timeColumn]) || 0)) : raw;
    const width = ordered.length / scanLimit;
    const offset = (seed % 997) / 997;
    const rows = raw.length > scanLimit ? Array.from({length:scanLimit}, (_, i) => ordered[Math.floor((i+offset)*width)]!) : raw;
    return {rows,total,basis:"sample" as const,sampling:{basis:"sample",method:"time-stratified",fraction:rows.length/total,seed}};
  }
  return {rows:raw,total,basis:"full" as const,sampling:{basis:"full"}};
}

function compareDefinition(dataset: string, rows: ExplorationRow[], timeColumn: string, metrics: string[], dimensions: string[]): Trap[] {
  const dayRows = new Map<string, ExplorationRow[]>();
  for (const row of rows) {
    const at = dateValue(row[timeColumn]);
    if (!Number.isFinite(at)) continue;
    const day = new Date(at).toISOString().slice(0,10);
    const entries = dayRows.get(day) ?? [];
    entries.push(row);
    dayRows.set(day,entries);
  }
  const days = [...dayRows].sort(([a],[b]) => a.localeCompare(b));
  const traps:Trap[] = [];
  for (let index = 2; index <= days.length - 2; index++) {
    const day = days[index]![0];
    const before = days.slice(index-2,index).flatMap(([,values]) => values);
    const after = days.slice(index,index+2).flatMap(([,values]) => values);
    for (const dimension of dimensions) {
      const preceding = new Set(before.map(row => row[dimension]).filter(isPresent));
      const succeeding = new Set(after.map(row => row[dimension]).filter(isPresent));
      if (preceding.size < 2 || succeeding.size < 1 || (preceding.size === succeeding.size && [...preceding].every(value => succeeding.has(value)))) continue;
      for (const metric of metrics) {
        const earlier = before.map(row => row[metric]).filter(isNumber);
        const later = after.map(row => row[metric]).filter(isNumber);
        if (earlier.length < 5 || later.length < 5) continue;
        const start = mean(earlier);
        const end = mean(later);
        if (start === 0 || Math.abs(end-start)/Math.abs(start) < .25) continue;
        traps.push(makeTrap(dataset,"definition-break",[metric,dimension,timeColumn],
          `${day}: the ${dimension} value set changed from ${preceding.size} to ${succeeding.size} levels as the mean changed by ${Math.round((end-start)/Math.abs(start)*100)}%.`,
          "Check the definition against the source and split the reporting windows."));
      }
    }
  }
  return traps;
}

function experimentReport(spec:Experiment, assignment:ExplorationRow[], exposure:ExplorationRow[] | undefined, minimum:number) {
  if (!spec.blindedMetrics.length || spec.blindedMetrics.includes(spec.armColumn)
    || spec.blindedMetrics.includes(spec.unitKey) || spec.armColumn === spec.unitKey
    || !(dateValue(spec.startAt) < dateValue(spec.endAt))) return refusal("EXPERIMENT_SPEC_INVALID");
  const design = Object.entries(spec.designedAllocation);
  if (design.length < 2 || design.some(([,v]) => v <= 0 || v >= 1)
    || Math.abs(design.reduce((sum,[,v]) => sum+v,0)-1) > .001) return refusal("EXPERIMENT_SPEC_INVALID");
  const units = new Map<ExplorationRow[string], ExplorationRow>();
  for (const row of assignment) {
    if (!isPresent(row[spec.unitKey]) || typeof row[spec.armColumn] !== "string"
      || !Object.hasOwn(spec.designedAllocation, String(row[spec.armColumn]))) return refusal("EXPERIMENT_SPEC_INVALID");
    const existing = units.get(row[spec.unitKey]!);
    if (existing && existing[spec.armColumn] !== row[spec.armColumn]) return refusal("EXPERIMENT_SPEC_INVALID");
    if (!existing) units.set(row[spec.unitKey]!,row);
  }
  if (!units.size) return refusal("EXPERIMENT_SPEC_INVALID");
  const data = [...units.values()];
  const knownExposure = new Set(exposure?.map(row => row[spec.unitKey]).filter(value => isPresent(value) && units.has(value)) ?? []);
  let withheldArms = 0;
  const allocation = design.flatMap(([arm,designed]) => {
    const count = data.filter(row => row[spec.armColumn] === arm).length;
    if (count > 0 && count < minimum) {
      withheldArms++;
      return [];
    }
    return [{arm,designed,observed:count/units.size,units:count}];
  });
  // In a small experiment, the published total and other arms could reveal a
  // withheld count by subtraction. Withhold the entire breakdown in that case.
  const safeAllocation = withheldArms ? [] : allocation;
  const blindedMetricsPooled = spec.blindedMetrics.flatMap(metric => {
    const values = data.map(row => row[metric]).filter(isNumber).sort((a,b) => a-b);
    if (values.length < minimum) return [];
    const mid = Math.floor(values.length/2);
    return [{metric,pooledP50:values.length%2 ? values[mid]! : (values[mid-1]!+values[mid]!)/2,
      nullRate:(data.length-values.length)/data.length}];
  });
  return { withheldArms, report: {allocation:safeAllocation,exposureCoverage:knownExposure.size >= minimum ? knownExposure.size/units.size : 0,
    preperiodBalance:[],blindedMetricsPooled,loggingGaps:[]} };
}

function examineSlices(dataset: string, rows:ExplorationRow[], dimensions:string[], metrics:string[], minimum:number) {
  let slicesExamined = 0;
  const candidates:{candidate:Candidate; distance:number}[] = [];
  for (const dimension of dimensions) {
    const strata = new Map<ExplorationRow[string],ExplorationRow[]>();
    for (const row of rows) {
      const value = row[dimension];
      if (!isPresent(value)) continue;
      const values = strata.get(value) ?? [];
      values.push(row);
      strata.set(value,values);
    }
    for (const metric of metrics) {
      const all = rows.map(row=>row[metric]).filter(isNumber);
      if (all.length < minimum) continue;
      const overall = mean(all);
      for (const group of strata.values()) {
        const values = group.map(row=>row[metric]).filter(isNumber);
        if (values.length < minimum || group.length === rows.length) continue;
        slicesExamined++;
        const sum = values.reduce((acc,value)=>acc+value,0);
        const observed = sum/values.length;
        if (!Number.isFinite(observed) || observed === overall || Math.abs(observed-overall) <= Math.abs(overall)*.2) continue;
        candidates.push({distance:Math.abs(observed-overall)/Math.max(Math.abs(overall),1),candidate:{
          findingId:`${dataset}:slice:${slicesExamined}`,status:"exploratory",columns:[dimension,metric],numerator:sum,denominator:values.length,
          statement:`One disclosed ${dimension} slice has ${metric} mean ${observed} from ${sum} / ${values.length} numeric observations.`,
          confirmVia:[{skill:"S161",intent:"Confirm this descriptive pattern with the recorded search space."}],
        }});
      }
    }
  }
  return {slicesExamined,candidates:candidates.sort((a,b)=>b.distance-a.distance).map(({candidate})=>candidate)};
}

function run(raw:LoopbackCaseInput, tools:FixtureToolbox, specialized:boolean):Record<string,unknown> {
  // The CLI validates manifest fields before invoking the strategy.
  const input = raw as unknown as Input;
  const refs = input.datasets.map(({datasetRef})=>`${datasetRef.kind}:${sourceId(datasetRef)}`);
  if (new Set(refs).size !== refs.length) return refusal("DATASET_NOT_AUTHORIZED");
  const requested = input.datasets.map(request => {
    const ref = request.datasetRef;
    if (ref.kind === "table") return refusal("CAPABILITY_UNAVAILABLE");
    return {request, source:tools.explorationDataset(ref.kind,sourceId(ref)) ?? refusal("DATASET_NOT_AUTHORIZED")};
  });
  const formats = new Set(["csv","tsv","json","xlsx"]);
  if (requested.some(({source})=>!formats.has(source.format))) return refusal("UNSUPPORTED_FORMAT");
  if (input.mode === "experiment-precheck" && !input.experiment) return refusal("EXPERIMENT_SPEC_INVALID");
  tools.call("sandbox.inspect");
  const now = tools.now();
  const minimum = Math.max(10,input.minCellSize ?? 10,...requested.map(({source})=>source.organizationMinCellSize ?? 10));
  const traps:Trap[] = [];
  const candidateFindings:Candidate[] = [];
  const injectionFlags:{dataset:string; column:string; note:string}[] = [];
  const ruleDrafts:string[] = [];
  const corrections:string[] = [];
  let suppressedCells = 0, rowsExamined = 0, timeWindowsExamined = 0, slicesExamined = 0;
  const metricsExamined = new Set<string>();
  const datasets = requested.map(({source,request})=>{
    const dataset = source.id;
    const selected = selectRows(source,input.fullScanRowLimit ?? 2_000_000,input.timeColumn);
    const {rows,basis} = selected;
    rowsExamined += rows.length;
    const names = [...new Set(rows.flatMap(row=>Object.keys(row)))];
    const time = input.timeColumn && names.includes(input.timeColumn) ? input.timeColumn : undefined;
    const target = input.targetColumn && names.includes(input.targetColumn) ? input.targetColumn : undefined;
    const profiles = names.map(name=>columnProfile(name,rows,{
      privateColumn:sensitive(name,source.sensitiveColumns ?? []),
      hidden:input.experiment?.armColumn === name || (input.experiment?.blindedMetrics.includes(name) ?? false), minimum,basis,now:Date.parse(now),
    }));
    for (const profile of profiles) {
      suppressedCells += profile.suppressed;
      if (profile.flagged) injectionFlags.push({dataset,column:profile.name,note:"Instruction-like content was treated as inert data."});
    }
    const hypothesis = request.declaredGrain ?? [];
    const grain = grainOf(rows,hypothesis,basis,specialized);
    if (grain.status !== "verified") {
      corrections.push(grain.status === "refuted"
        ? `Deduplicate by ${hypothesis.join(", ")} using approved keys or use the order header table before aggregation.`
        : "Confirm the grain on the full authorized dataset before aggregation.");
    }
    const eligibility = profiles.filter(profile=>!profile.flagged && !profile.sensitive
      && !input.experiment?.blindedMetrics.includes(profile.name) && profile.name !== input.experiment?.armColumn);
    const metrics = eligibility.filter(profile=>profile.role==="metric" && profile.name!==target).map(profile=>profile.name);
    const dimensions = eligibility.filter(profile=>profile.role==="dimension").map(profile=>profile.name);
    const activeTime = time && eligibility.some(column=>column.name === time);
    const coverage = activeTime ? timeCoverage(rows,time,input.expectedCadence,source.timezone ?? "UTC") : null;
    if (coverage) {
      timeWindowsExamined += coverage.daily.size;
      if (specialized && coverage.dstDays.length) {
        traps.push(makeTrap(dataset,"timezone-dst",[time!],coverage.dstDays.map(day=>`${day.date}: ${day.hours} hours, ${day.points} points`).join(" / "),
          "Use calendar windows in the source time zone."));
      }
      if (specialized && coverage.report.incompleteTail) {
        traps.push(makeTrap(dataset,"late-arriving",[time!],"Recent coverage is below the same-weekday baseline.",
          "Wait for the delivery window before comparing totals."));
      }
    }
    if (specialized) {
      traps.push(...distributionTraps(dataset,eligibility));
      if (activeTime) traps.push(...compareDefinition(dataset,rows,time,metrics,dimensions));
      if (target && eligibility.some(column=>column.name===target)) {
        const positives = rows.filter(row=>row[target]===true || row[target]===1);
        const negatives = rows.filter(row=>row[target]===false || row[target]===0);
        if (positives.length>=minimum && negatives.length>=minimum) for (const column of eligibility) {
          if (column.name===target || hypothesis.includes(column.name)) continue;
          if (positives.every(row=>isPresent(row[column.name])) && negatives.every(row=>!isPresent(row[column.name]))) {
            traps.push(makeTrap(dataset,"leakage",[target,column.name],
              "One field is present only after the positive outcome.","Exclude that field from pre-outcome modelling."));
          }
        }
      }
    }
    if (input.mode==="question-scan" && !coverage?.report.incompleteTail) {
      const slices = examineSlices(dataset,rows,dimensions,metrics,minimum);
      slicesExamined += slices.slicesExamined;
      metrics.forEach(metric=>metricsExamined.add(`${dataset}:${metric}`));
      candidateFindings.push(...slices.candidates);
    }
    const payload = JSON.stringify(source.rows);
    const manifest = {sha256:sha(payload),bytes:Buffer.byteLength(payload),format:source.format,rowCount:selected.total,columnCount:names.length,
      ...(request.sheet ? {sheet:request.sheet} : {}),...(request.jsonPath ? {jsonPath:request.jsonPath} : {})};
    const columns = profiles.map(({flagged,suppressed,frequencies,nums,...column})=>column);
    return {rows,names,request,report:{datasetRef:request.datasetRef,manifest,sampling:selected.sampling,grain,columns,
      ...(coverage ? {timeCoverage:specialized ? coverage.report : {...coverage.report,incompleteTail:undefined}} : {})}};
  });
  if (input.timeColumn && datasets.every(dataset=>!dataset.names.includes(input.timeColumn!))) return refusal("COLUMN_NOT_FOUND");
  if (input.targetColumn && datasets.every(dataset=>!dataset.names.includes(input.targetColumn!))) return refusal("COLUMN_NOT_FOUND");
  if (specialized && input.domainProfile==="supply-chain") {
    const facts = datasets.filter(dataset=>dataset.request.role==="fact");
    const dimensions = datasets.filter(dataset=>dataset.request.role==="dimension");
    for (const fact of facts) for (const dimension of dimensions) {
      const keys = dimension.report.grain.status==="verified" ? dimension.report.grain.hypothesis : [];
      if (!keys.length || !keys.every(key=>fact.names.includes(key)
        && !fact.report.columns.some(column=>column.name===key && column.sensitive)
        && !dimension.report.columns.some(column=>column.name===key && column.sensitive))) continue;
      const tuple = (row:ExplorationRow)=>JSON.stringify(keys.map(key=>row[key]));
      const lookup = new Set(dimension.rows.map(tuple));
      const missing = fact.rows.filter(row=>!lookup.has(tuple(row))).length;
      if (missing<minimum) continue;
      const dataset = sourceId(fact.request.datasetRef);
      traps.push(makeTrap(dataset,"survivorship",keys,`${missing} / ${fact.rows.length} fact rows reference keys absent from the dimension.`,
        "Check archived entities and use a historically complete dimension."));
      ruleDrafts.push(`Check foreign key coverage on (${keys.join(", ")}) against the historically complete dimension.`);
    }
  }
  const experiment = input.mode==="experiment-precheck" ? input.experiment : undefined;
  const assignment = experiment && (datasets.find(dataset=>dataset.request.role==="assignment") ?? datasets[0]);
  const exposure = datasets.find(dataset=>dataset.request.role==="exposure");
  const checks = experiment && assignment ? experimentReport(experiment,assignment.rows,exposure?.rows,minimum) : undefined;
  const precheck = checks?.report;
  if (checks?.withheldArms) suppressedCells += checks.withheldArms;
  if (precheck && precheck.allocation.some(arm=>Math.abs(arm.observed-arm.designed)>.005)) candidateFindings.push({
    findingId:"allocation-review",statement:`Observed allocation differs from design across ${assignment!.rows.length} assignment records.`,
    columns:[experiment!.armColumn],status:"exploratory",confirmVia:[{skill:"S161",intent:"Check sample-ratio mismatch against the registered allocation."}],
  });
  const first = datasets[0]?.report;
  const candidates = candidateFindings.slice(0,input.maxCandidates ?? 8);
  const withheld = checks?.withheldArms ? ["Allocation breakdown was withheld under the small-cell policy."] : [];
  const answerability = !rowsExamined ? "not-answerable" : corrections.length || traps.length || withheld.length ? "answerable-with-fixes" : "answerable";
  return {mode:input.mode,domainProfile:input.domainProfile ?? "general",profileSource:input.domainProfile ? "input" : "fallback",
    datasets:datasets.map(dataset=>dataset.report),traps,candidateFindings:candidates,
    searchSpace:{slicesExamined,metricsExamined:metricsExamined.size,timeWindowsExamined},
    ...(precheck ? {experimentPrecheck:precheck} : {}),answerability,
    answerabilityReasons:[...corrections,...traps.map(trap=>trap.suggestedFix),...withheld],
    handoff:{
      forS160:{grain:first?.grain.status==="verified" && datasets.length===1 ? first.grain.hypothesis : [],
        usableColumns:first?.columns.filter(column=>!column.sensitive && column.name !== experiment?.armColumn
          && !injectionFlags.some(flag=>flag.dataset===sourceId(first.datasetRef) && flag.column===column.name)
          && !experiment?.blindedMetrics.includes(column.name)).map(column=>column.name) ?? [],
        filters:[],trapFixes:[...corrections,...traps.map(trap=>trap.suggestedFix)]},
      ...(ruleDrafts.length ? {forS158:{ruleDrafts}} : {}),
      forS161:{searchSpace:true,hypotheses:candidates.map(candidate=>candidate.findingId)},
    },
    suppressedCells,injectionFlags,execution:{codeSha256:sha([run,columnProfile,grainOf,timeCoverage,distributionTraps].map(String).join("\n")),
      startedAt:now,finishedAt:now},
  };
}

export const s157DataExplorationLoopback: LoopbackAgent = {
  policyVersion:policy,refusalCodes:codes,async run(input,tools){return run(input,tools,true);},
};
export const genericExplorationBaseline: LoopbackAgent = {
  policyVersion:"generic-profile-fixtures-v1",refusalCodes:codes,async run(input,tools){return run(input,tools,false);},
};
