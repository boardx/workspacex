import {it,expect} from 'vitest';
import {decisionSample} from '../support/r26-business-samples';
import {evaluateDecision as run} from '../../src/domain/work-content/decision-uncertainty';
it('D017 expected utility and minimax regret retain different recommendations',()=>{const x=decisionSample(),a=run(x);expect(a.rows).toEqual([{id:'A',expected:30,worst:-40,best:100,maxRegret:60},{id:'B',expected:35,worst:20,best:50,maxRegret:50}]);x.states[0]!.probability=0.8;x.states[1]!.probability=0.2;expect(run(x).rows[0]!.expected).toBe(72);});
it('D017 incomplete probability or payoff never invents an expectation',()=>{const x=decisionSample();x.states[1]!.probability=null;expect(run(x).rows[0]!.expected).toBeNull();x.options[0]!.payoffs[1]!.value=null;expect(run(x).rows[0]!.worst).toBeNull();expect(run(x).rows[1]!.maxRegret).toBeNull();});
it('D017 rejects excess probability mass and incomplete state matrix',()=>{const x=decisionSample();x.states[0]!.probability=0.9;expect(()=>run(x)).toThrow('INVALID_PROBABILITY_MASS');const y=decisionSample();y.options[0]!.payoffs.pop();expect(()=>run(y)).toThrow('PAYOFF_MATRIX_INCOMPLETE');});
