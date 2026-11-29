import {it,expect} from 'vitest';
import {evaluateIntake as run} from '../../src/domain/work-content/public-intake-packet';
import {intakeSample as sample} from '../support/r34-business-samples';
it('complete declared packet is distinct from a real approval',()=>{expect(run(sample()).status).toBe('declared_packet_checks_clear');});
it('expired and unknown validity produce distinct outcomes',()=>{const a=sample();a.documents[0]!.validUntilDay=5;expect(run(a).status).toBe('packet_needs_documents');a.documents[0]!.validUntilDay=null;expect(run(a).status).toBe('packet_needs_evidence');});
it('conditional false and unknown are not silently mandatory or satisfied',()=>{const a=sample();a.answers.residencyChange=false;expect(run(a).rows[1]!.status).toBe('not_applicable');a.answers.residencyChange=null;expect(run(a).rows[1]!.status).toBe('applicability_unknown');});
it('latest revision ambiguity and stale rules never fall back to convenient documents',()=>{const a=sample();a.documents.push({...a.documents[0]!,id:'duplicate'});expect(run(a).rows[0]!.status).toBe('ambiguous_latest_revision');const b=sample();b.documents[0]!.ruleVersionId='old';expect(run(b).rows[0]!.status).toBe('rule_binding_mismatch');b.documents[0]!.withdrawn=true;expect(run(b).rows[0]!.status).toBe('missing_document');});
it('foreign application and backwards validity refuse rather than store',()=>{const a=sample();a.documents[0]!.applicationId='foreign';expect(()=>run(a)).toThrow('APPLICATION_SCOPE_MISMATCH');const b=sample();b.documents[0]!.validUntilDay=1;expect(()=>run(b)).toThrow('DOCUMENT_TIME_ORDER');});
