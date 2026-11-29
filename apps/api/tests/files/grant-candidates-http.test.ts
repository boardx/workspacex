import {randomUUID,createHash} from 'node:crypto';

import {readFileSync} from 'node:fs';

import {beforeAll,afterAll,expect,it} from 'vitest';

import * as C from '@repo/contracts/grant-candidates';

import {ensureDatabase,migrateOnce,seedOrg,addOrgMember,addProjectMember,asApp,resetOrgs} from '../support/db';

import {OBJECT_STORE,type ObjectStore} from '../../src/application/artifact/ports';

const org='governance-'+randomUUID(),project='p-'+org,other='other-'+randomUUID(),otherProject='p-'+other;

let app:Awaited<ReturnType<typeof import('../../src/main')['createApp']>>,base:string;

const headers=(actor='member')=>({'content-type':'application/json','x-kernel-test-principal':`${actor}:${org}`});

const grant=()=>({roleRef:'D062' as const,projectId:project,sourceProjectId:project,executorVersion:C.executor.version,executorDigest:C.executor.sourceDigest,syntheticOnly:true as const,programRef:'synthetic-program',startDate:'2026-11-01',deadline:'2026-11-15',requirements:['registered','matchFunding'],applicant:{registered:true,matchFunding:null as boolean|null},milestones:[{id:'prepare',days:10,dependsOn:[] as string[]},{id:'submit',days:10,dependsOn:['prepare']}]});

const create=(body:unknown=grant(),actor='member')=>fetch(`${base}/projects/${project}/grant-candidates/runs`,{method:'POST',headers:headers(actor),body:JSON.stringify(body)});

const read=(version:string,actor='member',pid=project)=>fetch(`${base}/projects/${pid}/grant-candidates/runs/${version}`,{headers:headers(actor)});

async function facts(){return asApp(org,async c=>({artifacts:(await c.query('SELECT id FROM artifacts WHERE org_id=$1',[org])).rows,audits:(await c.query("SELECT actor_id,detail FROM provenance_events WHERE org_id=$1 AND detail->>'action'='grant-candidate-computed' ORDER BY at",[org])).rows}));
}
beforeAll(async()=>{await ensureDatabase();
await migrateOnce();
await seedOrg({orgId:org,projectId:project});
await seedOrg({orgId:other,projectId:otherProject});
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


it('D062 exact kernel adapter and lock coordinates match source bytes',()=>{for(const [p,h] of [['src/domain/work-content/policy-program-drafts.ts',C.executor.sourceDigest],['src/infrastructure/work-content/pg-grant-candidates.ts',C.executor.adapterDigest],['../../pnpm-lock.yaml',C.executor.dependencyLockDigest]])expect(createHash('sha256').update(readFileSync(p!)).digest('hex')).toBe(h);
});

it('D062 distinguishes missing evidence, positive declarations and explicit false, with native immutable receipts',async()=>{const r=await create();
expect(r.status,await r.clone().text()).toBe(200);
const first=C.Receipt.parse(await r.json());
expect(first.run.markdown).toContain('undetermined');
expect(first.run.markdown).toContain('evidence_missing');
expect(first.run.markdown).toContain('2026-11-21 | 是');
const corrected=grant();
corrected.applicant.matchFunding=true;
corrected.deadline='2026-12-15';
const second=C.Receipt.parse(await(await create(corrected)).json());
expect(second.run.markdown).toContain('declared_conditions_met');
expect(second.run.markdown).toContain('2026-11-21 | 否');
const refused=grant();
refused.applicant.registered=false;
const third=C.Receipt.parse(await(await create(refused)).json());
expect(third.run.markdown).toContain('declared_ineligible');
expect(third.run.markdown).toContain('evidence_missing');
expect(new Set([first,second,third].map(x=>x.run.markdownDigest)).size).toBe(3);
expect(await(await read(first.versionId)).json()).toEqual(first);
expect((await facts()).audits).toHaveLength(3);
});

it('D062 malformed dates cycles unknown dependencies duplicate milestones and nonboolean declarations fail without writes',async()=>{const before=await facts();
for(const body of [{...grant(),startDate:'2026-02-30'},{...grant(),milestones:[{id:'prepare',days:1,dependsOn:['submit']},{id:'submit',days:1,dependsOn:['prepare']}]},{...grant(),milestones:[{id:'prepare',days:1,dependsOn:['missing']}]},{...grant(),requirements:['registered','registered']},{...grant(),applicant:{registered:'approved'}}])expect((await create(body)).status).toBe(400);
expect(await facts()).toEqual(before);
});

it('D062 role/version and project boundaries retain current Files authorization',async()=>{const first=C.Receipt.parse(await(await create()).json()),before=await facts();
for(const actor of ['observer','admin']){expect((await create(grant(),actor)).status).toBe(403);
expect((await read(first.versionId,actor)).status).toBe(403);
}expect((await create({...grant(),sourceProjectId:otherProject})).status).toBe(403);
expect((await read(first.versionId,'member',otherProject)).status).toBe(403);
expect((await create({...grant(),roleRef:'D061'})).status).toBe(400);
expect((await create({...grant(),executorVersion:'99.0.0'})).status).toBe(400);
expect(await facts()).toEqual(before);
});

it('D062 copied genuine JSON without server execution audit stays 404',async()=>{const {materializeArtifact}=await import('../../src/application/artifact/materialize-artifact');
const {PgArtifactRepository}=await import('../../src/infrastructure/artifact/pg-artifact-repository');
const {PgDatabase}=await import('../../src/infrastructure/db/pg-database');
const {appConfig}=await import('../../src/infrastructure/db/pg-config');
const {toOrgId}=await import('../../src/domain/org-id');
const genuine=C.Receipt.parse(await(await create()).json()),db=new PgDatabase(appConfig());
try{const copy=await materializeArtifact({store:app.get<ObjectStore>(OBJECT_STORE),repo:new PgArtifactRepository(db),ids:{next:()=>randomUUID()}},{orgId:toOrgId(org),projectId:project,source:'prototype-run',title:'Copied envelope',actorId:'member',parts:{'run.json':Buffer.from(JSON.stringify(genuine.run)+'\n')}});
expect((await read(copy.versionId)).status).toBe(404);
}finally{await db.close();
}});

