import {defineConfig} from '@playwright/test';
import prior from './playwright.work-stack-r28.config';
const names=['release-sales-boundary','release-research','release-product','r21-member-revise','r24-prd-user-revision','r27-canonical'];
export default defineConfig({...prior,projects:[...names.map((name,i)=>({...prior.projects!.find(p=>p.name===name)!,dependencies:i?[names[i-1]!]:[]})),{name:'r29-flow',testMatch:['flow-candidate-journey.spec.ts'],dependencies:['r27-canonical']},{name:'r29-oee',testMatch:['oee-candidate-journey.spec.ts'],dependencies:['r29-flow']},{...prior.projects!.find(p=>p.name==='r28-audit')!,dependencies:['r29-oee']}],outputDir:'test-results/work-stack-r29',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r29-summary.json'}]]});
