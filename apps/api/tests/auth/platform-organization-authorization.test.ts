import { afterEach,describe,expect,it,vi } from "vitest";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AI_NATIVE_POLICY_PROVIDERS } from "../../src/application/agent-run/ai-admission-ports";
import { MODEL_CALL_PORT } from "../../src/application/agent-run/ports";
import { AI_USAGE_REPOSITORY } from "../../src/application/auth/ai-usage-ports";
import { CREDENTIAL_REPOSITORY } from "../../src/application/auth/ports";
import { MODEL_POOL_REPOSITORY } from "../../src/application/model/ports";
import { PLATFORM_ADMIN_REPOSITORY } from "../../src/application/system/platform-admin-ports";
import { PLATFORM_ORGANIZATION_REPOSITORY } from "../../src/application/system/platform-organization-ports";
import { PlatformOperatorGuard } from "../../src/interface/guards/platform-operator.guard";
import { PlatformSuperuserGuard } from "../../src/interface/guards/platform-superuser.guard";
import { PlatformOrganizationController, SET_ORGANIZATION_PLAN_SCHEMA } from "../../src/interface/controllers/platform-organization.controller";
import { platformOrganizations as C } from "@repo/contracts";
import { platformOrgCatalogConfig } from "../../src/infrastructure/db/pg-config";

describe("platform organization admission contract",()=>{
 afterEach(()=>{ vi.unstubAllEnvs(); });

 it("all organization management routes allow platform operators without a superuser-only guard",()=>{
  const guards=Reflect.getMetadata(GUARDS_METADATA,PlatformOrganizationController);
  expect(guards).toContain(PlatformOperatorGuard);
  expect(guards).not.toContain(PlatformSuperuserGuard);
  for(const method of ["list","detail","setPlan","aiPolicy","setAiPolicy","aiCandidates","usageSummary","usageCalls"] as const){
   const handler=PlatformOrganizationController.prototype[method];
   expect(Reflect.getMetadata(GUARDS_METADATA,handler) ?? [],method).not.toContain(PlatformSuperuserGuard);
  }
  expect(SET_ORGANIZATION_PLAN_SCHEMA).toBe(C.operations.setPlan.in);
 });

 it.each([
  {userId:"platform-admin", orgId:"unrelated-org", allowed:true},
  {userId:"superuser", orgId:"unrelated-org", allowed:true},
  {userId:"org-admin", orgId:"target-org", allowed:false},
  {userId:"outsider", orgId:"unrelated-org", allowed:false},
 ])("enforces list, detail and plan admission for $userId over HTTP",async({userId,orgId,allowed})=>{
  vi.stubEnv("PLATFORM_SUPERUSER_EMAILS","superuser@example.test");
  const plan={plan:null,version:0,updatedAt:null,updatedBy:null,enforcement:"pending"};
  const organization={orgId:"target-org",kind:"organization",name:"Target",memberCount:orgId==="target-org"?1:0,plan};
  const input={plan:"ordinary",expectedVersion:0,reason:"Set the initial plan"};
  const repo={
   list:vi.fn().mockResolvedValue({organizations:[organization],nextCursor:null}),
   detail:vi.fn().mockResolvedValue({organization,changes:[]}),
   setPlan:vi.fn().mockResolvedValue({...plan,plan:input.plan,version:1,updatedBy:userId}),
  };
  const isPlatformAdmin=vi.fn(async(id:string)=>id==="platform-admin");
  @Module({
   controllers:[PlatformOrganizationController],
   providers:[
    {provide:CREDENTIAL_REPOSITORY,useValue:{findByUserId:async(id:string)=>({email:id+"@example.test"})}},
    {provide:PLATFORM_ADMIN_REPOSITORY,useValue:{isPlatformAdmin}},
    {provide:PLATFORM_ORGANIZATION_REPOSITORY,useValue:repo},
    {provide:AI_USAGE_REPOSITORY,useValue:{}},
    {provide:MODEL_POOL_REPOSITORY,useValue:{}},
    {provide:MODEL_CALL_PORT,useValue:{}},
    {provide:AI_NATIVE_POLICY_PROVIDERS,useValue:[]},
   ],
  })
  class TestModule {}
  const app=await NestFactory.create(TestModule,{logger:false,abortOnError:false});
  // Supply only the authenticated principal. Nest runs the actual platform guard on each request.
  app.use((req:{principal:unknown},_res:unknown,next:()=>void)=>{req.principal={userId,orgId};next();});
  try{
   await app.listen(0,"127.0.0.1");
   const base=await app.getUrl();
   const {listOrganizations,getOrganization,setPlan}=C.operations;
   for(const op of [listOrganizations,getOrganization,setPlan]){
    const response=await fetch(base+op.path.replace(":orgId",organization.orgId),{
     method:op.method,
     ...(op.method==="PATCH"?{headers:{"content-type":"application/json"},body:JSON.stringify(input)}:{}),
    });
    const body=await response.json();
    expect(response.status,op.path).toBe(allowed?200:403);
    if(allowed) expect(op.out.safeParse(body).success,op.path).toBe(true);
    else expect(body).toMatchObject({reasonCode:"NOT_PLATFORM_SUPERUSER"});
   }
   if(userId!=="superuser") expect(isPlatformAdmin).toHaveBeenCalledWith(userId);
   if(allowed){
    expect(repo.list).toHaveBeenCalledWith({search:"",limit:25},userId);
    expect(repo.detail).toHaveBeenCalledWith(organization.orgId,userId);
    expect(repo.setPlan).toHaveBeenCalledWith(organization.orgId,input,userId);
   }else{
    for(const method of Object.values(repo)) expect(method).not.toHaveBeenCalled();
   }
  }finally{await app.close();}
 });
 it("never defaults catalog credentials to app_rw",()=>{
  vi.stubEnv("PLATFORM_ORG_CATALOG_DB_USER",""); vi.stubEnv("PLATFORM_ORG_CATALOG_DB_PASSWORD","");
  expect(platformOrgCatalogConfig()).toBeNull();
  vi.stubEnv("PLATFORM_ORG_CATALOG_DB_USER","app_rw"); vi.stubEnv("PLATFORM_ORG_CATALOG_DB_PASSWORD","test-only");
  expect(platformOrgCatalogConfig).toThrow("catalog credential must be separate");
 });
 it("bounds pagination and requires deliberate versioned plan edits with reason",()=>{
  expect(()=>C.operations.listOrganizations.in.parse({limit:51})).toThrow();
  expect(()=>C.operations.setPlan.in.parse({plan:"enterprise",expectedVersion:0,reason:""})).toThrow();
  expect(C.operations.listOrganizations.in.parse({})).toEqual({search:"",limit:25});
 });
});
