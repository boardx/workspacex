import {defineConfig} from '@playwright/test';
import previous from './playwright.work-stack-r13.config';
export default defineConfig({...previous,projects:[...previous.projects!,{name:'r14-supply-candidate',testMatch:['supply-candidate-journey.spec.ts'],dependencies:['r13-compliance-candidate']}],outputDir:'test-results/work-stack-r14',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r14-summary.json'}]]});
