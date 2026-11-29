import {defineConfig} from '@playwright/test';
import prior from './playwright.work-stack-r20.config';
export default defineConfig({...prior,projects:[...prior.projects!,{name:'r20-w029-member',testMatch:['w029-member-journey.spec.ts'],dependencies:['r20-process']}],outputDir:'test-results/work-stack-r20-member',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r20-member-summary.json'}]]});
