import {it,expect} from 'vitest';
import {logisticsSample} from '../support/r26-business-samples';
import {evaluateLogistics as run} from '../../src/domain/work-content/route-feasibility';
it('D029 stop order, time windows and loading are explicit independent constraints',()=>{const x=logisticsSample(),a=run(x);expect(a.status).toBe('declared_feasible');expect(a.rows.map(r=>r.arrival)).toEqual([490,515]);expect(a.rows.map(r=>r.load)).toEqual([8,0]);x.stops[0]!.travelMinutes=90;expect(run(x).status).toBe('declared_infeasible');expect(run(x).rows[0]!.lateMinutes).toBe(50);});
it('D029 unknown travel propagates while known overload remains a definite violation',()=>{const x=logisticsSample();x.stops[0]!.travelMinutes=null;expect(run(x).status).toBe('unknown');expect(run(x).rows[1]!.arrival).toBeNull();x.capacity=7;expect(run(x).status).toBe('declared_infeasible');});
it('D029 rejects negative load and inverted service windows',()=>{const x=logisticsSample();x.stops[1]!.loadDelta=-9;expect(()=>run(x)).toThrow('NEGATIVE_LOAD');const y=logisticsSample();y.stops[0]!.windowClose=470;expect(()=>run(y)).toThrow('INVALID_STOP_REFERENCE_OR_WINDOW');});
