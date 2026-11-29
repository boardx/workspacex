import {defineConfig} from '@playwright/test';
import previous from './playwright.work-stack-r17.config';
export default defineConfig({...previous,projects:[...previous.projects!,{name:'r18-pipeline-candidate',testMatch:['pipeline-candidate-journey.spec.ts'],dependencies:['r17-analytics-candidate']},{name:'r18-support-candidate',testMatch:['support-candidate-journey.spec.ts'],dependencies:['r18-pipeline-candidate']}],outputDir:'test-results/work-stack-r18',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r18-summary.json'}]]});
