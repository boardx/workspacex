"""Derived read-only dependency view of canonical backlog evidence, never a second tracker."""
from pathlib import Path
import csv,json,re,hashlib,sys
root=Path(__file__).resolve().parents[4]
base_path=root/'docs/testing/work-stack-effects-2026-10-01/roles/baseline.generated.json'
inv_path=root/'docs/testing/work-stack-effects-2026-10-01/skills-all/inventory.csv'
wf_path=root/'requirements/work-stack-v2/WORKFLOW-SKILL-MATRIX.md'
base=json.loads(base_path.read_text());inventory_rows=list(csv.DictReader(inv_path.open()));inventory={r['stable_id']:r for r in inventory_rows}
assert len(inventory_rows)==200 and len(inventory)==200,'inventory must have 200 distinct IDs'
workflows={}
for line in wf_path.read_text().splitlines():
 cells=[c.strip() for c in line.strip('|').split('|')]
 if cells and re.fullmatch(r'W\d{3}',cells[0]):
  assert cells[0]not in workflows,'duplicate workflow matrix ID'
  workflows[cells[0]]=re.findall(r'S\d{3}',cells[-1])
rows=[];impact={}
for role in base['roles']:
 dep=role['dependencies'];direct=set(dep['skillIds']);workflow_sets={w:workflows.get(w,[]) for w in dep['workflowIds']};all_ids=sorted(direct|{s for ids in workflow_sets.values() for s in ids})
 for skill in all_ids:impact.setdefault(skill,[]).append(role['engineeringId'])
 def skill_row(skill):
  inv=inventory.get(skill,{})
  return {'id':skill,'aggregateInventoryStatus':inv.get('status','NO_RECORD'),'exactVersionQualification':'NOT_ESTABLISHED_BY_AGGREGATE_STATUS','requiredRuntimeCapabilities':inv.get('required_runtime_dependencies','').split(';') if inv.get('required_runtime_dependencies') else [],'executionEvidence':inv.get('execution_evidence','NO_RECORD'),'realModelQuality':inv.get('real_model_quality','NO_RECORD'),'candidateCoordinates':inv.get('starter_coordinates','').split(';') if inv.get('starter_coordinates') else [],'evidencePaths':inv.get('evidence_paths','').split(';') if inv.get('evidence_paths') else [],'blockers':inv.get('blocking_reasons','').split(';') if inv.get('blocking_reasons') else []}
 rows.append({'roleId':role['engineeringId'],'originalId':role['originalId'],'name':role['name'],'sourceState':role['sourceState'],'mappingStatus':dep['mappingStatus'],'requiredRoleChecks':(role['legacyAcceptanceCsv'] or {}).get('required_checks','NO_FORMAL_CHECKLIST_IN_SOURCE'),'directSkillIds':sorted(direct),'workflowDependencySets':[{'workflowId':w,'skillIds':ids,'nonPassInventoryCount':sum(inventory.get(s,{}).get('status')!='PASS' for s in ids)}for w,ids in workflow_sets.items()],'knownMinimumDependencyUnion':all_ids,'exactDirectSourceCoordinates':dep['exactSourceCoordinates'],'declaredRuntimeDefinitions':dep['declaredRuntimeDefinitions'],'skillRecords':[skill_row(s) for s in all_ids],'formalRoleStatus':role['fullRoleAcceptance'],'roleBlockers':role['blockers'],'missingWorkflowMappings':[w for w in dep['workflowIds']if w not in workflows],'unknownFormalDependencyMapping':not bool(all_ids)or any(w not in workflows for w in dep['workflowIds'])})
result={'authority':'Derived view referenced by canonical BACKLOG.md; never edit statuses here. Declared workflow sets are alternatives/coverage requirements, NOT sufficient role acceptance. Inventory status is not exact-version qualification.','sources':{str(p.relative_to(root)):hashlib.sha256(p.read_bytes()).hexdigest() for p in [base_path,inv_path,wf_path]},'denominators':{'roles':64,'skills':200,'mappedRoleDependencyRows':sum(not r['unknownFormalDependencyMapping']for r in rows),'unknownRoleDependencyRows':sum(r['unknownFormalDependencyMapping']for r in rows)},'impactRanking':[{'skillId':s,'affectedOriginalRoles':ids,'count':len(ids),'aggregateInventoryStatus':inventory[s]['status']}for s,ids in sorted(impact.items(),key=lambda x:(-len(x[1]),x[0]))],'roles':rows}
assert len(rows)==64 and len({r['roleId']for r in rows})==64 and len(inventory)==200
out=base_path.with_name('gate-dependencies.generated.json');text=json.dumps(result,ensure_ascii=False,indent=2)+'\n'
if '--check' in sys.argv:
 if not out.exists()or out.read_text()!=text:raise SystemExit('dependency view stale')
else:out.write_text(text)
print(json.dumps({'denominators':result['denominators'],'topImpact':result['impactRanking'][:5]},ensure_ascii=False))
