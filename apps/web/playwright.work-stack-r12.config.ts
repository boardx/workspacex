import {defineConfig} from '@playwright/test';
import previous from './playwright.work-stack-r10.config';
export default defineConfig({...previous,projects:[...previous.projects!,{name:'r12-reconciliation-candidate',testMatch:['reconciliation-candidate-journey.spec.ts'],dependencies:['r10-grant-candidate']}],outputDir:'test-results/work-stack-r12',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r12-summary.json'}]]});
