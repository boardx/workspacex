import {it,expect} from 'vitest';
import sample from '../../../../evals/development/digest-owner-review/packet.json';
import {inspectDigestOwnerReviewPacket as inspect} from '../../scripts/lib/digest-owner-review-packet';
it('complete synthetic proposal is reviewable but never authorizes or activates',()=>{expect(inspect(sample)).toEqual({scope:'DEVELOPMENT_MATERIAL_NOT_AUTHORIZATION',active:false,issues:[]});});
it('a claimed approval cannot be imported as a proposal packet',()=>{const result=inspect({...sample,status:'APPROVED'});expect(result.active).toBe(false);expect(result.issues.length).toBeGreaterThan(0);});
it('requires exact configuration version and content digest, not a latest shortcut',()=>{expect(inspect({...sample,config:{id:'cfg',versionId:'latest',contentHash:sample.config.contentHash}}).issues.length).toBeGreaterThan(0);expect(inspect({...sample,config:{id:'cfg',contentHash:sample.config.contentHash}}).issues.length).toBeGreaterThan(0);});
it('flags ambiguous configuration reviewers without changing runtime H1 policy',()=>{expect(inspect({...sample,configurationReviewerUserId:sample.ownerUserId}).issues).toHaveLength(1);expect(inspect({...sample,runtimeH1Policy:'REQUIRE_DISTINCT_RUNTIME_H1'}).issues.length).toBeGreaterThan(0);});
it('demands non-colliding examples and both normal and refusal material',()=>{expect(inspect({...sample,expectedCases:[sample.expectedCases[0],sample.expectedCases[0]]}).issues.length).toBeGreaterThan(0);});
