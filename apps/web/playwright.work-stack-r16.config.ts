import {defineConfig} from '@playwright/test';
import previous from './playwright.work-stack-r15.config';
export default defineConfig({...previous,projects:[...previous.projects!,{name:'r16-treasury-candidate',testMatch:['treasury-candidate-journey.spec.ts'],dependencies:['r15-procurement-candidate']},{name:'r16-manufacturing-candidate',testMatch:['manufacturing-candidate-journey.spec.ts'],dependencies:['r16-treasury-candidate']}],outputDir:'test-results/work-stack-r16',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r16-summary.json'}]]});
