import {defineConfig} from '@playwright/test';
import previous from './playwright.work-stack-r8.config';
export default defineConfig({...previous,projects:[...previous.projects!,{name:'r9-governance-candidates',testMatch:['governance-candidate-journeys.spec.ts'],dependencies:['r8-control-workpaper']}],outputDir:'test-results/work-stack-r9',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r9-summary.json'}]]});
