import test from "node:test";
import assert from "node:assert/strict";
import {qualificationStatus,allowedStageChange,type QualificationFacts} from "../src/lib/star-financial-qualification.ts";
const f:QualificationFacts={stage:null,stageAt:null,lastInbound:null,lastOutbound:null,outboundCount:0,financialStatus:"open",reviewReasons:[]};
test("new contact and recorded response",()=>{
 assert.equal(qualificationStatus(f).stage,"new");
 assert.equal(qualificationStatus({...f,lastOutbound:"2026-12-01T12:00:00Z",outboundCount:1}).stage,"waiting");
 assert.equal(qualificationStatus({...f,lastInbound:"2026-12-02T12:00:00Z"}).stage,"responded");
});
test("follow-up review only after interval, never more than three recorded attempts",()=>{
 const a={...f,lastOutbound:"2026-12-01T12:00:00Z",outboundCount:1};
 assert.equal(qualificationStatus(a,Date.parse("2026-12-02T12:00:00Z")).reviewDue,false);
 assert.equal(qualificationStatus(a,Date.parse("2026-12-04T12:00:00Z")).reviewDue,true);
 assert.equal(qualificationStatus({...a,outboundCount:3}).nextReview,null);
 assert.equal(qualificationStatus({...a,reviewReasons:["Telefone duplicado"]}).nextReview,null);
});
test("secretary and suspended cases stay paused after messages",()=>{
 for(const stage of ["secretary","suspended","disputed","wrong_number","payment_review","agreement"] as const){
 const a=qualificationStatus({...f,stage,lastInbound:"2026-12-02T12:00:00Z",lastOutbound:"2026-12-01T12:00:00Z",outboundCount:1});
 assert.equal(a.stage,stage);assert.equal(a.contactPaused,true);assert.equal(a.nextReview,null);
 }
 assert.equal(allowedStageChange("secretary","waiting",false,"open"),false);
 assert.equal(allowedStageChange("agreement","settled",true,"open"),false);
});
