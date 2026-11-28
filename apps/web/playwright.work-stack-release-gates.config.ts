import {defineConfig} from '@playwright/test';
import workStack from './playwright.work-stack-browser.config';

// One fresh build/database and four existing cases. Sales precedes research so
// the formal research fixture's finite initial wallet is checked before usage.
export default defineConfig({
 ...workStack,
 projects:[
  {name:'release-sales-boundary',testMatch:['d005-mcp-boundary.spec.ts']},
  {name:'release-research',testMatch:['w001-browser-journey.spec.ts'],dependencies:['release-sales-boundary']},
  {name:'release-product',testMatch:['w029-browser-journey.spec.ts'],dependencies:['release-research']},
 ],
 outputDir:'test-results/work-stack-release-gates',
 reporter:[['list'],['json',{outputFile:'test-results/work-stack-release-gates-summary.json'}]],
});
