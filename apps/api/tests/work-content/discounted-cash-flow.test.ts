import {expect,it} from 'vitest';
import {valuationSample as sample} from '../support/r21-business-samples';
import {evaluateDiscountedCashFlow as run} from '../../src/domain/work-content/discounted-cash-flow';
it('D052 discounts end-year flows and explicit terminal independently',()=>{expect(run(sample()).totalPresentValue).toBeCloseTo(185.941043);const s=sample();s.terminalValue=100;expect(run(s).discountedTerminal).toBeCloseTo(90.702948);});
it('D052 rate scenario changes value, zero rate preserves signed cash',()=>{const s=sample();s.discountRate=0.1;expect(run(s).totalPresentValue).toBeCloseTo(173.553719);s.discountRate=0;s.cashFlows[0]!.amount=-50;expect(run(s).totalPresentValue).toBe(50);});
it('D052 missing rate, cash or terminal never becomes a fabricated zero',()=>{const s=sample();s.discountRate=null;expect(run(s).totalPresentValue).toBeNull();s.discountRate=0.05;s.terminalValue=null;expect(run(s).totalPresentValue).toBeNull();s.terminalValue=0;s.cashFlows[0]!.amount=null;expect(run(s).totalPresentValue).toBeNull();});
it('D052 refuses missing or duplicate periods, invalid rates and scope mismatch',()=>{const s=sample();for(const x of [{...s,cashFlows:[s.cashFlows[1]]},{...s,cashFlows:[s.cashFlows[0],s.cashFlows[0]]},{...s,discountRate:-0.1},{...s,sourceProjectId:'foreign'}])expect(()=>run(x)).toThrow();expect(run(s).sideEffects).toEqual([]);});
