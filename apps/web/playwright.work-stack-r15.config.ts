import {defineConfig} from '@playwright/test';
import previous from './playwright.work-stack-r14.config';
export default defineConfig({...previous,projects:[...previous.projects!,{name:'r15-finance-candidate',testMatch:['finance-candidate-journey.spec.ts'],dependencies:['r14-supply-candidate']},{name:'r15-procurement-candidate',testMatch:['procurement-candidate-journey.spec.ts'],dependencies:['r15-finance-candidate']}],outputDir:'test-results/work-stack-r15',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r15-summary.json'}]]});
