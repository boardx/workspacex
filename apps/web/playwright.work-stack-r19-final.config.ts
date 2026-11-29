import {defineConfig} from '@playwright/test';
import standard from './playwright.work-stack-release-gates.config';
// Final frozen regression: the three standard journeys (D005 remains denial-only),
// both changed candidates and the new actual W029 revocation control. No setup counted.
export default defineConfig({...standard,projects:[...standard.projects!,{name:'r19-revenue-final',testMatch:['revenue-candidate-journey.spec.ts'],dependencies:['release-product']},{name:'r19-learning-final',testMatch:['learning-candidate-journey.spec.ts'],dependencies:['r19-revenue-final']},{name:'r19-w029-revocation-final',testMatch:['w029-revocation-journey.spec.ts'],dependencies:['r19-learning-final']}],outputDir:'test-results/work-stack-r19-final',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r19-final-summary.json'}]]});
