import {defineConfig} from '@playwright/test';
import previous from './playwright.work-stack-r7.config';
export default defineConfig({...previous,projects:[...previous.projects!,{name:'r8-control-workpaper',testMatch:['control-workpaper-journey.spec.ts'],dependencies:['r6b-admin-bindings']}],outputDir:'test-results/work-stack-r8',reporter:[['list'],['json',{outputFile:'test-results/work-stack-r8-summary.json'}]]});
