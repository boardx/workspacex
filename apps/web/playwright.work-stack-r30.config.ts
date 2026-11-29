import {defineConfig} from '@playwright/test';
import prior from './playwright.work-stack-r29.config';
const names=['release-sales-boundary','release-research','release-product','r21-member-revise','r24-prd-user-revision','r27-canonical'];
export default defineConfig({...prior,projects:[...names.map((name,i)=>({...prior.projects!.find(p=>p.name===name)!,dependencies:i?[names[i-1]!]:[]})),{name:'r30-sourcing',testMatch:['sourcing-candidate-journey.spec.ts'],dependencies:['r27-canonical']},{name:'r30-retail',testMatch:['retail-candidate-journey.spec.ts'],dependencies:['r30-sourcing']},{...prior.projects!.find(p=>p.name==='r28-audit')!,dependencies:['r30-retail']}],outputDir:'test-results/work-stack-r30',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r30-summary.json'}]]});
