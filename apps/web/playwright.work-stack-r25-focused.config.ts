import {defineConfig} from '@playwright/test';
import prior from './playwright.work-stack-r25.config';
const names=['release-product','r21-member-revise','r24-prd-user-revision','r25-controlled-sprint','r25-iam','r25-emissions'];
export default defineConfig({...prior,projects:names.map((name,i)=>({...prior.projects!.find(p=>p.name===name)!,dependencies:i?[names[i-1]!]:[]})),outputDir:'test-results/work-stack-r25-focused',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r25-focused-summary.json'}]]});
