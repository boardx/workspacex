/** Isolated test connector: real MCP/HTTPS and real tenant-scoped PG reads.
 * No production wiring, customer data, write tool, or client-selected tenant. */
import https from 'node:https';
import type {AddressInfo} from 'node:net';
import {z} from 'zod';
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type {PgDatabase} from '../../../src/infrastructure/db/pg-database';
import {toOrgId} from '../../../src/domain/org-id';
import {asOwner} from '../../support/db';
import {testTlsMaterial} from '../../support/tls';
export async function seedSyntheticCrmAccounts(rows:readonly {orgId:string;workspaceId:string;accountRef:string;name:string;version:number}[]){
 if(!/^wsx_/.test(process.env.WORKSPACEX_DB??'')||process.env.PGHOST!=='127.0.0.1')throw Error('isolated_fixture_required');
 await asOwner(async c=>{
  await c.query(`CREATE TABLE IF NOT EXISTS test_synthetic_crm_accounts(org_id text NOT NULL,workspace_id text NOT NULL,account_ref text NOT NULL,name text NOT NULL,version integer NOT NULL,PRIMARY KEY(org_id,workspace_id,account_ref));
   ALTER TABLE test_synthetic_crm_accounts ENABLE ROW LEVEL SECURITY;
   ALTER TABLE test_synthetic_crm_accounts FORCE ROW LEVEL SECURITY;
   DROP POLICY IF EXISTS tenant ON test_synthetic_crm_accounts;
   CREATE POLICY tenant ON test_synthetic_crm_accounts USING(org_id=current_setting('app.current_org',true));
   GRANT SELECT ON test_synthetic_crm_accounts TO app_rw`);
  for(const r of rows)await c.query('INSERT INTO test_synthetic_crm_accounts VALUES($1,$2,$3,$4,$5) ON CONFLICT(org_id,workspace_id,account_ref) DO UPDATE SET name=excluded.name,version=excluded.version',[r.orgId,r.workspaceId,r.accountRef,r.name,r.version]);
 });
}
export async function startSyntheticCrmHttpServer(db:PgDatabase,scope:{orgId:string;workspaceId:string}){
 if(!/^wsx_/.test(process.env.WORKSPACEX_DB??''))throw Error('isolated_fixture_required');
 let queries=0;
 const tls=testTlsMaterial();
 const server=https.createServer({cert:tls.cert,key:tls.key},(req,res)=>{
  const mcp=new McpServer({name:'synthetic-crm-readonly',version:'1.0.0'});
  mcp.registerTool('lookup_account',{description:'Read one synthetic account in the server-bound workspace',inputSchema:{accountRef:z.string().min(1).max(80)},outputSchema:{accounts:z.array(z.object({accountRef:z.string(),name:z.string(),version:z.number(),sourceRef:z.string()}))},annotations:{readOnlyHint:true,destructiveHint:false}},async({accountRef})=>{
   queries++;
   const accounts=await db.withTenant(toOrgId(scope.orgId),async c=>(await c.query<{account_ref:string;name:string;version:number}>('SELECT account_ref,name,version FROM test_synthetic_crm_accounts WHERE org_id=$1 AND workspace_id=$2 AND account_ref=$3',[scope.orgId,scope.workspaceId,accountRef])).rows.map(r=>({accountRef:r.account_ref,name:r.name,version:r.version,sourceRef:`synthetic-crm:${scope.workspaceId}/${r.account_ref}@${r.version}`})));
   return {content:[{type:'text',text:JSON.stringify({accounts})}],structuredContent:{accounts}};
  });
  const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined});
  res.on('close',()=>{void transport.close();void mcp.close();});
  void mcp.connect(transport).then(()=>transport.handleRequest(req,res)).catch(()=>{if(!res.headersSent)res.writeHead(500).end();});
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 return {url:`https://allowed.example:${(server.address() as AddressInfo).port}/mcp`,queries:()=>queries,async close(){server.closeAllConnections();await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}};
}
