/** Explicit isolated browser composition root. Never imported by production bootstrap. */
import type dns from 'node:dns';
import {PgDatabase} from '../src/infrastructure/db/pg-database';
import {appConfig} from '../src/infrastructure/db/pg-config';
import {PgIdentityRepository} from '../src/infrastructure/identity/pg-identity-repository';
import {createPgMcpToolStore} from '../src/infrastructure/mcp/pg-mcp-tool-store';
import {createPgMcpServerStore} from '../src/infrastructure/mcp/pg-mcp-server-store';
import {createHttpMcpGateway} from '../src/infrastructure/mcp/http-mcp-gateway';
import {discoverRemoteMcpTools} from '../src/application/mcp/discover-remote-server';
import {seedSyntheticCrmAccounts,startSyntheticCrmHttpServer} from '../tests/mcp/support/synthetic-crm-http-server';
import {testTlsMaterial} from '../tests/support/tls';
if(!process.env.WORKSPACEX_ISOLATION_ID||!/^wsx_/.test(process.env.WORKSPACEX_DB??'')||process.env.PGHOST!=='127.0.0.1')throw Error('isolated_browser_fixture_required');
const orgId=process.env.SYNTHETIC_BINDING_ORG,actorId=process.env.SYNTHETIC_BINDING_REGISTRAR;
if(!orgId||!actorId||!orgId.startsWith('org-fullstack-'))throw Error('synthetic_identity_required');
const db=new PgDatabase(appConfig());
await seedSyntheticCrmAccounts([{orgId,workspaceId:'binding',accountRef:'atlas',name:'Synthetic binding Atlas',version:1}]);
const server=await startSyntheticCrmHttpServer(db,{orgId,workspaceId:'binding'});
const lookup=((_h:string,o:{all?:boolean},cb:Function)=>o?.all?cb(null,[{address:'127.0.0.1',family:4}]):cb(null,'127.0.0.1',4)) as unknown as typeof dns.lookup;
try{
 const result=await discoverRemoteMcpTools({identities:new PgIdentityRepository(db),store:createPgMcpToolStore(db,orgId),servers:createPgMcpServerStore(db),credentialCipher:{algorithm:'test-no-credential',keyId:'none',encrypt:()=>{throw Error('credentials_not_supported_in_synthetic_fixture');}},credential:null,localOnlyOrg:false,gateway:createHttpMcpGateway({credential:null,policy:{localOnlyOrg:false},extraTrustedCa:testTlsMaterial().cert,seams:{lookup,checkAddress:()=>{}}})},{orgId,actorId,serverId:'mcp-crm-readonly',endpoint:server.url});
 process.stdout.write('binding-fixture-ready:'+JSON.stringify({serverId:'mcp-crm-readonly',endpoint:server.url,result})+'\n');
}catch(error){await server.close();await db.close();throw error;}
for(const signal of ['SIGTERM','SIGINT'] as const)process.once(signal,()=>{void server.close().then(()=>db.close()).finally(()=>process.exit(0));});
