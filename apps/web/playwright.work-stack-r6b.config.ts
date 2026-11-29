import {defineConfig} from '@playwright/test';
import round6 from './playwright.work-stack-round6.config';
export default defineConfig({...round6,projects:[...round6.projects!,{name:'r6b-admin-bindings',testMatch:['agent-tool-binding-requests.spec.ts'],dependencies:['round6-followup']}],outputDir:'test-results/work-stack-r6b',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r6b-summary.json'}]]});
