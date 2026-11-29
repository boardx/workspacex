import {defineConfig} from '@playwright/test';
import prior from './playwright.work-stack-release-gates.config';
import cachedBuild from './playwright.work-stack-r19-final.config';
export default defineConfig({...prior,webServer:cachedBuild.webServer,projects:[...prior.projects!,{name:'r21-member-revise',testMatch:['w029-member-journey.spec.ts'],dependencies:['release-product']},{name:'r21-credit',testMatch:['credit-candidate-journey.spec.ts'],dependencies:['r21-member-revise']},{name:'r21-valuation',testMatch:['valuation-candidate-journey.spec.ts'],dependencies:['r21-credit']}],outputDir:'test-results/work-stack-r21',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r21-summary.json'}]]});
