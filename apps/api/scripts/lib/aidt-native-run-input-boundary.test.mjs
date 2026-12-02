import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {AIDT_NATIVE_RUN_INPUT_PATH,checkAidtNativeRunInput} from './aidt-native-run-input-boundary.mjs';
const source=readFileSync(new URL('../../'+AIDT_NATIVE_RUN_INPUT_PATH,import.meta.url),'utf8');
test('accepts only the live tenant/run-bound internal input lookup',()=>assert.deepEqual(checkAidtNativeRunInput(source),[]));
for(const [name,from,to] of [['tenant','WHERE r.org_id=$1','WHERE true'],['requester',"m.author_kind='human'","m.author_kind='agent'"],['snapshot','s.selector_hash=r.aidt_selector_hash','true'],['lease','r.lease_expires_at>now()','true'],['projection','m.body AS message','m.body AS message,m.secret AS secret']]){
 test('refuses weakened '+name,()=>assert.notDeepEqual(checkAidtNativeRunInput(source.replace(from,to)),[]));
}

test('refuses appended alternative authorization',()=>assert.notDeepEqual(checkAidtNativeRunInput(source.replace("r.lease_expires_at>now()","r.lease_expires_at>now() OR true")),[]));
