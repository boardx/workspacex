import {it,expect} from 'vitest';
import {evaluateRfi as run} from '../../src/domain/work-content/rfi-revision-holds';
import {rfiSample as sample} from '../support/r34-business-samples';
it('current declared response preserves local shift and unresolved hold',()=>{const r=run(sample());expect(r.markdown).toContain('| P1 | 无 | 5 | 2 |');expect(r.markdown).toContain('| P2 | Q2 | 未知/阻塞 | 未知/阻塞 |');});
it('drawing revision change invalidates formerly answered RFI',()=>{const a=sample();a.drawings[0]!.revision=3;expect(run(a).markdown).toContain('question_revision_stale');expect(run(a).markdown).toContain('| P1 | Q1 | 未知/阻塞 | 未知/阻塞 |');});
it('unknown drawing and acceptance remain unknown',()=>{const a=sample();a.drawings[0]!.revision=null;expect(run(a).markdown).toContain('drawing_revision_unknown');const b=sample();b.rfis[0]!.response!.declaredAccepted=null;expect(run(b).markdown).toContain('acceptance_unknown');});
it('old response is not valid evidence for current revision',()=>{const a=sample();a.rfis[0]!.response!.drawingRevision=1;expect(run(a).markdown).toContain('response_revision_stale');});
it('invalid drawing references and impossible response dates refuse',()=>{const a=sample();a.rfis[0]!.drawingId='missing';expect(()=>run(a)).toThrow();const b=sample();b.rfis[0]!.response!.responseDay=11;expect(()=>run(b)).toThrow('RFI_TIME_ORDER');});
