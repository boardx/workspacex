import {defineConfig} from '@playwright/test';
import workStack from './playwright.work-stack-browser.config';
export default defineConfig({...workStack,projects:[{name:'work-stack-sales',testMatch:['d005-mcp-boundary.spec.ts']}],outputDir:'test-results/work-stack-sales',reporter:[['list'],['json',{outputFile:'test-results/work-stack-sales-summary.json'}]]});
