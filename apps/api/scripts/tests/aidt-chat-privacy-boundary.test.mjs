import {readFileSync} from "node:fs";
import {strict as assert} from "node:assert";
import {test} from "node:test";
import {AIDT_CHAT_PRIVACY_PATH,checkAidtChatPrivacy} from "../lib/aidt-chat-privacy-boundary.mjs";
const source=readFileSync(new URL("../../"+AIDT_CHAT_PRIVACY_PATH,import.meta.url),"utf8");
test("privacy helper reads only bound metadata and returns fixed visibility predicates",()=>assert.deepEqual(checkAidtChatPrivacy(source),[]));
for(const [name,from,to] of [
 ["tenant metadata binding","WHERE org_id=$1 AND thread_id=$2 FOR SHARE","WHERE thread_id=$2 FOR SHARE"],
 ["shared lock","FOR SHARE",""],
 ["expanded disclosure","SELECT epoch,revoked_before","SELECT epoch,revoked_before,body"],
 ["late original input","privacy_input.created_at <= privacy.revoked_before","privacy_input.created_at > privacy.revoked_before"],
 ["cross-tenant original run","privacy_input.org_id=privacy_run.org_id","true"],
 ["alias injection","/^[a-z][a-z_]*$/u.test(","/./u.test("],
 ["predicate bypass","return "+String.fromCharCode(96)+"NOT EXISTS","return "+String.fromCharCode(96)+"true OR NOT EXISTS"],
])test("refuses "+name,()=>{
 assert.notEqual(source.replace(from,to),source);
 assert.ok(checkAidtChatPrivacy(source.replace(from,to)).length);
});
test("refuses writes in the read projection",()=>assert.ok(checkAidtChatPrivacy(source+"\n// UPDATE aidt_chat_privacy").length));
