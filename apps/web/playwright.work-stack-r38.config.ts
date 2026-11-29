import {defineConfig} from '@playwright/test';
import prior from './playwright.work-stack-r37.config';
const keep=['release-sales-boundary','release-research','release-product','r21-member-revise','r24-prd-user-revision','r27-canonical'];
const names=prior.projects!.filter(p=>keep.includes(p.name!)).map(p=>p.name!);
export default defineConfig({...prior,projects:[...names.map((name,i)=>({...prior.projects!.find(p=>p.name===name)!,dependencies:i?[names[i-1]!]:[]})),{name:'r38-d011-native',testMatch:['d011-native-member-journey.spec.ts'],dependencies:[names[names.length-1]!]},{...prior.projects!.find(p=>p.name==='r28-audit')!,dependencies:['r38-d011-native']}],outputDir:'test-results/work-stack-r38',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r38-summary.json'}]]});
