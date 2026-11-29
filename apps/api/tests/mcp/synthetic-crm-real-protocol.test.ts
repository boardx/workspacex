import {randomUUID} from 'node:crypto';
import {afterAll,beforeAll,expect,it} from 'vitest';
import type dns from 'node:dns';
import {ensureDatabase,migrateOnce,seedOrg,resetOrgs} from '../support/db';
import {PgDatabase} from '../../src/infrastructure/db/pg-database';
import {appConfig} from '../../src/infrastructure/db/pg-config';
import {createHttpMcpGateway} from '../../src/infrastructure/mcp/http-mcp-gateway';
import {createHttpMcpExecution} from '../../src/infrastructure/mcp/http-mcp-execution';
import {runtimeDescriptor} from '../../src/infrastructure/mcp/mcp-execution-descriptor';
import {toContractTool} from '../../src/application/mcp/discover-tools';
import {testTlsMaterial} from '../support/tls';
import {seedSyntheticCrmAccounts,startSyntheticCrmHttpServer} from './support/synthetic-crm-http-server';
const org='crm-a-'+randomUUID(),other='crm-b-'+randomUUID();
let db:PgDatabase,server:Awaited<ReturnType<typeof startSyntheticCrmHttpServer>>;
let tool:ReturnType<typeof toContractTool>;
const lookup=((_h:string,o:{all?:boolean},cb:Function)=>o?.all?cb(null,[{address:'127.0.0.1',family:4}]):cb(null,'127.0.0.1',4)) as unknown as typeof dns.lookup;
const execute=()=>createHttpMcpExecution({extraTrustedCa:testTlsMaterial().cert.toString(),testNetwork:{lookupAddress:'127.0.0.1',allowPrivateAddress:true}});
const frozen=()=>({reviewId:randomUUID(),endpoint:server.url,tool,runtime:runtimeDescriptor(tool),whitelistEntry:{toolFullName:tool.fullName,state:'在授权范围内' as const,elevationDecision:null}});
beforeAll(async()=>{
 await ensureDatabase();await migrateOnce();await seedOrg({orgId:org,projectId:'project-'+org});await seedOrg({orgId:other,projectId:'project-'+other});
 await seedSyntheticCrmAccounts([{orgId:org,workspaceId:'a',accountRef:'atlas',name:'Synthetic Atlas',version:1},{orgId:org,workspaceId:'b',accountRef:'workspace-private',name:'Workspace B secret',version:1},{orgId:other,workspaceId:'a',accountRef:'tenant-private',name:'Tenant B secret',version:1}]);
 db=new PgDatabase(appConfig());server=await startSyntheticCrmHttpServer(db,{orgId:org,workspaceId:'a'});
 const tools=await createHttpMcpGateway({credential:null,policy:{localOnlyOrg:false},extraTrustedCa:testTlsMaterial().cert,seams:{lookup,checkAddress:()=>{}}}).listTools('mcp-crm-readonly',server.url);
 expect(tools.map(t=>t.name)).toEqual(['lookup_account']);tool=toContractTool('mcp-crm-readonly',tools[0]!,'全体成员');expect(tool.sideEffect).toBe('只读');
},180_000);
afterAll(async()=>{await server?.close();await db?.close();await resetOrgs(org,other);});
it('SDK reads actual PG data and immutable source version instead of echoing input',async()=>{
 expect(await execute()(frozen(),{accountRef:'atlas'})).toMatchObject({structuredContent:{accounts:[{accountRef:'atlas',name:'Synthetic Atlas',version:1,sourceRef:'synthetic-crm:a/atlas@1'}]}});
 await seedSyntheticCrmAccounts([{orgId:org,workspaceId:'a',accountRef:'atlas',name:'Synthetic Atlas revised',version:2}]);
 expect(await execute()(frozen(),{accountRef:'atlas'})).toMatchObject({structuredContent:{accounts:[{name:'Synthetic Atlas revised',version:2,sourceRef:'synthetic-crm:a/atlas@2'}]}});
});
it('other workspace and tenant accounts are absent under the fixed server scope',async()=>{
 for(const accountRef of ['workspace-private','tenant-private'])expect(await execute()(frozen(),{accountRef})).toMatchObject({structuredContent:{accounts:[]}});
});
it('write tools and extra scope arguments cannot dispatch a database read',async()=>{
 const before=server.queries();
 await expect(execute()(frozen(),{accountRef:'atlas',orgId:other})).rejects.toThrow();
 const changed=frozen();changed.tool={...tool,fullName:'mcp:crm-readonly.update_account'};changed.runtime=runtimeDescriptor(changed.tool);
 await expect(execute()(changed,{accountRef:'atlas'})).rejects.toThrow();expect(server.queries()).toBe(before);
});
