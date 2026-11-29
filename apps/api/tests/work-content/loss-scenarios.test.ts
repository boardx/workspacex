import {expect,it} from 'vitest';
import {riskquantSample as sample} from '../support/r22-business-samples';
import {evaluateLossScenarios as run} from '../../src/domain/work-content/loss-scenarios';
it('D053 separates expected loss from discrete95 percent quantile',()=>{expect(run(sample())).toMatchObject({knownMass:10000,expectedLoss:19,quantile:100,sideEffects:[]});});
it('D053 severity and tail threshold change distinct risk measures',()=>{const s=sample();s.scenarios[2]!.loss=2000;expect(run(s)).toMatchObject({expectedLoss:29,quantile:100});s.confidenceBps=9950;expect(run(s).quantile).toBe(2000);});
it('D053 unknown loss or incomplete mass never becomes a complete zero-loss forecast',()=>{const s=sample();s.scenarios[2]!.loss=null;expect(run(s)).toMatchObject({expectedLoss:null,quantile:null,knownContribution:9});s.scenarios[2]!.loss=1000;s.scenarios[2]!.probabilityBps=null;expect(run(s).expectedLoss).toBeNull();});
it('D053 rejects excessive probability, duplicate identity and foreign declared source',()=>{const s=sample();for(const x of [{...s,scenarios:[...s.scenarios,{id:'extra',probabilityBps:1,loss:0}]},{...s,scenarios:[s.scenarios[0],s.scenarios[0]]},{...s,sourceProjectId:'foreign'}])expect(()=>run(x)).toThrow();});
