import {it,expect} from 'vitest';
import {growthSample} from '../support/r27-business-samples';
import {evaluateGrowth as run} from '../../src/domain/work-content/growth-funnel';
it('D004 computes channel and total ratios from the correct denominators, not average ratios',()=>{const x=growthSample(),a=run(x);expect(a.rows[0]).toMatchObject({ctr:0.1,cpa:25,roas:4});expect(a.totalCpa).toBeCloseTo(300/9);expect(a.totalRoas).toBeCloseTo(700/300);x.channels[0]!.spend=200;expect(run(x).rows[0]!.cpa).toBe(50);expect(run(x).contentHash).not.toBe(a.contentHash);});
it('D004 missing spend and zero denominators stay unknown',()=>{const x=growthSample();x.channels[0]!.spend=null;expect(run(x).totalCpa).toBeNull();x.channels[0]!.conversions=0;expect(run(x).rows[0]!.cpa).toBeNull();});
it('D004 rejects impossible known funnel and foreign/missing evidence',()=>{const x=growthSample();x.channels[0]!.leads=101;expect(()=>run(x)).toThrow('FUNNEL_ORDER_INVALID');const y=growthSample();y.channels[0]!.sourceId='missing';expect(()=>run(y)).toThrow('UNKNOWN_SOURCE');y.sourceProjectId='other';expect(()=>run(y)).toThrow('DECLARED_SCOPE_REFUSED');});
