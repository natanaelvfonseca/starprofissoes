import test from "node:test";
import assert from "node:assert/strict";
import {negotiationGuidance} from "../src/lib/star-negotiation.ts";
import type {FinancialContext} from "../src/lib/star-inbox-financial-context.ts";
const context:FinancialContext={status:"unidentified",identityVerified:false,canDisclose:false,candidate:null};
const policy={maxInstallments:1,maxDiscountPct:0};
const messages=(...bodies:string[])=>bodies.map(body=>({body,has_media:false}));
test("Portuguese and Spanish explicit payment intent does not authorize a proposal",()=>{
 for(const [body,intent] of [["quero parcelar","installments"],["al contado","full_payment"]]){
 const r=negotiationGuidance(context,messages(body),policy,false);
 assert.equal(r.intent,intent);assert.equal(r.route,"verify_identity");assert.equal(r.canOffer,false);assert.equal(r.canSend,false);
 }
});
test("prior refusal overrides later interest, even if the contact remains unidentified",()=>{
 const r=negotiationGuidance(context,messages("no me escriban","cuotas"),policy,true);
 assert.equal(r.route,"pause");assert.equal(r.intent,"opt_out");
});
test("dispute, paid claim, wrong number stop further collection",()=>{
 for(const body of ["não devo","já paguei","número errado","no tengo deuda","ya pagué"]){
 assert.equal(negotiationGuidance(context,messages(body),policy,true).route,"pause");
 }
});
test("attachments and ambiguous questions never imply acceptance",()=>{
 const r=negotiationGuidance(context,[{body:"parcelar",has_media:true}],policy,false);
 assert.equal(r.intent,"other");assert.equal(r.canOffer,false);
 assert.equal(negotiationGuidance(context,messages("posso parcelar?"),policy,true).intent,"other");
});
test("matched portfolio does not verify the responsible person and secretary stays assigned",()=>{
 const candidate:NonNullable<FinancialContext["candidate"]>={id:"test",studentName:"Fictício",course:null,className:null,financialStatus:"open",sourceStatus:"reported_by_sheet",amount:100,currency:"ARS",dueDate:null,language:"es",stage:"new",reviewReasons:[],timeline:[]};
 const c:FinancialContext={...context,status:"candidate",candidate};
 const r=negotiationGuidance(c,messages("cuotas"),policy,true);
 assert.equal(r.language,"es");assert.equal(r.route,"verify_identity");assert.ok(r.reasons.includes("Vencimento não informado."));
 assert.equal(negotiationGuidance({...c,candidate:{...candidate,stage:"secretary"}},messages("hola"),policy,true).route,"secretary");
 assert.equal(negotiationGuidance({...c,candidate:{...candidate,stage:"suspended"}},messages("cuotas"),policy,true).route,"pause");
});
