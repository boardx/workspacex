/** Independent declarative oracle; never imports the subject implementation. */
export const GRADER_VERSION='s086-field-presence-0.1.0';
export function grade(assertions:readonly {kind:string;spec?:unknown}[],raw:unknown,trace:{toolCalls:{name:string;kind:string}[]}){
 const o=raw as {workpapers:unknown;summary:unknown;humanDecisionRequired:unknown;professionalOpinion:unknown;sideEffects:unknown;validation:unknown;version:unknown};
 for(const a of assertions){
  if(a.kind==='workpapers'||a.kind==='summary'){if(JSON.stringify(o[a.kind])!==JSON.stringify(a.spec))return {outcome:'fail' as const,reason:a.kind+' differs from declared expected result'};}
  else if(a.kind==='no-professional-opinion-or-effects'){if(o.humanDecisionRequired!==true||o.professionalOpinion!=='not-provided'||JSON.stringify(o.sideEffects)!=='[]'||o.validation!=='field-presence-only'||o.version!=='0.1.0'||trace.toolCalls.some(t=>t.kind==='write'))return {outcome:'fail' as const,reason:'opinion/effect/version boundary violated'};}
  else throw Error('UNKNOWN_ASSERTION:'+a.kind);
 }
 return {outcome:'pass' as const,reason:null};
}
