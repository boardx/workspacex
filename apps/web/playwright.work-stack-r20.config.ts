import {defineConfig} from '@playwright/test';
import prior from './playwright.work-stack-r19-final.config';
export default defineConfig({...prior,projects:[...prior.projects!,{name:'r20-traceability',testMatch:['traceability-candidate-journey.spec.ts'],dependencies:['r19-w029-revocation-final']},{name:'r20-process',testMatch:['process-candidate-journey.spec.ts'],dependencies:['r20-traceability']}],outputDir:'test-results/work-stack-r20',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r20-summary.json'}]]});
