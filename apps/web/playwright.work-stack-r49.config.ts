import {defineConfig} from '@playwright/test';
import prior from './playwright.work-stack-r38.config';
const names=['release-sales-boundary','release-research','release-product','r21-member-revise','r24-prd-user-revision','r27-canonical'];
export default defineConfig({...prior,projects:names.map((name,i)=>({...prior.projects!.find(p=>p.name===name)!,dependencies:i?[names[i-1]!]:[]})),outputDir:'test-results/work-stack-r49',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r49-summary.json'}]]});
