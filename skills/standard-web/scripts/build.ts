import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {sha256,verifySkillStarterPack} from '../../../apps/api/src/domain/skill/starter-pack';
import {parseSkillFrontmatter} from '../../../apps/api/src/domain/skill/skill-frontmatter';
const root=resolve(import.meta.dirname,'..');
const collect=(directory:string,paths:string[])=>paths.map(path=>{const bytes=readFileSync(resolve(root,directory,path));return {path,mediaType:path==='LICENSE'?'text/plain':'text/markdown',digest:sha256(bytes),contentBase64:bytes.toString('base64')};});
// stable_name / version / capability_id 的唯一来源是 SKILL.md frontmatter（issue #3154）；
// 这里只留构建侧独有的事实：显示名、文件清单与上游 commit。
const meta=(directory:string)=>parseSkillFrontmatter(readFileSync(resolve(root,directory,'SKILL.md'),'utf8'),directory);
const research=meta('web-research'),artifact=meta('web-artifact'),freeSearch=meta('free-web-search');
const skills=[
 {stableName:research.stableName,name:'联网研究',semanticVersion:research.semanticVersion,manifest:{capabilityId:research.capabilityId,upstreamCommit:'07d2952d346d81d06bd181db8c560a77f2b51bc8'},files:collect('web-research',['SKILL.md','references/evidence-ledger.md','references/upstream.md','LICENSE'])},
 {stableName:artifact.stableName,name:'交互式网页产物',semanticVersion:artifact.semanticVersion,manifest:{capabilityId:artifact.capabilityId,upstreamCommit:'41bbe19d1a1a7eaab5e7bb9050a417e5c6cffc8f'},files:collect('web-artifact',['SKILL.md','references/acceptance.md','references/upstream.md','LICENSE'])},
 {stableName:freeSearch.stableName,name:'免费多引擎搜索',semanticVersion:freeSearch.semanticVersion,manifest:{capabilityId:freeSearch.capabilityId},files:collect('free-web-search',['SKILL.md','LICENSE'])},
];
const unsigned={schemaVersion:1,packId:'standard-web',packVersion:'1.1.4',skills};
const pack={...unsigned,packDigest:sha256(JSON.stringify(unsigned))};verifySkillStarterPack(pack,{packId:'standard-web',packVersion:'1.1.4'});
writeFileSync(resolve(root,'../starter-packs/standard-web/1.1.4.json'),JSON.stringify(pack,null,2)+'\n');
