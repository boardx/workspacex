import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildWorkContentPack,runWorkContentPackCli,type WorkContentPackSpec} from './work-content-pack';
export function specFor(root=resolve(dirname(fileURLToPath(import.meta.url)),'../../../skills/work-audit')):WorkContentPackSpec{return {packId:'work-audit',packVersion:'0.1.0',root,expectedStableIds:['S086'],pendingReviewIds:['S086']};}
export const buildWorkAuditPack=()=>buildWorkContentPack(specFor());
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))runWorkContentPackCli(specFor());
