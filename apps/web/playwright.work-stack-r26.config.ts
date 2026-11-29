import {defineConfig} from '@playwright/test';
import prior from './playwright.work-stack-r25.config';
const names=['release-sales-boundary','release-research','release-product','r21-member-revise','r24-prd-user-revision'];
const initial=names.map((name,i)=>({...prior.projects!.find(p=>p.name===name)!,dependencies:i?[names[i-1]!]:[]}));
export default defineConfig({...prior,projects:[...initial,{name:'r26-boundary',testMatch:['w030-boundary-journey.spec.ts'],dependencies:['r24-prd-user-revision']},{name:'r26-lean',testMatch:['lean-candidate-journey.spec.ts'],dependencies:['r26-boundary']},{name:'r26-decision',testMatch:['decision-candidate-journey.spec.ts'],dependencies:['r26-lean']},{name:'r26-logistics',testMatch:['logistics-candidate-journey.spec.ts'],dependencies:['r26-decision']}],outputDir:'test-results/work-stack-r26',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r26-summary.json'}]]});
