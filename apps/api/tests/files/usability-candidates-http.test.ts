import {usabilitySample} from '../support/r24-business-samples';
import {randomUUID,createHash} from 'node:crypto';

import {readFileSync} from 'node:fs';

import {beforeAll,afterAll,expect,it} from 'vitest';

import * as C from '@repo/contracts/usability-candidates';

import {ensureDatabase,migrateOnce,seedOrg,addOrgMember,addProjectMember,asApp,resetOrgs} from '../support/db';

import {OBJECT_STORE,type ObjectStore} from '../../src/application/artifact/ports';

const org='governance-'+randomUUID(),project='p-'+org,other='other-'+randomUUID(),otherProject='p-'+other;

let app:Awaited<ReturnType<typeof import('../../src/main')['createApp']>>,base:string;

const headers=(actor='member')=>({'content-type':'application/json','x-kernel-test-principal':`${actor}:${org}`});

const sample=()=>({...usabilitySample(),roleRef:'D043' as const,projectId:project,sourceProjectId:project,executorVersion:C.executor.version,executorDigest:C.executor.sourceDigest,sources:[{id:'s1',sourceProjectId:project,sourceRef:'synthetic:s1'}]});
const create=(body:unknown=sample(),actor='member')=>fetch(`${base}/projects/${project}/usability-candidates/runs`,{method:'POST',headers:headers(actor),body:JSON.stringify(body)});

const read=(version:string,actor='member',pid=project)=>fetch(`${base}/projects/${pid}/usability-candidates/runs/${version}`,{headers:headers(actor)});

async function facts(){return asApp(org,async c=>({artifacts:(await c.query('SELECT id FROM artifacts WHERE org_id=$1',[org])).rows,audits:(await c.query("SELECT actor_id,detail FROM provenance_events WHERE org_id=$1 AND detail->>'action'='usability-candidate-computed' ORDER BY at",[org])).rows}));
}
beforeAll(async()=>{await ensureDatabase();
await migrateOnce();
await seedOrg({orgId:org,projectId:project});
await seedOrg({orgId:other,projectId:otherProject});
await addOrgMember(other,'foreign','consultant',null);await addProjectMember(other,otherProject,'foreign','member',null);
for(const [id,role] of [['member','consultant'],['observer','consultant'],['admin','admin']] as const)await addOrgMember(org,id,role,null);
await addProjectMember(org,project,'member','member',null);
await addProjectMember(org,project,'observer','observer',null);
Object.assign(process.env,{KERNEL_ALLOW_TEST_PRINCIPAL:'1',KERNEL_QUIET:'1',KERNEL_AGENT_RUN_AUTOSTART:'0'});
app=await(await import('../../src/main')).createApp();
await app.listen(0,'127.0.0.1');
base=await app.getUrl();
},180_000);

afterAll(async()=>{await app?.close();
await resetOrgs(org,other);
});


it('D043 exact kernel adapter and lock coordinates match source bytes',()=>{for(const [p,h] of [['src/domain/work-content/usability-observations.ts',C.executor.sourceDigest],['src/infrastructure/work-content/pg-usability-candidates.ts',C.executor.adapterDigest],['../../pnpm-lock.yaml',C.executor.dependencyLockDigest]])expect(createHash('sha256').update(readFileSync(p!)).digest('hex')).toBe(h);
});



it('D043 independent variants persist native artifacts and actual generated audit',async()=>{const response=await create();
expect(response.status,await response.clone().text()).toBe(200);
const first=C.Receipt.parse(await response.json());
expect(first.run.markdown).toContain('| T1 | 2 | 1 | 0 | 0.6667 | 0.6667');
const corrected=sample();
corrected.tasks[0]!.observations[2]!.outcome='success';
const second=C.Receipt.parse(await(await create(corrected)).json());
expect(second.run.markdown).toContain('| T1 | 3 | 0 | 0 | 1 | 1');
const missing=sample();
missing.tasks[0]!.observations[2]!.outcome='unknown';
const third=C.Receipt.parse(await(await create(missing)).json());
expect(third.run.markdown).toContain('| T1 | 2 | 0 | 1 | 1 | 未知');
expect(new Set([first,second,third].map(x=>x.run.markdownDigest)).size).toBe(3);
expect(await(await read(first.versionId)).json()).toEqual(first);
expect((await facts()).audits).toHaveLength(3);
});

it('D043 duplicate or foreign source and external fields fail without writes',async()=>{const before=await facts(),duplicate=sample(),foreign=sample(),invalidBusiness=sample();invalidBusiness.tasks[0]!.observations.push(invalidBusiness.tasks[0]!.observations[0]!);duplicate.sources.push(duplicate.sources[0]!);foreign.sources[0]!.sourceProjectId=otherProject;for(const body of [{...sample(),label:''},invalidBusiness,duplicate,{...sample(),externalUrl:'https://invalid.example'},foreign])expect((await create(body)).status).toBe(body===foreign?403:400);expect(await facts()).toEqual(before);});
it('D043 role/version and project boundaries retain current Files authorization',async()=>{const first=C.Receipt.parse(await(await create()).json()),before=await facts();
for(const actor of ['observer','admin']){expect((await create(sample(),actor)).status).toBe(403);
const denied=await read(first.versionId,actor);expect(denied.status).toBe(403);expect(await denied.json()).toMatchObject({reasonCode:'USABILITY_CANDIDATE_DENIED'});
}expect((await create({...sample(),sourceProjectId:otherProject})).status).toBe(403);
expect((await read(first.versionId,'member',otherProject)).status).toBe(403);
expect((await create({...sample(),roleRef:'D062'})).status).toBe(400);
expect((await create({...sample(),executorVersion:'99.0.0'})).status).toBe(400);
expect(await facts()).toEqual(before);
});

it('D043 copied genuine JSON without server execution audit stays 404',async()=>{const {materializeArtifact}=await import('../../src/application/artifact/materialize-artifact');
const {PgArtifactRepository}=await import('../../src/infrastructure/artifact/pg-artifact-repository');
const {PgDatabase}=await import('../../src/infrastructure/db/pg-database');
const {appConfig}=await import('../../src/infrastructure/db/pg-config');
const {toOrgId}=await import('../../src/domain/org-id');
const genuine=C.Receipt.parse(await(await create()).json()),db=new PgDatabase(appConfig());
try{const copy=await materializeArtifact({store:app.get<ObjectStore>(OBJECT_STORE),repo:new PgArtifactRepository(db),ids:{next:()=>randomUUID()}},{orgId:toOrgId(org),projectId:project,source:'prototype-run',title:'Copied envelope',actorId:'member',parts:{'run.json':Buffer.from(JSON.stringify(genuine.run)+'\n')}});
expect((await read(copy.versionId)).status).toBe(404);
}finally{await db.close();
}});

it('cross-org authorized ordinary member cannot read this usability version',async()=>{const first=C.Receipt.parse(await(await create()).json()),before=await facts();const response=await fetch(`${base}/projects/${project}/usability-candidates/runs/${first.versionId}`,{headers:{'x-kernel-test-principal':`foreign:${other}`}});expect(response.status).toBe(403);expect(await facts()).toEqual(before);});
