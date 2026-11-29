import {defineConfig} from '@playwright/test';
import previous from './playwright.work-stack-r9.config';
export default defineConfig({...previous,projects:[...previous.projects!,{name:'r10-grant-candidate',testMatch:['grant-candidate-journey.spec.ts'],dependencies:['r9-governance-candidates']}],outputDir:'test-results/work-stack-r10',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r10-summary.json'}]]});
