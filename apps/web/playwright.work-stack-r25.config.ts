import {defineConfig} from '@playwright/test';
import prior from './playwright.work-stack-r24.config';
export default defineConfig({...prior,projects:[...prior.projects!,{name:'r25-controlled-sprint',testMatch:['w030-controlled-sprint-journey.spec.ts'],dependencies:['r24-prd-user-revision']}],outputDir:'test-results/work-stack-r25',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r25-summary.json'}]]});
