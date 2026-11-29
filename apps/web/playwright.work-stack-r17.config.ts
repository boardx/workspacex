import {defineConfig} from '@playwright/test';
import previous from './playwright.work-stack-r16.config';
export default defineConfig({...previous,projects:[...previous.projects!,{name:'r17-quality-candidate',testMatch:['quality-candidate-journey.spec.ts'],dependencies:['r16-manufacturing-candidate']},{name:'r17-analytics-candidate',testMatch:['analytics-candidate-journey.spec.ts'],dependencies:['r17-quality-candidate']}],outputDir:'test-results/work-stack-r17',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r17-summary.json'}]]});
