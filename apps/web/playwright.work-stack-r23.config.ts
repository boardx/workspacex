import {defineConfig} from '@playwright/test';
import prior from './playwright.work-stack-r22.config';
export default defineConfig({...prior,projects:[...prior.projects!,{name:'r23-lease',testMatch:['lease-candidate-journey.spec.ts'],dependencies:['r22-construction']},{name:'r23-energy',testMatch:['energy-candidate-journey.spec.ts'],dependencies:['r23-lease']}],outputDir:'test-results/work-stack-r23',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r23-summary.json'}]]});
