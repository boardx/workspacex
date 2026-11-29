import {defineConfig} from '@playwright/test';
import release from './playwright.work-stack-release-gates.config';
export default defineConfig({...release,projects:[...release.projects!,{name:'round6-followup',testMatch:['followup-credit-boundary.spec.ts'],dependencies:['release-product']}],outputDir:'test-results/work-stack-round6',reporter:[['list'],['json',{outputFile:'test-results/work-stack-round6-summary.json'}]]});
