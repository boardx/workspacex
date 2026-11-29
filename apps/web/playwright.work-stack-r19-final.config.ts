import {defineConfig} from '@playwright/test';
import standard from './playwright.work-stack-release-gates.config';
// Final frozen regression: the three standard journeys (D005 remains denial-only),
// both changed candidates and the new actual W029 revocation control. No setup counted.
const seed=process.env.WORK_STACK_BROWSER_BUILD_CACHE_SEED;
const quote=(s:string)=>"'"+s.replaceAll("'", "'\"'\"'")+"'";
// Copy a completed prior compiler cache into this run's newly allocated cache.
// No cache directory or application service is shared; next build and its checks still execute.
const servers=(Array.isArray(standard.webServer)?standard.webServer:[standard.webServer]).filter(s=>s!==undefined).map(server=>seed&&server.command.includes('next build &&')?{...server,command:server.command.replace('next build &&',`cp -a --reflink=auto ${quote(seed+'/.')} .next-work-stack-browser/cache/ && next build &&`)}:server);
export default defineConfig({...standard,webServer:servers,projects:[...standard.projects!,{name:'r19-revenue-final',testMatch:['revenue-candidate-journey.spec.ts'],dependencies:['release-product']},{name:'r19-learning-final',testMatch:['learning-candidate-journey.spec.ts'],dependencies:['r19-revenue-final']},{name:'r19-w029-revocation-final',testMatch:['w029-revocation-journey.spec.ts'],dependencies:['r19-learning-final']}],outputDir:'test-results/work-stack-r19-final',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r19-final-summary.json'}]]});
