import {defineConfig} from '@playwright/test';
import prior from './playwright.work-stack-r34.config';
const names=prior.projects!.filter(p=>p.name!=='r28-audit').map(p=>p.name!);
export default defineConfig({...prior,projects:[...names.map((name,i)=>({...prior.projects!.find(p=>p.name===name)!,dependencies:i?[names[i-1]!]:[]})),{name:'r35-talent',testMatch:['talent-candidate-journey.spec.ts'],dependencies:[names[names.length-1]!]},{name:'r35-claims',testMatch:['claims-candidate-journey.spec.ts'],dependencies:['r35-talent']},{...prior.projects!.find(p=>p.name==='r28-audit')!,dependencies:['r35-claims']}],outputDir:'test-results/work-stack-r35',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r35-summary.json'}]]});
