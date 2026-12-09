import test from "node:test";
import assert from "node:assert/strict";
import {inboxControlLock,isManualReplyBlocked,parseManualReply} from "../src/lib/star-inbox-control.ts";
test("manual reply respects stop requests and validates text",()=>{
 assert.equal(isManualReplyBlocked([{body:"no me escriban",has_media:false}]),true);
 assert.equal(isManualReplyBlocked([{body:"número errado",has_media:false}]),true);
 assert.equal(isManualReplyBlocked([{body:"hola",has_media:false}]),false);
 assert.equal(parseManualReply("  hola  "),"hola");
 assert.equal(parseManualReply(" "),null);
 assert.equal(parseManualReply("a".repeat(3001)),null);
 assert.notEqual(inboxControlLock("a","b","c"),inboxControlLock("x","b","c"));
});
