import {defineConfig} from '@playwright/test';
import previous from './playwright.work-stack-r12.config';
export default defineConfig({...previous,projects:[...previous.projects!,{name:'r13-compliance-candidate',testMatch:['compliance-candidate-journey.spec.ts'],dependencies:['r12-reconciliation-candidate']}],outputDir:'test-results/work-stack-r13',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r13-summary.json'}]]});
