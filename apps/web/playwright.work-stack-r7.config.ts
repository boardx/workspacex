import {defineConfig} from '@playwright/test';
import previous from './playwright.work-stack-r6b.config';
export default defineConfig({...previous,outputDir:'test-results/work-stack-r7',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r7-summary.json'}]]});
