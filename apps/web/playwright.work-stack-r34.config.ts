import {defineConfig} from '@playwright/test';
import prior from './playwright.work-stack-r33.config';
const names=prior.projects!.filter(p=>p.name!=='r28-audit').map(p=>p.name!);
export default defineConfig({...prior,projects:[...names.map((name,i)=>({...prior.projects!.find(p=>p.name===name)!,dependencies:i?[names[i-1]!]:[]})),{name:'r34-rfi',testMatch:['rfi-candidate-journey.spec.ts'],dependencies:[names[names.length-1]!]},{name:'r34-intake',testMatch:['intake-candidate-journey.spec.ts'],dependencies:['r34-rfi']},{...prior.projects!.find(p=>p.name==='r28-audit')!,dependencies:['r34-intake']}],outputDir:'test-results/work-stack-r34',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r34-summary.json'}]]});
